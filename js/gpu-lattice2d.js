// D2Q9 in lattice units. Store deviations f/(initial density) - weight,
// with each direction occupying a contiguous plane of the lattice.
import { prepareLattice2D, cx, cy, opposite, weight } from './lattice-boltzmann.js';
import { finite, positive } from './fluid-values.js';
import { createGPUContext } from './gpu-runtime.js';
import { createGPUReduction } from './gpu-scan.js';
import { gpuSimulation } from './gpu-simulation.js';

const literal = x => Math.fround(x) + 'f';

// One word per site encodes reflected links in the low byte and exits
// through open ends in the next byte. All other destinations follow from
// the node coordinates, including those across periodic seams.
function routes({ n,blocked,to,cuts },maxLinks) {
  const flags = new Uint32Array(n);
  let links = 0;
  for (let k=0; k<n; k++) {
    if (blocked[k]) {
      flags[k] = 0xffffffff;
      continue;
    }
    for (let a=1; a<9; a++) {
      const dest = to[9*k+a];
      if (dest === -1) flags[k] |= 1 << (a+7);
      else if (dest < -1 || dest === 9*k+opposite[a]) flags[k] |= 1 << (a-1);
      if (dest < -1) links++;
    }
  }
  if (links > maxLinks) throw new RangeError('Too many obstacle links');
  const records = new Uint32Array(4*links);
  const fractions = new Float32Array(records.buffer);
  const baseline = [0,0];
  let cut = 0, m = 0;
  for (let k=0; k<n && m<records.length; k++) {
    for (let a=1; a<9; a++) {
      if (to[9*k+a] >= -1) continue;
      records[m] = k;
      records[m+1] = opposite[a];
      const next = cuts[cut];
      if (next && next.dest === 9*k+opposite[a]) {
        records[m+2] = Math.floor(next.other/9) + n*(next.other%9);
        fractions[m+3] = next.weight;
        cut++;
      }
      // Sum the constant 2*w part of the reflected momentum exactly in
      // units of 1/18. It can be nonzero at a solid touching a box wall.
      baseline[0] += cx[a]*(a<5 ? 4 : 1);
      baseline[1] += cy[a]*(a<5 ? 4 : 1);
      m += 4;
    }
  }
  return { flags,records,baseline,links };
}

function collisionCode({ nx,ny,n,ax,ay,even,odd }) {
  // Keep the nine populations in named registers. Opposite pairs share
  // their equilibrium, Guo force and symmetric collision calculation.
  function stream(a,value) {
    const i = ['west','x','east'][cx[a]+1];
    const j = ['south','y','north'][cy[a]+1];
    return `
    if ((mode & ${1 << (a+7)}u) == 0u) {
      let normal = ${a}u*n + ${i} + nx*${j};
      let back = ${opposite[a]}u*n + k;
      dst[select(normal,back,(mode & ${1 << (a-1)}u) != 0u)] = ${value};
    }`;
  }
  const pairs = [5,6,1,2].map(a => {
    const b = opposite[a];
    const antisymmetric = a === 1 ? '0.5*after.x - (o5-o6)' :
      a === 2 ? '0.5*after.y - (o5+o6)' :
      `minus + odd*(${literal(weight[a])}*rho*3.0*s-minus)
                  + (1.0-odd*0.5)*${literal(weight[a])}*rho*3.0*g`;
    return `
  var o${a}: f32;
  {
    let direction = vec2f(${cx[a]},${cy[a]});
    let s = dot(direction,v);
    let g = dot(direction,acceleration);
    let plus = 0.5*(p${a}+p${b});
    ${a>2 ? `let minus = 0.5*(p${a}-p${b});` : ''}
    let e = plus + even*(${literal(weight[a])}*(deviation+rho*(base+4.5*s*s))-plus)
                 + (1.0-even*0.5)*${literal(weight[a])}*rho*(9.0*s*g-work);
    o${a} = ${antisymmetric};
    rest -= 2.0*e;
    ${stream(a,'e + o'+a)}
    ${stream(b,'e - o'+a)}
  }`;
  });
  return `
const n = ${n}u;
const nx = ${nx}u;
const ny = ${ny}u;
const even = ${literal(even)};
const odd = ${literal(odd)};
const acceleration = vec2f(${literal(ax)},${literal(ay)});
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> flags: array<u32>;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= n) { return; }
  let mode = flags[k];
  if (mode == 0xffffffffu) { return; }
  let x = k % nx;
  let y = k / nx;
  let east = select(x+1u,0u,x+1u == nx);
  let west = select(x-1u,nx-1u,x == 0u);
  let north = select(y+1u,0u,y+1u == ny);
  let south = select(y-1u,ny-1u,y == 0u);
  ${cx.map((_,a) => `let p${a} = src[${a}u*n+k];`).join('\n  ')}
  let deviation = p0 + ((p1+p3)+(p2+p4)) + ((p5+p7)+(p6+p8));
  let rho = 1.0 + deviation;
  let momentum = vec2f((p1-p3)+(p5-p7)-(p6-p8), (p2-p4)+(p5-p7)+(p6-p8));
  let v = momentum/rho + acceleration*0.5;
  let speed2 = dot(v,v);
  if (!(rho > 0.0 && rho < 1e20 && speed2 < 0.09)) {
    atomicStore(&fault,1u);
    return;
  }
  let base = -1.5*speed2;
  let work = 3.0*dot(v,acceleration);
  // Local mass and forced momentum are known exactly in real arithmetic.
  // Derive the rest population and two axial odd parts from these moments
  // to avoid a systematic relaxation drift in single precision.
  let after = momentum + rho*acceleration;
  var rest = deviation;
  ${pairs.join('\n')}
  dst[k] = rest;
}`;
}

