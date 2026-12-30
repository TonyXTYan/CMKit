import { grid2D } from './fluid-grid.js';
import { finite, nonnegative, positive } from './fluid-values.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';
import { createGPUProjection2D, createPressureReader, defaultSweeps } from './gpu-projection.js';

function scalar(x) {
  if (Math.abs(finite(x)) > 1e8 || (x && Math.abs(x) < 2**-126)) {
    throw new RangeError('Rescale the flow field for single precision');
  }
  return x;
}

function pair(row) {
  if (row?.length !== 2) throw new RangeError('Expected two components');
  scalar(row[0]);
  scalar(row[1]);
  return row;
}

function prepare(options) {
  const grid = grid2D(options);
  const { nx, ny, n, nu, nv, dx, dy, px, py, cell } = grid;
  const { velocity = () => [0,0], dye = () => 0, solid = () => false,
    density = 1, kinematicViscosity = 0, diffusivity = 0, acceleration = [0,0],
    advection = 'centred', dt, solver = 'auto', iterations = defaultSweeps(grid), cycles = 4, tolerance } = options;
  const walls = { bottom:0, top:0, left:0, right:0, ...options.walls };
  if (typeof velocity !== 'function' || typeof dye !== 'function' || typeof solid !== 'function' ||
      !['centred','upwind'].includes(advection) || (px && (walls.left || walls.right)) ||
      (py && (walls.top || walls.bottom)) || positive(dt) < 1e-12 || dt > 1e4 ||
      Math.min(dx,dy) < 1e-8 || Math.max(dx,dy) > 1e8 ||
      !['auto','multigrid','relaxation'].includes(solver) || options.maxIterations !== undefined ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 4096 ||
      !Number.isInteger(cycles) || cycles < 1 || cycles > 32) {
    throw new RangeError('Invalid WebGPU flow settings');
  }
  if (tolerance !== undefined) positive(tolerance);
  positive(1.5*positive(density)/dt);
  const wallU = Math.max(Math.abs(scalar(walls.bottom)),Math.abs(scalar(walls.top)));
  const wallV = Math.max(Math.abs(scalar(walls.left)),Math.abs(scalar(walls.right)));
  const viscous = 4*Math.max(scalar(nonnegative(kinematicViscosity)),scalar(nonnegative(diffusivity))) *
    (1/(dx*dx)+1/(dy*dy));
  function guard(u,v,divergence,c) {
    if (!(u <= 1e8 && v <= 1e8 && c <= 1e8 && Number.isFinite(divergence))) {
      throw new RangeError('Flow fields outside the supported range');
    }
    if (dt*(Math.max(wallU,u)/dx+Math.max(wallV,v)/dy+viscous) > 0.5) {
      throw new RangeError('Excessive advection or diffusion, reduce dt');
    }
    if (tolerance !== undefined && divergence > tolerance) {
      throw new RangeError('Unresolved grid divergence');
    }
  }
  guard(0,0,0,0);

  // Each tuple identifies the fluid neighbours to the west, east, south
  // and north. A self link marks an impermeable face.
  const fluid = new Uint32Array(n), cells = new Uint32Array(4*n);
  const u = new Float32Array(nu), v = new Float32Array(nv), tracer = new Float32Array(n);
  let count = 0;
  for (let k=0; k<n; k++) {
    const x = (k%nx+0.5)*dx, y = (Math.floor(k/nx)+0.5)*dy;
    const blocked = solid(x,y);
    if (typeof blocked !== 'boolean') throw new RangeError('Expected a Boolean obstacle mask');
    if (!blocked) {
      count++;
      fluid[k] = 1;
      tracer[k] = scalar(dye(x,y));
    }
  }
  if (!count) throw new RangeError('The grid contains no fluid');
  for (let k=0; k<n; k++) {
    const i = k%nx, j = Math.floor(k/nx);
    const adj = [cell(i-1,j),cell(i+1,j),cell(i,j-1),cell(i,j+1)];
    for (let s=0; s<4; s++) cells[4*k+s] = fluid[k] && fluid[adj[s]] ? adj[s] : k;
    if (cells[4*k] !== k) u[k+j] = pair(velocity(i*dx,(j+0.5)*dy))[0];
    if (cells[4*k+2] !== k) v[k] = pair(velocity((i+0.5)*dx,j*dy))[1];
  }
  const dynamic = typeof acceleration === 'function';
  const force = dynamic ? new Float32Array(2*n) : new Float32Array(pair(acceleration));
  function sample(t) {
    for (let k=0; k<n; k++) {
      const i = k%nx, j = Math.floor(k/nx);
      if (cells[4*k] !== k) force[2*k] = pair(acceleration(i*dx,(j+0.5)*dy,t))[0];
      if (cells[4*k+2] !== k) force[2*k+1] = pair(acceleration((i+0.5)*dx,j*dy,t))[1];
    }
  }
  return { grid, u, v, tracer, fluid, cells, force, dynamic, sample, guard, dt, density,
    walls, kinematicViscosity, diffusivity, upwind:advection === 'upwind',
    projection:{ solver, iterations, cycles, obstacles:count !== n } };
}

