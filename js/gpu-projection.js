// Staggered MAC projection. The lower and left periodic faces are canonical.
import { grid2D } from './fluid-grid.js';
import { createGPUMultigrid, supportsMultigrid } from './gpu-multigrid.js';
import { createGPUContext } from './gpu-runtime.js';

function geometry({ nx, ny, n, px, py, dx, dy }, air) {
  return `
const nx = ${nx}u;
const ny = ${ny}u;
const n = ${n}u;
const px = ${px};
const py = ${py};
const air = ${air};
const ax = ${Math.fround(1/dx)}f;
const ay = ${Math.fround(1/dy)}f;
@group(0) @binding(0) var<storage,read> mask: array<u32>;

fn neighbours(k: u32) -> vec4u {
  let i = k%nx;
  let j = k/nx;
  // A self-link is a solid face (zero normal speed and pressure gradient).
  var r = vec4u(select(k-1u,select(k,k+nx-1u,px),i==0u),
                select(k+1u,select(k,k+1u-nx,px),i+1u==nx),
                select(k-nx,select(k,k+n-nx,py),j==0u),
                select(k+nx,select(k,k+nx-n,py),j+1u==ny));
  if (!air) {
    for (var b = 0u; b < 4u; b++) {
      if (mask[r[b]] == 0u) { r[b] = k; }
    }
  }
  return r;
}
`;
}

const rhsCode = `
@group(0) @binding(1) var<storage,read> u: array<f32>;
@group(0) @binding(2) var<storage,read> v: array<f32>;
@group(0) @binding(3) var<storage,read_write> rhs: array<f32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= n) { return; }
  if (mask[k] == 0u) { rhs[k] = 0.0; return; }
  let f = k + k/nx;
  let east = select(f+1u,f+1u-nx,px && k%nx==nx-1u);
  let north = select(k+nx,k+nx-n,py && k>=n-nx);
  let r = neighbours(k);
  rhs[k] = ax*(select(0.0,u[f],r.x!=k)-select(0.0,u[east],r.y!=k))
         + ay*(select(0.0,v[k],r.z!=k)-select(0.0,v[north],r.w!=k));
}`;

const correctCode = add => `
@group(0) @binding(1) var<storage,read_write> u: array<f32>;
@group(0) @binding(2) var<storage,read_write> v: array<f32>;
@group(0) @binding(3) var<storage,read> phi: array<f32>;
${add ? '@group(0) @binding(4) var<storage,read_write> sum: array<f32>;' : ''}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= n) { return; }
  let r = neighbours(k);
  let f = k + k/nx;
  ${add ? 'sum[k] += phi[k];' : ''}
  let open = mask[k] != 0u || air;
  let a = select(0.0,u[f]-ax*(phi[k]-phi[r.x]),open && r.x!=k);
  let b = select(0.0,v[k]-ay*(phi[k]-phi[r.z]),open && r.z!=k);
  u[f] = a;
  v[k] = b;
  if (k%nx==0u) { u[f+nx] = select(0.0,a,px); }
  if (k<nx) { v[k+n] = select(0.0,b,py); }
}`;

// Red/black SOR on bipartite stencils. An odd periodic seam joins equal
// parities. Give the last site of such an axis a third colour before
// adding the two axis colours modulo three.
function relaxationCode(grid, iterations, colours, local) {
  const { nx, ny, px, py, n } = grid;
  const omega = Math.min(1.98, 2/(1+Math.sin(Math.PI/Math.max(nx,ny))));
  const array = local ? 'cache' : 'phi';
  const colour = (name,odd) => odd ? `select(${name}%2u,2u,${name}+1u==n${name})` : name+'%2u';
  return `
@group(0) @binding(1) var<storage,read> rhs: array<f32>;
@group(0) @binding(2) var<storage,read_write> phi: array<f32>;
${local ? `var<workgroup> cache: array<f32,${n}>;` : '@group(0) @binding(3) var<storage,read> phase: u32;'}

fn sweep(k: u32, colour: u32) {
  let x = k%nx;
  let y = k/nx;
  if ((${colour('x',px && nx%2)}+${colour('y',py && ny%2)})%${colours}u != colour || mask[k]==0u) { return; }
  let r = neighbours(k);
  let old = ${array}[k];
  let weights = select(vec4f(0),vec4f(ax*ax,ax*ax,ay*ay,ay*ay),r!=vec4u(k));
  let diagonal = dot(weights,vec4f(1));
  if (diagonal == 0.0) { return; }
  let delta = vec4f(${array}[r.x],${array}[r.y],${array}[r.z],${array}[r.w])-old;
  ${array}[k] = old + ${omega}f*((rhs[k]+dot(weights,delta))/diagonal);
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  ${local ? `
  for (var sweepIndex = 0u; sweepIndex < ${iterations}u; sweepIndex++) {
    for (var c = 0u; c < ${colours}u; c++) {
      for (var k = id.x; k < n; k += 128u) { sweep(k,c); }
      workgroupBarrier();
    }
  }
  for (var k = id.x; k < n; k += 128u) { phi[k] = cache[k]; }` : `
  if (id.x < n) { sweep(id.x,phase); }`}
}`;
}