// Process each group of links with the same site in one invocation.
// Only incoming populations from fluid neighbours serve as interpolation
// sources. None of them is itself the target of a wall correction.
const wallCode = `
struct Link { site: u32, incoming: u32, other: u32, weight: f32 }
const directions = array(${cx.map((x,i) => `vec2f(${x},${cy[i]})`).join(',')});
@group(0) @binding(0) var<storage,read_write> dst: array<f32>;
@group(0) @binding(1) var<storage,read> links: array<Link>;
@group(0) @binding(2) var<storage,read_write> fx: array<f32>;
@group(0) @binding(3) var<storage,read_write> fy: array<f32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  var i = id.x;
  let count = arrayLength(&links);
  if (i >= count) { return; }
  let k = links[i].site;
  if (i > 0u && links[i-1u].site == k) { return; }
  let n = arrayLength(&dst)/9u;
  var rest = dst[k];
  var force = vec2f(0);
  while (i < count && links[i].site == k) {
    let link = links[i];
    let f = k+link.incoming*n;
    let outgoing = dst[f];
    var change = 0.0;
    if (link.weight > 0.0) {
      change = link.weight*(dst[link.other]-outgoing);
      dst[f] = outgoing+change;
      rest -= change;
    }
    force -= directions[link.incoming]*(2.0*outgoing+change);
    i++;
  }
  dst[k] = rest;
  fx[id.x] = force.x;
  fy[id.x] = force.y;
}`;

function openCode({ nx,ny,n,inletSpeed }) {
  return `
const n = ${n}u;
const speed = ${literal(inletSpeed)};
@group(0) @binding(0) var<storage,read_write> f: array<f32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${ny}u) { return; }
  let k = id.x*${nx}u;
  let r = k+${nx-1}u;
  let deviation = f[k]+f[k+2u*n]+f[k+4u*n]+2.0*(f[k+3u*n]+f[k+6u*n]+f[k+7u*n]);
  let p = speed*((1.0+deviation)/(1.0-speed));
  let shear = (f[k+4u*n]-f[k+2u*n])*0.5;
  f[k+n] = f[k+3u*n] + (2.0/3.0)*p;
  f[k+5u*n] = f[k+7u*n] + p/6.0 + shear;
  f[k+8u*n] = f[k+6u*n] + p/6.0 - shear;
  f[r+3u*n] = f[r+3u*n-1u];
  f[r+6u*n] = f[r+6u*n-1u];
  f[r+7u*n] = f[r+7u*n-1u];
}`;
}

function snapshot2D({ nx,ny,n,blocked,ax,ay,density:scale,nu },populations,time,force) {
  const density = new Float64Array(n), pressure = density.slice(), u = density.slice(), v = density.slice();
  let mass = 0, x = 0, y = 0, max2 = 0;
  for (let k=0; k<n; k++) {
    if (blocked[k]) continue;
    let rho = 1, a = 0, b = 0;
    for (let d=0; d<9; d++) {
      const p = populations[k+d*n];
      rho += p;
      a += p*cx[d];
      b += p*cy[d];
    }
    density[k] = positive(scale*rho);
    pressure[k] = density[k]/3;
    u[k] = a/rho + ax/2;
    v[k] = b/rho + ay/2;
    max2 = Math.max(max2,u[k]**2+v[k]**2);
    mass += density[k];
    x += density[k]*u[k];
    y += density[k]*v[k];
  }
  if (!(max2 < 0.09)) throw new RangeError('Lattice outside its low-speed regime');
  return { time,nx,ny,density,pressure,u,v,solid:blocked.slice(),mass:positive(mass),
    kinematicViscosity:nu,maxMach:Math.sqrt(3*max2),momentum:[finite(x),finite(y)],obstacleForce:[...force] };
}