const literal = x => Math.fround(x)+'f';

function common({ nx, ny, dx, dy },dt) {
  return `
const nx = ${nx}u;
const ny = ${ny}u;
const ax = ${literal(1/dx)};
const ay = ${literal(1/dy)};
const dt = ${literal(dt)};
fn face(k: u32) -> u32 { return k + k/nx; }
`;
}

// Use one conservative stencil twice, exchanging the roles of the axes.
// Closed transverse faces supply a reflected ghost value for diffusion.
function momentum({ grid, dt, walls, kinematicViscosity, upwind, dynamic },horizontal) {
  const f = horizontal ? 'face' : 'identity';
  const q = horizontal ? 'identity' : 'face';
  const [before,below,above] = horizontal ? ['x','z','w'] : ['z','x','y'];
  const [low,high] = horizontal ? [walls.bottom,walls.top] : [walls.left,walls.right];
  return common(grid,dt) + `
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read> transverse: array<f32>;
@group(0) @binding(2) var<storage,read> base: array<f32>;
@group(0) @binding(3) var<storage,read_write> dst: array<f32>;
@group(0) @binding(4) var<storage,read> cells: array<vec4u>;
@group(0) @binding(5) var<storage,read> force: array<vec2f>;
@group(0) @binding(6) var<storage,read> weight: f32;
fn identity(k: u32) -> u32 { return k; }
fn flux(l: f32, r: f32, speed: f32) -> f32 {
  return speed * ${upwind ? 'select(r,l,speed > 0.0)' : '(0.5*(l+r))'};
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= nx*ny) { return; }
  let i = k%nx;
  let j = k/nx;
  let f = ${f}(k);
  let adj = cells[k];
  let prev = adj.${before};
  if (prev == k) { dst[f] = 0.0; return; }
  let lo = adj.${below};
  let hi = adj.${above};
  let q0 = ${q}(prev);
  let q1 = ${q}(k);
  let side = ${horizontal ? 'j' : 'i'};
  let width = ${horizontal ? 'ny' : 'nx'};
  let normal = ${horizontal ? '1u' : 'nx'};
  let lateral = ${horizontal ? 'nx' : '1u'};
  let a = ${horizontal ? 'ax' : 'ay'};
  let b = ${horizontal ? 'ay' : 'ax'};
  let l = src[${f}(prev)];
  let c = src[f];
  let r = src[f+normal];
  var bottom = 0.0;
  var top = 0.0;
  var d = select(0.0,${literal(2*low)},side == 0u) - c;
  var t = select(0.0,${literal(2*high)},side+1u == width) - c;
  if (lo != k && cells[lo].${before} != lo) {
    bottom = 0.5*(transverse[q0]+transverse[q1]);
    d = src[${f}(lo)];
  }
  if (hi != k && cells[hi].${before} != hi) {
    top = 0.5*(transverse[q0+lateral]+transverse[q1+lateral]);
    t = src[${f}(hi)];
  }
  let adv = a*(flux(c,r,0.5*(c+r))-flux(l,c,0.5*(l+c))) + b*(flux(c,t,top)-flux(d,c,bottom));
  let diff = ${literal(kinematicViscosity)}*(a*a*(l-2.0*c+r)+b*b*(d-2.0*c+t));
  let drive = force[${dynamic ? 'k' : '0u'}].${horizontal ? 'x' : 'y'};
  dst[f] = base[f] + weight*((c-base[f]) + dt*(drive+diff-adv));
}`;
}

