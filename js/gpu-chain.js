import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

// Fixed walls, n scalar displacements, n+1 springs. Spring i is to the
// left of mass i. Store dt times each acceleration coefficient so a
// Verlet kick needs only the two nearest differences.
function sampleVector(values,n,material = false) {
  const scalar = material && typeof values === 'number';
  if (!scalar && (!(Array.isArray(values) || values instanceof Float64Array ||
      values instanceof Float32Array) || values.length !== n)) {
    throw new RangeError('Wrong chain vector length');
  }
  const array = scalar ? new Float64Array(n).fill(values) : Float64Array.from(values);
  for (let i=0; i<n; i++) {
    const x = array[i];
    if ((!scalar && typeof values[i] !== 'number') || !Number.isFinite(x) ||
        (material ? x < 1e-18 || x > 1e18 : Math.abs(x) > 1e12)) {
      throw new RangeError('Invalid chain state or material');
    }
  }
  return array;
}

function prepare({ x, v, mass = 1, spring = 1, dt } = {}) {
  const n = x?.length;
  if (!Number.isSafeInteger(n) || n < 1 || n > 2**22 ||
      !Number.isFinite(dt) || Math.abs(dt) < 1e-8 || Math.abs(dt) > 1e8) {
    throw new RangeError('Invalid chain size or timestep');
  }
  x = sampleVector(x,n);
  v = v === undefined ? new Float64Array(n) : sampleVector(v,n);
  const m = sampleVector(mass,n,true), k = sampleVector(spring,n+1,true);
  const left = new Float64Array(n), right = new Float64Array(n);
  let bound = 0, uniform = true;
  for (let i=0; i<n; i++) {
    left[i] = dt*k[i]/m[i];
    right[i] = dt*k[i+1]/m[i];
    if (m[i] !== m[0] || k[i+1] !== k[0]) uniform = false;
    // Absolute row sum of M^-1 K. Each end wall contributes only once.
    const row = k[i]+k[i+1] + (i ? k[i] : 0) + (i+1<n ? k[i+1] : 0);
    bound = Math.max(bound,row/m[i]);
  }
  if (uniform) bound = 4*k[0]/m[0] * Math.cos(Math.PI/(2*(n+1)))**2;
  if (dt*dt*bound >= 4*(1-2**-20)) {
    throw new RangeError('Chain outside the Verlet stability bound, reduce dt');
  }
  return { n,x,v,m,k,dt,left,right,uniform };
}

function report({ n,m,k,dt },ticks,x,v) {
  let kinetic = 0, potential = 0, correction = 0, previous = 0;
  for (let i=0; i<n; i++) {
    const stretch = x[i]-previous;
    const next = (i+1<n ? x[i+1] : 0)-x[i];
    const force = k[i+1]*next-k[i]*stretch;
    kinetic += 0.5*m[i]*v[i]*v[i];
    potential += 0.5*k[i]*stretch*stretch;
    correction += force*force/m[i];
    previous = x[i];
  }
  potential += 0.5*k[n]*previous*previous;
  const energy = kinetic+potential;
  const modifiedEnergy = energy-dt*dt*correction/8;
  return { time:ticks*dt,x,v,kinetic,potential,energy,modifiedEnergy };
}

// Padded end points have zero displacement. A null destination requests
// just the final half kick and leaves the displacements untouched.
function update(x,v,next,left,right,dt,scale) {
  for (let i=0; i<v.length; i++) {
    const centre = x[i+1];
    const kick = left[i]*(x[i]-centre) + right[i]*(x[i+2]-centre);
    const speed = v[i]+scale*kick;
    const value = next ? centre + dt*speed : centre;
    if (!(Math.abs(speed)<=1e12 && Math.abs(value)<=1e12)) {
      throw new RangeError('Chain state outside supported range');
    }
    v[i] = speed;
    if (next) next[i+1] = value;
  }
}

/** Double-precision nearest-neighbour velocity Verlet with fixed end walls. */
export function createCPUChain(options) {
  const { x:initial,n,m,k,dt,left,right,v } = prepare(options);
  const material = { n,m,k,dt };
  let x = new Float64Array(n+2), next = new Float64Array(n+2);
  x.set(initial,1);
  let ticks = 0, closed = false;
  function active() {
    if (closed) throw new Error('Chain has been destroyed');
  }
  function step(count = 1) {
    active();
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(ticks+count)) {
      throw new RangeError('Expected a non-negative, safe number of ticks');
    }
    if (!count) return;
    try {
      for (let t=0; t<count; t++) {
        update(x,v,next,left,right,dt,t ? 1 : 0.5);
        const old = x;
        x = next;
        next = old;
      }
      update(x,v,null,left,right,dt,0.5);
    } catch (error) {
      closed = true;
      throw error;
    }
    ticks += count;
  }
  function snapshot() {
    active();
    return report(material,ticks,Array.from(x.subarray(1,n+1)),Array.from(v));
  }
  return { step,snapshot,destroy() { closed = true; } };
}