async function relaxation(ctx, grid, code, iterations) {
  const { n, px, py, nx, ny } = grid;
  const colours = (px && nx%2) || (py && ny%2) ? 3 : 2;
  const local = 4*n <= Math.min(16384,ctx.device.limits.maxComputeWorkgroupStorageSize);
  const run = await ctx.kernel(code+relaxationCode(grid,iterations,colours,local),'Coloured pressure relaxation');
  if (local) return (encoder,mask,rhs,phi) => run(encoder,[mask,rhs,phi],1);
  const phases = Array.from({ length:colours }, (_,k) => ctx.buffer(new Uint32Array([k])));
  return (encoder,mask,rhs,phi) => {
    ctx.clear(encoder,phi);
    for (let i = 0; i < iterations; i++) {
      for (const phase of phases) run(encoder,[mask,rhs,phi,phase],Math.ceil(n/128));
    }
  };
}

export function defaultSweeps({ nx, ny }) {
  return Math.min(4096,Math.max(100,4*Math.max(nx,ny)));
}

/** Internal operator used by both grid solvers. Mask words are zero for
 * empty cells. The rectangular domain itself always has solid or periodic ends. */
export async function createGPUProjection2D(ctx, grid, { freeSurface = false, obstacles = false,
  solver = 'auto', iterations = defaultSweeps(grid), cycles = 4 } = {}) {
  const { n, nu, nv, dx, dy } = grid;
  if (![freeSurface,obstacles].every(x => typeof x === 'boolean') || (freeSurface && obstacles) ||
      !['auto','multigrid','relaxation'].includes(solver) ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 4096 ||
      !Number.isInteger(cycles) || cycles < 1 || cycles > 32 ||
      ![dx,dy].every(h => h >= 1e-8 && h <= 1e8)) throw new RangeError('Invalid projection settings');
  const compatible = !freeSurface && !obstacles && supportsMultigrid(grid);
  if (solver === 'auto') solver = compatible ? 'multigrid' : 'relaxation';
  if (solver === 'multigrid' && !compatible) throw new RangeError('Multigrid needs a compatible full rectangle');
  const code = geometry(grid,freeSurface);
  const divergence = await ctx.kernel(code+rhsCode,'Pressure right-hand side');
  const correct = await ctx.kernel(code+correctCode(false),'MAC pressure gradient');
  const rhs = ctx.buffer(4*n), phi = ctx.buffer(4*n);
  const groups = Math.ceil(n/128);
  const mg = solver === 'multigrid' && await createGPUMultigrid(ctx,grid,cycles);
  const budget = mg ? mg.iterations : iterations;
  // A long-wavelength pressure is much larger than its neighbour
  // differences. Restart on the remaining divergence to keep those small
  // differences resolvable in float32, without adding solver iterations.
  const split = mg ? budget >= 4 : budget >= 128 && budget%2 === 0;
  const first = split ? Math.ceil(budget/2) : budget;
  const solve = !mg && await relaxation(ctx,grid,code,first);
  const extra = split && ctx.buffer(4*n);
  const accumulate = split && await ctx.kernel(code+correctCode(true),'Residual MAC correction');
  function project(encoder,u,v,fluid) {
    if (u?.size !== 4*nu || v?.size !== 4*nv || fluid?.size !== 4*n ||
        new Set([u,v,fluid,phi]).size !== 4) throw new RangeError('Invalid MAC buffers');
    divergence(encoder,[fluid,u,v,rhs],groups);
    if (mg) mg(encoder,rhs,phi,first);
    else solve(encoder,fluid,rhs,phi);
    correct(encoder,[fluid,u,v,phi],groups);
    if (split) {
      divergence(encoder,[fluid,u,v,rhs],groups);
      if (mg) mg(encoder,rhs,extra,budget-first);
      else solve(encoder,fluid,rhs,extra);
      accumulate(encoder,[fluid,u,v,extra,phi],groups);
    }
  }
  return { project, phi, solver, iterations:budget };
}