function dyeShader({ grid, dt, diffusivity }) {
  return common(grid,dt) + `
@group(0) @binding(0) var<storage,read> u: array<f32>;
@group(0) @binding(1) var<storage,read> v: array<f32>;
@group(0) @binding(2) var<storage,read> c: array<f32>;
@group(0) @binding(3) var<storage,read> base: array<f32>;
@group(0) @binding(4) var<storage,read_write> dst: array<f32>;
@group(0) @binding(5) var<storage,read> cells: array<vec4u>;
@group(0) @binding(6) var<storage,read> weight: f32;
fn slope(l: f32, r: f32) -> f32 {
  return select(0.5*select(r,l,abs(l)<abs(r)),0.0,l*r <= 0.0);
}
fn flux(speed: f32, l: f32, r: f32, sl: f32, sr: f32) -> f32 {
  return speed*select(r-sr,l+sl,speed > 0.0);
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= nx*ny) { return; }
  let f = face(k);
  let adj = cells[k];
  let l = c[adj.x];
  let r = c[adj.y];
  let b = c[adj.z];
  let t = c[adj.w];
  let m = c[k];
  let sx = slope(m-l,r-m);
  let sy = slope(m-b,t-m);
  let fx = flux(u[f+1u],m,r,sx,slope(r-m,c[cells[adj.y].y]-r))
         - flux(u[f],l,m,slope(l-c[cells[adj.x].x],m-l),sx);
  let fy = flux(v[k+nx],m,t,sy,slope(t-m,c[cells[adj.w].w]-t))
         - flux(v[k],b,m,slope(b-c[cells[adj.z].z],m-b),sy);
  let diff = ${literal(diffusivity)}*(ax*ax*(l-2.0*m+r)+ay*ay*(b-2.0*m+t));
  dst[k] = base[k] + weight*((m-base[k]) + dt*(diff-ax*fx-ay*fy));
}`;
}

// Absolute finite floats are ordered like their unsigned bit patterns.
// Reduce within each workgroup before taking the global maxima.
function monitor({ grid, dt }) {
  return common(grid,dt) + `
@group(0) @binding(0) var<storage,read> u: array<f32>;
@group(0) @binding(1) var<storage,read> v: array<f32>;
@group(0) @binding(2) var<storage,read> dye: array<f32>;
@group(0) @binding(3) var<storage,read> phi: array<f32>;
@group(0) @binding(4) var<storage,read_write> peak: array<atomic<u32>,4>;
var<workgroup> local: array<vec4u,128>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32) {
  let k = id.x;
  if (k < nx*ny) {
    let f = face(k);
    let div = ax*(u[f+1u]-u[f])+ay*(v[k+nx]-v[k]);
    local[lane] = bitcast<vec4u>(vec4f(u[f],v[k],div,dye[k])) & vec4u(0x7fffffffu);
    if ((bitcast<u32>(phi[k]) & 0x7f800000u) == 0x7f800000u) { local[lane].w = 0x7f800000u; }
  }
  for (var stride = 64u; stride > 0u; stride /= 2u) {
    workgroupBarrier();
    if (lane < stride) { local[lane] = max(local[lane],local[lane+stride]); }
  }
  if (lane == 0u) {
    for (var i = 0u; i < 4u; i++) { atomicMax(&peak[i],local[0][i]); }
  }
}`;
}