/** Low-Mach D2Q9 flow on a supplied device. Each tick is one lattice time unit. */
export async function createWebGPULattice2D(device,options) {
  // Avoid allocating the CPU link table for an impossible device size.
  const limit = device?.limits;
  if (limit && 36*options?.nx*options?.ny > Math.min(limit.maxBufferSize,limit.maxStorageBufferBindingSize)) {
    throw new RangeError('Lattice exceeds device limits');
  }
  const { f,to,cuts,cells,count,...grid } = prepareLattice2D(options,true);
  const { n,ny,density,open,even,odd } = grid;
  if (![even,odd].every(x => Math.fround(x)>=2**-126 && Math.fround(x)<2) ||
      ![grid.ax,grid.ay].every(x => !x || Math.abs(x)>=2**-126) ||
      !Number.isFinite(density*count) || (open && !(grid.inletSpeed>=2**-126 && Math.fround(grid.inletSpeed)<0.3))) {
    throw new RangeError('Lattice parameters exceed the single-precision range');
  }
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(n/128);
    const { maxComputeWorkgroupsPerDimension, maxStorageBufferBindingSize, maxBufferSize } = device.limits;
    if (groups > maxComputeWorkgroupsPerDimension || f.byteLength > Math.min(maxBufferSize,maxStorageBufferBindingSize)) {
      throw new RangeError('Lattice exceeds device limits');
    }
    const maxLinks = Math.min(128*maxComputeWorkgroupsPerDimension,
      maxStorageBufferBindingSize/16,maxBufferSize/16);
    const { flags,records,baseline,links } = routes({ ...grid,to,cuts },maxLinks);
    const wallGroups = Math.ceil(links/128);
    const collide = await ctx.kernel(collisionCode(grid),'D2Q9 collision and streaming');
    const wall = links && await ctx.kernel(wallCode,'D2Q9 reflection and momentum exchange');
    const ends = open && await ctx.kernel(openCode(grid),'D2Q9 inlet and outlet');
    const sum = links && await createGPUReduction(ctx,links);
    const route = ctx.buffer(flags), fault = ctx.buffer(4), result = ctx.buffer(12);
    let src = ctx.buffer(f), dst = ctx.buffer(f.byteLength);
    const reflect = links && ctx.buffer(records);
    const x = links && ctx.buffer(4*links), y = links && ctx.buffer(4*links);
    const net = links && ctx.buffer(4);
    let time = 0, force = [0,0];
    const curved = cuts.length > 0;
    async function advance(ticks) {
      while (ticks) {
        const batch = Math.min(ticks,256);
        const encoder = ctx.encoder();
        for (let i=0; i<batch; i++) {
          collide(encoder,[src,dst,route,fault],groups);
          if (curved || (links && i+1 === ticks)) wall(encoder,[dst,reflect,x,y],wallGroups);
          if (ends) ends(encoder,[dst],Math.ceil(ny/128));
          [src,dst] = [dst,src];
        }
        encoder.copyBufferToBuffer(fault,0,result,0,4);
        if (links && batch === ticks) {
          sum(encoder,x,net);
          encoder.copyBufferToBuffer(net,0,result,4,4);
          sum(encoder,y,net);
          encoder.copyBufferToBuffer(net,0,result,8,4);
        }
        ctx.submit(encoder);
        const status = await ctx.read(result);
        if (new Uint32Array(status.buffer)[0]) throw new RangeError('Lattice outside its low-speed regime');
        if (links && batch === ticks) {
          force = baseline.map((a,i) => finite(density*(a/18+status[i+1])));
        }
        ticks -= batch;
        time += batch;
      }
    }
    const sim = gpuSimulation(ctx,advance,async () => snapshot2D(grid,await ctx.read(src),time,force));
    return { ...sim, async step(ticks = 1) {
      await sim.step(ticks);
      return { time,obstacleForce:[...force] };
    } };
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