// Local displacements alternate between two lines with a zero at each
// end. Each lane keeps its velocity in a register. For a long chain,
// discard one outer neighbour on each side after every kick, including
// the final half kick. This leaves only exact stencil dependencies.
function shader({ dt,uniform,left },width,whole) {
  return `
const dt = ${Math.fround(dt)}f;
const width = ${width}u;
const whole = ${whole};
const pitch = width+2u;
@group(0) @binding(0) var<storage,read> src: array<vec2f>;
@group(0) @binding(1) var<storage,read_write> dst: array<vec2f>;
@group(0) @binding(2) var<storage,read> count: u32;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;
${uniform ? '' : '@group(0) @binding(4) var<storage,read> coeff: array<vec2f>;'}
var<workgroup> line: array<f32,2u*pitch>;
var<workgroup> lengthInTicks: u32;

fn checked(value: f32) -> f32 {
  if (!(abs(value) <= 1e12)) {
    atomicOr(&fault,1u);
    return 0.0;
  }
  return value;
}
fn impulse(offset: u32, x: f32, factor: vec2f) -> f32 {
  return dot(factor,vec2f(line[offset-1u],line[offset+1u])-x);
}

@compute @workgroup_size(${width})
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u) {
  if (lane == 0u) { lengthInTicks = count; }
  let ticks = workgroupUniformLoad(&lengthInTicks);
  let halo = select(ticks+1u,0u,whole);
  // Negative indices wrap above the valid unsigned range.
  let i = group.x*(width-2u*halo)+lane-halo;
  let valid = i < arrayLength(&src);
  var q = vec2f(0);
  var factor = vec2f(0);
  if (valid) {
    q = src[i];
    factor = ${uniform ? `vec2f(${Math.fround(left[0])}f)` : 'coeff[i]'};
  }
  var offset = lane+1u;
  line[offset] = q.x;
  for (var t = 0u; t < ticks; t++) {
    workgroupBarrier();
    if (valid && (whole || (lane > t && lane+t+1u < width))) {
      q.y = checked(q.y + select(1.0,0.5,t==0u)*impulse(offset,q.x,factor));
      q.x = checked(q.x + dt*q.y);
    }
    offset = lane+1u + ((t+1u)%2u)*pitch;
    line[offset] = q.x;
  }
  workgroupBarrier();
  if (valid && lane >= halo && lane+halo < width) {
    q.y = checked(q.y + 0.5*impulse(offset,q.x,factor));
    dst[i] = q;
  }
}`;
}

function pack(a,b) {
  const data = new Float32Array(2*a.length);
  for (let i=0; i<a.length; i++) {
    data[2*i] = a[i];
    data[2*i+1] = b[i];
    if ((a[i] && Math.abs(data[2*i]) < 2**-126) || (b[i] && Math.abs(data[2*i+1]) < 2**-126)) {
      throw new RangeError('Rescale chain data to fit float32');
    }
  }
  return data;
}

/** GPU velocity Verlet. A short chain fits in a single workgroup.
 * Long chains use overlapping tiles, retaining a disjoint interior. */
export async function createWebGPUChain(device,options) {
  const system = prepare(options);
  const { n,x,v,left,right,uniform,m,k,dt } = system;
  if (uniform && Math.abs(Math.fround(left[0])) < 2**-126) {
    throw new RangeError('Rescale the chain impulse coefficient to fit float32');
  }
  const diagnostics = { n,m,k,dt };
  const ctx = createGPUContext(device);
  try {
    const limits = device.limits;
    const width = Math.min(256,limits.maxComputeInvocationsPerWorkgroup,
      limits.maxComputeWorkgroupSizeX,2**Math.ceil(Math.log2(n)));
    const whole = n<=width;
    const block = whole ? 128 : 16;
    if (width < Math.min(n,64) || limits.maxStorageBuffersPerShaderStage < (uniform ? 4 : 5) ||
        (!whole && Math.ceil(n/(width-2*(block+1))) > limits.maxComputeWorkgroupsPerDimension)) {
      throw new RangeError('Chain exceeds GPU limits');
    }
    const run = await ctx.kernel(shader(system,width,whole),'Fixed-wall chain Verlet');
    let src = ctx.buffer(pack(x,v)), dst = ctx.buffer(8*n);
    const material = uniform ? [] : [ctx.buffer(pack(left,right))];
    const fault = ctx.buffer(4), lengths = new Map();

    async function advance(count) {
      while (count) {
        const commands = ctx.encoder();
        // Bound both dispatch count and total mass updates per submission.
        const batch = Math.min(count,64*block,Math.floor(2**23/n));
        let remaining = batch;
        while (remaining) {
          const ticks = Math.min(remaining,block);
          if (!lengths.has(ticks)) lengths.set(ticks,ctx.buffer(new Uint32Array([ticks])));
          const groups = whole ? 1 : Math.ceil(n/(width-2*(ticks+1)));
          run(commands,[src,dst,lengths.get(ticks),fault,...material],groups);
          [src,dst] = [dst,src];
          remaining -= ticks;
        }
        ctx.submit(commands);
        const [error] = await ctx.read(fault,Uint32Array);
        if (error) throw new RangeError('Chain state outside supported range');
        count -= batch;
      }
    }
    async function snapshot(ticks) {
      const data = await ctx.read(src);
      const positions = new Array(n), velocity = new Array(n);
      for (let i=0; i<n; i++) {
        positions[i] = data[2*i];
        velocity[i] = data[2*i+1];
      }
      return report(diagnostics,ticks,positions,velocity);
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