/** Projected, fixed-step SSP-RK3 on a staggered 2D grid, with a passive tracer. */
export async function createWebGPUFlow2D(device,options) {
  const config = prepare(options);
  const { grid, fluid, density, dt, guard, dynamic, sample } = config;
  const { nx, ny, n, dx, dy } = grid;
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(n/128);
    if (device.limits.maxStorageBuffersPerShaderStage < 7 || groups > device.limits.maxComputeWorkgroupsPerDimension ||
        16*n > Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize)) {
      throw new RangeError('Flow grid exceeds device limits');
    }
    const pressure = await createGPUProjection2D(ctx,grid,config.projection);
    const readPressure = createPressureReader(grid,fluid);
    const horizontal = await ctx.kernel(momentum(config,true),'Horizontal momentum');
    const vertical = await ctx.kernel(momentum(config,false),'Vertical momentum');
    const dye = await ctx.kernel(dyeShader(config),'Limited dye advection');
    const inspect = await ctx.kernel(monitor(config),'Flow stability');
    const mask = ctx.buffer(fluid), cells = ctx.buffer(config.cells), force = ctx.buffer(config.force);
    const weights = [1,1/4,2/3].map(w => ctx.buffer(new Float32Array([w])));
    function field(initial) {
      return { u:ctx.buffer(initial ? config.u : 4*grid.nu), v:ctx.buffer(initial ? config.v : 4*grid.nv),
        dye:ctx.buffer(initial ? config.tracer : 4*n) };
    }
    let state = field(true), a = field(false), b = field(false);
    let substeps = 0;
    // Bound command buffers even for long relaxation solves. Each projected
    // stage writes independent maxima so batch length cannot change the guard.
    const maxBatch = dynamic ? 1 : Math.min(8,Math.max(1,Math.floor(128/pressure.iterations)));
    const peak = ctx.buffer(16), log = ctx.buffer(maxBatch*3*16);
    function project(encoder,out,index) {
      pressure.project(encoder,out.u,out.v,mask);
      ctx.clear(encoder,peak);
      inspect(encoder,[out.u,out.v,out.dye,pressure.phi,peak],groups);
      encoder.copyBufferToBuffer(peak,0,log,16*index,16);
    }
    async function validate(count) {
      const values = await ctx.read(log,Float32Array,4*count);
      for (let j=0; j<values.length; j+=4) guard(values[j],values[j+1],values[j+2],values[j+3]);
    }
    const init = ctx.encoder();
    project(init,state,0);
    ctx.submit(init);
    await validate(1);

    function stage(encoder,src,out,index,tick) {
      const s = index%3, weight = weights[s];
      // Queue writes precede a submission. A time-dependent force therefore
      // needs its own submission per stage to retain the sampled value.
      if (dynamic) {
        sample((tick+(s === 0 ? 0 : s === 1 ? 1 : 0.5))*dt);
        ctx.write(force,config.force);
      }
      horizontal(encoder,[src.u,src.v,state.u,out.u,cells,force,weight],groups);
      vertical(encoder,[src.v,src.u,state.v,out.v,cells,force,weight],groups);
      dye(encoder,[src.u,src.v,src.dye,state.dye,out.dye,cells,weight],groups);
      project(encoder,out,index);
      if (dynamic) ctx.submit(encoder);
    }

    async function advance(ticks,prior) {
      substeps = ticks;
      while (ticks) {
        const count = Math.min(ticks,maxBatch);
        const encoder = ctx.encoder();
        for (let i=0; i<count; i++) {
          stage(encoder,state,a,3*i,prior+i);
          stage(dynamic ? ctx.encoder() : encoder,a,b,3*i+1,prior+i);
          stage(dynamic ? ctx.encoder() : encoder,b,a,3*i+2,prior+i);
          [state,a] = [a,state];
        }
        if (!dynamic) ctx.submit(encoder);
        await validate(3*count);
        prior += count;
        ticks -= count;
      }
    }

    async function snapshot(ticks) {
      const u = await ctx.read(state.u), v = await ctx.read(state.v), dye = await ctx.read(state.dye);
      const p = ticks ? readPressure(await ctx.read(pressure.phi),1.5*density/dt) : new Float64Array(n);
      let dyeMass = 0, kineticEnergy = 0, maxDivergence = 0;
      for (let k=0; k<n; k++) if (fluid[k]) {
        const f = k+Math.floor(k/nx);
        dyeMass += dye[k];
        kineticEnergy += u[f]**2+v[k]**2;
        maxDivergence = Math.max(maxDivergence,Math.abs((u[f+1]-u[f])/dx+(v[k+nx]-v[k])/dy));
      }
      return { time:ticks*dt, nx, ny, dx, dy, u, v, dye, pressure:p, fluid:Uint8Array.from(fluid),
        solver:pressure.solver, substeps, iterations:pressure.iterations*(ticks ? 3*substeps : 1),
        maxDivergence:finite(maxDivergence), dyeMass:finite(dyeMass*dx*dy),
        kineticEnergy:finite(0.5*density*kineticEnergy*dx*dy) };
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
