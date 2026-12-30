import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function vector(row,d) {
  if (!(Array.isArray(row) || row instanceof Float64Array || row instanceof Float32Array) ||
      row.length !== d) throw new RangeError('Wrong vector length');
  return Array.from(row,finite);
}

function system({ m, q, v, G = 1, softening = 0, dt, acceleration } = {}) {
  const n = q?.length, d = q?.[0]?.length;
  if (!Array.isArray(q) || !n || ![1,2,3].includes(d) || !Array.isArray(v) || v.length !== n) {
    throw new RangeError('Expected one position and velocity per body in 1D, 2D or 3D');
  }
  m = vector(m,n);
  if (m.some(x => x <= 0) || finite(G) < 0 || finite(softening) < 0) {
    throw new RangeError('Expected positive masses and non-negative G and softening');
  }
  const copy = rows => Array.from(rows,row => vector(row,d));
  return { n, d, m, q:copy(q), v:copy(v), G, softening, dt:finite(dt),
    acceleration:acceleration === undefined ? Array(d).fill(0) : vector(acceleration,d) };
}

/** Double-precision direct solver. Visit each unordered pair once and
 * keep the final acceleration for the next Verlet step. */
export function createCPUNBody(options) {
  const { n, d, m, q, v, G, softening, dt, acceleration } = system(options);
  const x = new Float64Array(3*n), u = new Float64Array(3*n), a = new Float64Array(3*n);
  const gm = Float64Array.from(m,mass => finite(mass*G));
  const eps2 = finite(softening*softening);
  if ((G && gm.includes(0)) || (softening && !eps2)) throw new RangeError('Gravity underflow');
  for (let i=0; i<n; i++) {
    x.set(q[i],3*i);
    u.set(v[i],3*i);
  }
  const [ax,ay=0,az=0] = acceleration;
  function updateAcceleration() {
    for (let k=0; k<x.length; k+=3) {
      a[k] = ax;
      a[k+1] = ay;
      a[k+2] = az;
    }
    if (!G) return;
    for (let i=0; i<n; i++) {
      const k = 3*i, xi = x[k], yi = x[k+1], zi = x[k+2];
      let sx = a[k], sy = a[k+1], sz = a[k+2];
      for (let j=i+1; j<n; j++) {
        const l = 3*j;
        const dx = x[l]-xi, dy = x[l+1]-yi, dz = x[l+2]-zi;
        const r2 = dx*dx + dy*dy + dz*dz + eps2;
        if (!(r2 > 0 && r2 < Infinity)) throw new RangeError('Singular or unresolved gravitational separation');
        const inv = 1/Math.sqrt(r2);
        const fi = (gm[j]*inv)*inv, fj = (gm[i]*inv)*inv;
        const ux = dx*inv, uy = dy*inv, uz = dz*inv;
        sx += ux*fi;
        sy += uy*fi;
        sz += uz*fi;
        a[l] -= ux*fj;
        a[l+1] -= uy*fj;
        a[l+2] -= uz*fj;
      }
      a[k] = sx;
      a[k+1] = sy;
      a[k+2] = sz;
    }
  }
  let ticks = 0, closed = false;
  function active() {
    if (closed) throw new Error('N-body simulation has been destroyed');
  }
  function step(count = 1) {
    active();
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(ticks+count)) {
      throw new RangeError('Expected a non-negative, safe number of ticks');
    }
    try {
      finite((ticks+count)*dt);
      if (dt && count) {
        if (!ticks) updateAcceleration();
        const half = 0.5*dt;
        for (let t=0; t<count; t++) {
          for (let k=0; k<x.length; k++) {
            u[k] += half*a[k];
            x[k] = finite(x[k] + dt*u[k]);
          }
          if (G) updateAcceleration();
          for (let k=0; k<x.length; k++) u[k] = finite(u[k] + half*a[k]);
        }
      }
      ticks += count;
    } catch (error) {
      closed = true;
      throw error;
    }
  }
  const rows = data => Array.from({ length:n },(_,i) => Array.from(data.subarray(3*i,3*i+d)));
  function snapshot() {
    active();
    return { q:rows(x), v:rows(u), time:ticks*dt };
  }
  return { step, snapshot, destroy() { closed = true; } };
}

// Three contiguous planes of n vectors. The first holds positions and G*m,
// the second full or half-step velocities and the third accelerations.
// Only the drift changes positions. Each force pass reads a fixed position
// field while every invocation writes its own velocity and acceleration.
const fields = `
struct Parameters {
  field: vec3f,
  eps2: f32,
  dt: f32,
  minDistance2: f32,
}
@group(0) @binding(0) var<storage,read_write> state: array<vec4f>;
@group(0) @binding(1) var<storage,read> p: Parameters;
@group(0) @binding(2) var<storage,read_write> fault: atomic<u32>;

fn checked(x: vec3f) -> vec3f {
  if (!all(abs(x) <= vec3f(1e18))) {
    atomicOr(&fault,2u);
    return vec3f(0);
  }
  return x;
}
`;

