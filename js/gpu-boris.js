import { borisStep } from './rigid.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

function scalar(x) {
  if (!Number.isFinite(x) || !Number.isFinite(Math.fround(x)) ||
      (x !== 0 && Math.abs(x) < 2 ** -126)) {
    throw new RangeError('Use zero or a normal finite float32 value');
  }
  return x;
}

function bounded(x) {
  if (Math.abs(scalar(x)) > 1e16) throw new RangeError('Rescale Boris state or step');
  return x;
}

function vector(row) {
  if (!(Array.isArray(row) || ArrayBuffer.isView(row)) || row.length !== 3) {
    throw new RangeError('Expected three components');
  }
  return Array.from(row, scalar);
}

function prepare({ q, v, dt, chargeToMass, electric = [0,0,0], magnetic = [0,0,0] }) {
  if (!Array.isArray(q) || !q.length || !Array.isArray(v) || v.length !== q.length ||
      !bounded(dt) || (typeof chargeToMass !== 'number' &&
      (!(Array.isArray(chargeToMass) || ArrayBuffer.isView(chargeToMass)) ||
       chargeToMass.length !== q.length))) {
    throw new RangeError('Expected positions, velocities, signed charge/mass and a nonzero time step');
  }
  scalar(dt / 2);
  const E = vector(electric), B = vector(magnetic);
  const ratios = Array.from(q, (_, i) => {
    const r = scalar(typeof chargeToMass === 'number' ? chargeToMass : chargeToMass[i]);
    const a = scalar(r * dt / 2);
    if (r && !a) throw new RangeError('Charge step underflow');
    for (const field of [...E, ...B]) bounded(a * field);
    return r;
  });
  const state = rows => Array.from(rows, row => vector(row).map(bounded));
  return { q: state(q), v: state(v), dt, E, B, ratios };
}

/** Independent particles in constant uniform fields, in SI units. */
export function createCPUBoris(options) {
  const { q, v, dt, E, B, ratios } = prepare(options);
  let ticks = 0;
  return {
    step(count = 1) {
      if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(count + ticks)) {
        throw new RangeError('Invalid tick count');
      }
      for (let t = 0; t < count; t++) {
        for (let i = 0; i < q.length; i++) {
          const next = borisStep(q[i], v[i], dt, ratios[i], E, B);
          q[i] = next.x;
          v[i] = next.v;
        }
        ticks++;
      }
    },
    snapshot: () => ({ q: q.map(x => x.slice()), v: v.map(x => x.slice()), time: ticks * dt }),
  };
}

// Fuse independent steps. Only the final pair of vectors leaves registers.
const code = `
struct Particle { x: vec4f, v: vec4f }
struct Fields { e: vec3f, halfDt: f32, b: vec3f, ticks: u32 }
@group(0) @binding(0) var<storage, read_write> state: array<Particle>;
@group(0) @binding(1) var<storage, read> field: Fields;
@group(0) @binding(2) var<storage, read_write> fault: atomic<u32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&state)) { return; }
  let a = state[i].x.w;
  var x = state[i].x.xyz;
  var v = state[i].v.xyz;
  let kick = a * field.e;
  let t = a * field.b;
  let s = (2.0 / (1.0 + dot(t,t))) * t;
  for (var n = 0u; n < field.ticks; n++) {
    x += field.halfDt * v;
    let minus = v + kick;
    let prime = minus + cross(minus,t);
    v = minus + cross(prime,s) + kick;
    x += field.halfDt * v;
    if (!all(abs(x) <= vec3f(1e16)) || !all(abs(v) <= vec3f(1e16))) {
      atomicStore(&fault, 1u);
      return;
    }
  }
  state[i] = Particle(vec4f(x,a),vec4f(v,0));
}`;

export async function createWebGPUBoris(device, options) {
  const { q, v, dt, E, B, ratios } = prepare(options);
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(q.length / 128);
    if (groups > device.limits.maxComputeWorkgroupsPerDimension ||
        q.length * 32 > device.limits.maxStorageBufferBindingSize) {
      throw new RangeError('Particle count exceeds device limits');
    }
    const packed = new Float32Array(8 * q.length);
    for (let i = 0; i < q.length; i++) {
      packed.set(q[i], 8*i);
      packed[8*i+3] = ratios[i] * dt / 2;
      packed.set(v[i], 8*i+4);
    }
    const state = ctx.buffer(packed);
    const params = ctx.buffer(new Float32Array([...E, scalar(dt / 2), ...B, 0]));
    const fault = ctx.buffer(4);
    const push = await ctx.kernel(code, 'Time-centred Boris push');
    async function advance(count) {
      while (count) {
        const batch = Math.min(count, 256);
        ctx.write(params, new Uint32Array([batch]), 28);
        const commands = ctx.encoder();
        push(commands, [state, params, fault], groups);
        ctx.submit(commands);
        if ((await ctx.read(fault, Uint32Array))[0]) throw new RangeError('Boris state exceeded safe range');
        count -= batch;
      }
    }
    async function snapshot(ticks) {
      const data = await ctx.read(state);
      const rows = k => Array.from(q, (_, i) => Array.from(data.subarray(8*i+k, 8*i+k+3)));
      return { q: rows(0), v: rows(4), time: ticks * dt };
    }
    return gpuSimulation(ctx, advance, snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