// Each sealed component has a separate constant null mode. With zero
// initial potential, the CPU Jacobi-preconditioned CG directions have
// zero diagonal-weighted sum in each component, since their residuals
// sum to zero. Reproduce that convention before the shared mean shift.
function componentGauge({ n,nx,cell,dx,dy },fluid) {
  const xx = (1/dx)**2, yy = (1/dy)**2;
  const order = new Uint32Array(n), diagonal = new Float64Array(n), ends = [];
  let head = 0, tail = 0;
  function visit(k) {
    if (k<0 || !fluid[k]) return 0;
    if (!diagonal[k]) {
      diagonal[k] = 1; // Mark on discovery. Compute the weight when dequeued.
      order[tail++] = k;
    }
    return 1;
  }
  for (let seed=0; seed<n; seed++) {
    if (!fluid[seed] || diagonal[seed]) continue;
    visit(seed);
    while (head<tail) {
      const k = order[head++], i = k%nx, j = Math.floor(k/nx);
      const horizontal = visit(cell(i-1,j))+visit(cell(i+1,j));
      const vertical = visit(cell(i,j-1))+visit(cell(i,j+1));
      // An isolated cell has zero potential before global centring.
      diagonal[k] = xx*horizontal+yy*vertical || 1;
    }
    ends.push(tail);
  }
  if (ends.length<2) return null;
  return p => {
    let start = 0;
    for (const end of ends) {
      let sum = 0, weight = 0;
      for (let i=start; i<end; i++) {
        const k = order[i];
        sum += diagonal[k]*p[k];
        weight += diagonal[k];
      }
      const shift = sum/weight;
      for (let i=start; i<end; i++) p[order[i]] -= shift;
      start = end;
    }
  };
}

// Only static masks need a connectivity pass. Air fixes the pressure
// reference directly. The hybrid solver supplies a fresh mask each tick.
export function createPressureReader(grid,fluid,freeSurface=false) {
  const gauges = !freeSurface && fluid.includes(0) && componentGauge(grid,fluid);
  return (phi,scale=1) => pressureField(phi,fluid,scale,freeSurface,gauges);
}

export function pressureField(phi,fluid,scale,freeSurface=false,gauges=null) {
  const p = Float64Array.from(phi);
  if (gauges) gauges(p);
  let sum = 0, count = 0;
  for (let k=0; k<p.length; k++) if (fluid[k]) {
    sum += p[k];
    count++;
  }
  if (!count || !Number.isFinite(sum) || !Number.isFinite(scale)) throw new RangeError('Invalid pressure field');
  const shift = freeSurface && count < p.length ? 0 : sum/count;
  for (let k=0; k<p.length; k++) {
    p[k] = fluid[k] ? scale*(p[k]-shift) : 0;
    if (!Number.isFinite(p[k])) throw new RangeError('Invalid pressure field');
  }
  return p;
}

function field(values, length) {
  if (!(Array.isArray(values) || ArrayBuffer.isView(values)) || values.length !== length) {
    throw new RangeError('Wrong MAC field length');
  }
  return Float32Array.from(values, x => {
    if (!Number.isFinite(x) || Math.abs(x) > 1e12) throw new RangeError('Rescale the input velocity');
    return x;
  });
}

/** Reusable discrete Helmholtz projection of staggered face fields.
 * Return the velocity potential in m²/s, without density or time scaling. */
export async function createWebGPUProjection2D(device, options) {
  const grid = grid2D(options);
  const { n, nx, ny, nu, nv, dx, dy } = grid;
  const { freeSurface = false, solver, iterations, cycles } = options;
  const mask = options.fluid === undefined ? new Uint32Array(n).fill(1) : options.fluid;
  if (!(Array.isArray(mask) || ArrayBuffer.isView(mask)) || mask.length !== n ||
      !mask.includes(1)) {
    throw new RangeError('Expected a binary cell mask with at least one fluid cell');
  }
  const fluid = Uint32Array.from(mask, x => {
    if (x !== 0 && x !== 1) throw new RangeError('Expected a binary cell mask');
    return x;
  });
  const ctx = createGPUContext(device);
  try {
    const op = await createGPUProjection2D(ctx,grid,{
      freeSurface, obstacles:!freeSurface && fluid.includes(0), solver, iterations, cycles,
    });
    const readPressure = createPressureReader(grid,fluid,freeSurface);
    const u = ctx.buffer(4*nu), v = ctx.buffer(4*nv), cells = ctx.buffer(fluid);
    let busy = false, closed = false;
    async function project(input) {
      if (closed || busy) throw new Error(closed ? 'Projection has been destroyed' : 'Await the previous projection');
      const a = field(input?.u,nu), b = field(input?.v,nv);
      busy = true;
      try {
        ctx.write(u,a);
        ctx.write(v,b);
        const commands = ctx.encoder();
        op.project(commands,u,v,cells);
        ctx.submit(commands);
        const x = await ctx.read(u), y = await ctx.read(v);
        const phi = readPressure(await ctx.read(op.phi));
        let maxDivergence = 0;
        for (let k=0; k<n; k++) if (fluid[k]) {
          const i = k+Math.floor(k/nx);
          maxDivergence = Math.max(maxDivergence,Math.abs((x[i+1]-x[i])/dx+(y[k+nx]-y[k])/dy));
        }
        if (!Number.isFinite(maxDivergence)) throw new RangeError('Non-finite projected velocity');
        return { u:x, v:y, phi, nx, ny, dx, dy, solver:op.solver, iterations:op.iterations, maxDivergence };
      } finally {
        busy = false;
      }
    }
    function destroy() {
      if (busy) throw new Error('Await the projection before destruction');
      closed = true;
      ctx.destroy();
    }
    return { project, destroy };
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