function driftShader(free) {
  return fields + `
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let n = arrayLength(&state)/3u;
  if (i >= n) { return; }
  let kick = 0.5 * p.dt * ${free ? 'p.field' : 'state[2u*n+i].xyz'};
  let mid = checked(state[n+i].xyz + kick);
  let position = checked(state[i].xyz + p.dt * mid);
  state[i] = vec4f(position,state[i].w);
  state[n+i] = vec4f(${free ? 'checked(mid + kick)' : 'mid'},0);
}`;
}

const gravityShader = fields + `
var<workgroup> tile: array<vec4f,128>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u,
        @builtin(local_invocation_index) lane: u32) {
  let i = id.x;
  let n = arrayLength(&state)/3u;
  var pos: vec3f;
  if (i < n) { pos = state[i].xyz; }
  var a = vec3f(0);
  for (var start = 0u; start < n; start += 128u) {
    let count = min(n-start,128u);
    if (lane < count) { tile[lane] = state[start+lane]; }
    workgroupBarrier();
    if (i < n) {
      for (var j = 0u; j < count; j++) {
        if (start+j == i) { continue; }
        let r = tile[j].xyz - pos;
        let s = dot(r,r) + p.eps2;
        if (s < p.minDistance2) {
          atomicOr(&fault,1u);
          continue;
        }
        let inv = inverseSqrt(s);
        a += (r*inv) * ((tile[j].w*inv)*inv);
      }
    }
    workgroupBarrier();
  }
  if (i < n) {
    let acceleration = checked(a + p.field);
    state[2u*n+i] = vec4f(acceleration,0);
    state[n+i] = vec4f(checked(state[n+i].xyz + 0.5 * p.dt * acceleration),0);
  }
}`;

function normal(x,limit = 1e18) {
  const f = Math.fround(x);
  if (Math.abs(x) > limit || (x !== 0 && Math.abs(f) < 2**-126)) {
    throw new RangeError('Rescale the N-body problem to fit single precision');
  }
  return f;
}

/** Tiled direct gravity, with a ballistic path when G is zero. */
export async function createWebGPUNBody(device,options) {
  const { m, q, v, G, softening, dt, acceleration, n, d } = system(options);
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(n/128);
    const { maxStorageBufferBindingSize, maxBufferSize, maxComputeWorkgroupsPerDimension } = device.limits;
    if (groups > maxComputeWorkgroupsPerDimension || 48*n > Math.min(maxStorageBufferBindingSize,maxBufferSize)) {
      throw new RangeError('N-body system exceeds device limits');
    }
    const initial = new Float32Array(12*n);
    let maxGM = 0;
    for (let i=0; i<n; i++) {
      for (let k=0; k<d; k++) {
        initial[4*i+k] = normal(q[i][k]);
        initial[4*(n+i)+k] = normal(v[i][k]);
      }
      const gm = normal(G*m[i],1e36);
      if (G && !gm) throw new RangeError('G times mass is too small');
      initial[4*i+3] = gm;
      maxGM = Math.max(maxGM,gm);
    }
    const params = new Float32Array(8);
    params.set(acceleration.map(x => normal(x)));
    params[3] = normal(softening**2,1e36);
    if (softening && !params[3]) throw new RangeError('Squared softening is too small');
    // Limit individual contributions to about 1e28 so their intermediate
    // sum remains finite. Avoid inverse square roots of subnormal values.
    params[5] = Math.max(2**-126,maxGM*1e-28);
    const start = G && ctx.buffer(params);
    params[4] = normal(dt);
    if (dt) normal(params[4]/2);
    const state = ctx.buffer(initial), settings = ctx.buffer(params), fault = ctx.buffer(4);
    const drift = await ctx.kernel(driftShader(!G),'N-body drift');
    const kick = G && await ctx.kernel(gravityShader,'Tiled gravity and half kick');

    async function advance(ticks,prior) {
      if (!dt) return;
      while (ticks) {
        const batch = Math.min(ticks,128);
        const encoder = ctx.encoder();
        // Cache a(q) for the next tick. First evaluate it with a zero kick.
        if (!prior && kick) kick(encoder,[state,start,fault],groups);
        for (let k=0; k<batch; k++) {
          drift(encoder,[state,settings,fault],groups);
          if (kick) kick(encoder,[state,settings,fault],groups);
        }
        ctx.submit(encoder);
        const [status] = await ctx.read(fault,Uint32Array);
        if (status & 1) throw new RangeError('Singular or unresolved gravitational separation');
        if (status & 2) throw new RangeError('N-body state outside safe single-precision range');
        ticks -= batch;
        prior += batch;
      }
    }

    async function snapshot(ticks) {
      const data = await ctx.read(state,Float32Array,8*n);
      const rows = offset => Array.from({ length:n },(_,i) => {
        const base = 4*(offset+i);
        return Array.from(data.subarray(base,base+d));
      });
      return { q:rows(0), v:rows(n), time:ticks*dt };
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
