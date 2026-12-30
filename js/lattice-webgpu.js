// WebGPU version of the D3Q19 update. The caller supplies the device and
// owns its lifetime. Importing this module does not request a GPU.
import { directions, weights, prepareLattice3D, latticeSnapshot } from './lattice3d.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';
import { finite } from './fluid-values.js';

const literal = value => finite(Math.fround(value)).toExponential(9) + 'f';

// The mask distinguishes wall reflections from ordinary streaming.
// Wrapping an axis is harmless when a wall selects the reflected index.
function destination(i) {
  const offset = directions[i].map((d,a) =>
    d === 0 ? '' : '+' + (d > 0 ? 'forward.' : 'backward.') + 'xyz'[a]).join('');
  const opposite = i%2 ? i+1 : i-1;
  return `select(u32(i32(k)${offset})+${i}u*count,k+${opposite}u*count,(mask & ${1<<i}u)!=0u)`;
}

function shader({ nx, ny, nz, n, ax, ay, az, background, tau, cs }, snapshot = false) {
  // Keep each direction a compile-time constant. Dynamic indexing of a
  // private array of 19 populations is expensive on some WebGPU drivers.
  const pairs = fn => [7,9,11,13,15,17,1,3,5].map(i =>
    fn(i, 'vec3f('+directions[i].join(',')+')')).join('\n');
  return `
const count = ${n}u;
const background = ${literal(background)};
const tau = ${literal(tau)};
const cs = ${literal(cs)};
const stressModel = ${Boolean(cs)};
const force = vec3f(${[ax,ay,az].map(literal).join(',')});
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> links: array<u32>;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= count) { return; }
  let mask = links[k];
  if (mask == 0xffffffffu) { return; }
  var deviation = 0.0;
  var momentum = vec3f(0.0);
  var diagonal = vec3f(0.0);
  var shear = vec3f(0.0);
  ${pairs((i,e) => `let p${i} = src[k+${i}u*count];
  let p${i+1} = src[k+${i+1}u*count];
  {
    let sum = p${i}+p${i+1};
    deviation += sum;
    momentum += (p${i}-p${i+1})*${e};
    if (stressModel) {
      diagonal += sum*${e}*${e};
      shear += sum*${e}*${e}.yzx;
    }
  }`)}
  deviation += src[k];
  let rho = background+deviation;
  let v = momentum/rho + 0.5*force;
  let speed2 = dot(v,v);
  var stress = 0.0;
  if (stressModel) {
    diagonal += rho*v*(force-v);
    diagonal -= vec3f(dot(diagonal,vec3f(1.0/3.0)));
    shear += rho*(0.5*(v*force.yzx+v.yzx*force)-v*v.yzx);
    stress = sqrt(2.0*(dot(diagonal,diagonal)+2.0*dot(shear,shear)));
  }
  ${snapshot ? `
  dst[k] = deviation;
  dst[k+count] = momentum.x;
  dst[k+2u*count] = momentum.y;
  dst[k+3u*count] = momentum.z;
  if (stressModel) { dst[k+4u*count] = stress/rho; }
  ` : `
  if (!(rho > 0.0 && speed2 < 0.09)) {
    atomicStore(&fault,1u);
    return;
  }
  let shape = vec3i(${nx},${ny},${nz});
  let stride = vec3i(1,${nx},${nx*ny});
  let coord = (vec3i(i32(k))/stride)%shape;
  let span = stride*shape;
  let forward = stride-select(vec3i(0),span,coord==shape-1);
  let backward = select(vec3i(0),span,coord==vec3i(0))-stride;
  var localTau = tau;
  if (stressModel) {
    localTau = 0.5*(tau+sqrt(tau*tau+18.0*cs*cs*stress/rho));
  }
  let omega = 1.0/localTau;
  let base = -1.5*speed2;
  let work = 3.0*dot(v,force);
  let drive = (1.0-0.5*omega)*rho;
  let even = omega*(deviation+rho*base)-drive*work;
  // Conserve the zeroth moment with the rest population. The three
  // forced momentum components fix the axial differences once the six
  // diagonal pairs are known. This curbs long-term f32 drift.
  var outgoing = 0.0;
  var diagonals = vec3f(0.0);
  let desired = momentum+rho*force;
  ${pairs((i,e) => `{
    let s = dot(${e},v);
    let a = dot(${e},force);
    let symmetric = 0.5*(1.0-omega)*(p${i}+p${i+1}) +
      ${literal(weights[i])}*(even+4.5*omega*rho*s*s+9.0*drive*s*a);
    ${i < 7 ? `let odd = 0.5*dot(desired-diagonals,${e});` : `let odd = 0.5*(1.0-omega)*(p${i}-p${i+1}) +
      ${literal(3*weights[i])}*(omega*rho*s+drive*a);`}
    let plus = symmetric+odd;
    let minus = symmetric-odd;
    outgoing += plus+minus;
    ${i < 7 ? '' : `diagonals += (plus-minus)*${e};`}
    dst[${destination(i)}] = plus;
    dst[${destination(i+1)}] = minus;
  }`)}
  dst[k] = deviation-outgoing;`}
}`;
}

// Cuts are grouped by site in ascending order. Only the first invocation
// in each group updates the site's rest population. The other populations
// sampled here came from fluid neighbours and cannot be corrected targets.
const reflectionShader = `
struct Cut { site: u32, dest: u32, other: u32, weight: f32 }
@group(0) @binding(0) var<storage,read_write> dst: array<f32>;
@group(0) @binding(1) var<storage,read> cuts: array<Cut>;

@compute @workgroup_size(64)
fn reflectAtWall(@builtin(global_invocation_id) id: vec3u) {
  var i = id.x;
  let n = arrayLength(&cuts);
  if (i >= n) { return; }
  let site = cuts[i].site;
  if (i > 0u && cuts[i-1u].site == site) { return; }
  var rest = dst[site];
  while (i < n && cuts[i].site == site) {
    let cut = cuts[i];
    let change = cut.weight*(dst[cut.other]-dst[cut.dest]);
    dst[cut.dest] += change;
    rest -= change;
    i++;
  }
  dst[site] = rest;
}`;

function packCuts(cuts) {
  const data = new Uint32Array(4*cuts.length);
  const floats = new Float32Array(data.buffer);
  for (let i = 0; i < cuts.length; i++) {
    const { site, dest, other, weight } = cuts[i];
    data[4*i] = site;
    data[4*i+1] = dest;
    data[4*i+2] = other;
    floats[4*i+3] = weight;
  }
  return data;
}

/** Asynchronous D3Q19 backend. Await each step and snapshot. Call destroy
 * to release the simulation buffers. The device remains with the caller. */
export async function createWebGPULattice3D(device, options) {
  const ctx = createGPUContext(device);
  try {
    const { maxStorageBufferBindingSize, maxBufferSize, maxComputeWorkgroupsPerDimension } = device.limits;
    const limit = Math.min(maxStorageBufferBindingSize, maxBufferSize);
    if (76*options.nx*options.ny*options.nz > limit) {
      throw new RangeError('Lattice exceeds device limits');
    }
    const { links, f, cuts, ...grid } = prepareLattice3D(options, Float32Array);
    const groups = Math.ceil(grid.n/64), cutGroups = Math.ceil(cuts.length/64);
    // Squaring the stress and the relaxation time needs f32 headroom.
    if (Math.max(groups,cutGroups) > maxComputeWorkgroupsPerDimension || 16*cuts.length > limit ||
        Math.fround(grid.tau) <= 0.5 ||
        !Number.isFinite(Math.fround(Math.fround(grid.tau)**2)) || grid.background < 2**-126 ||
        [grid.ax,grid.ay,grid.az,grid.cs].some(x => x && Math.abs(x) < 2**-126) ||
        (grid.cs && (grid.background < 1e-15 || grid.background > 1e15))) {
      throw new RangeError('Lattice exceeds device limits or float32 range');
    }
    const populations = [ctx.buffer(f),ctx.buffer(f.byteLength)];
    const table = ctx.buffer(links), fault = ctx.buffer(4);
    const walls = cutGroups && ctx.buffer(packCuts(cuts));
    const collide = await ctx.kernel(shader(grid), 'D3Q19 collision and streaming');
    const extract = await ctx.kernel(shader(grid,true), 'D3Q19 moments');
    const reflect = cutGroups && await ctx.kernel(reflectionShader, 'D3Q19 walls', 'reflectAtWall');

    async function advance(ticks, time) {
      while (ticks) {
        const batch = Math.min(ticks,256);
        const commands = ctx.encoder();
        for (let i = 0; i < batch; i++) {
          const index = (time+i)%2, dst = populations[1-index];
          collide(commands,[populations[index],dst,table,fault],groups);
          if (reflect) reflect(commands,[dst,walls],cutGroups);
        }
        ctx.submit(commands);
        if ((await ctx.read(fault,Uint32Array))[0]) {
          throw new RangeError('3D lattice outside its low-speed regime');
        }
        time += batch;
        ticks -= batch;
      }
    }

    async function snapshot(time) {
      // Streaming overwrites every active destination on the next tick,
      // so the inactive buffer can double as workspace for diagnostics.
      const index = time%2, scratch = populations[1-index];
      const commands = ctx.encoder();
      extract(commands,[populations[index],scratch,table],groups);
      ctx.submit(commands);
      const fields = await ctx.read(scratch,Float32Array,(grid.cs ? 5 : 4)*grid.n);
      return latticeSnapshot(grid,fields,time,true);
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
