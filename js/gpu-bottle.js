import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';
import { driftCode, coupleCode } from './gpu-bottle-body.js';
import { createGPUCavity } from './gpu-cavity.js';
import { createGPUParticleKernel } from './gpu-particle-kernel.js';
import { shape } from './bottle3d-shape.js';
import { prepareBottle, bottleSnapshot } from './bottle3d-body.js';
import { sound } from './particle-kernel.js';

function pack(x, y, z, origin) {
  // One unused entry for dry runs gives the shell shader valid bindings.
  const data = new Float32Array(4*Math.max(x.length,1));
  for (let i = 0; i < x.length; i++) {
    data[4*i] = x[i]-origin[0];
    data[4*i+1] = y[i]-origin[1];
    data[4*i+2] = z[i]-origin[2];
  }
  return data;
}

function unpack(data, x, y, z, origin) {
  for (let i = 0; i < x.length; i++) {
    x[i] = data[4*i]+origin[0];
    y[i] = data[4*i+1]+origin[1];
    z[i] = data[4*i+2]+origin[2];
  }
}

/** A device-resident 500 mL bottle. Each step advances 1/60 s, with the
 * same adaptive substep rule and physical units as createBottleFlip3D. */
export async function createWebGPUBottleFlip3D(device, options = {}) {
  const { b, p, count, method, spacing, gravity, floor, friction, restitution,
    refinement, radius, wasm } = prepareBottle(options, true);
  const { capacity = 96, iterations = 12 } = options;
  if (wasm !== undefined || !Number.isInteger(capacity) || capacity < 1 || capacity > 1024 ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 256 ||
      (count && p.mass < 1e-20)) throw new RangeError('Invalid GPU bottle settings');
  const ctx = createGPUContext(device);
  try {
    if (device.limits.maxStorageBuffersPerShaderStage < (count ? 7 : 6)) {
      throw new RangeError('Insufficient storage bindings for a GPU bottle');
    }
    // The floor fixes y = 0. Remove the horizontal launch offset and
    // store water positions and velocities relative to the moving shell.
    // All axes stay parallel to the world axes.
    const origin = [b.p[0],0,b.p[2]];
    const initial = new Float32Array(36);
    initial.set([0,b.p[1],0,b.mass,...b.v,b.inv,...b.q,...b.L,b.diff,...b.w,p.mass,0,1]);
    const body = ctx.buffer(initial);
    const positions = ctx.buffer(pack(p.x,p.y,p.z,b.p));
    const velocities = ctx.buffer(pack(p.vx,p.vy,p.vz,b.v));
    const contacts = ctx.buffer(32*Math.max(1,count));
    const rings = ctx.buffer(new Float32Array(shape.profile.flat()));
    const status = ctx.buffer(12);
    const input = new Float32Array([0,gravity,1/60,0,spacing,radius,refinement,
      method === 'sph' ? sound : 0,Number(floor),friction,restitution,0,origin[0],origin[2]]);
    const params = ctx.buffer(input);
    const drift = await ctx.kernel(driftCode, 'Bottle CFL step and torque-free rotation');
    const couple = await ctx.kernel(coupleCode, 'Water and shell contact impulses');
    const cavity = count && await createGPUCavity(ctx,count,spacing);
    const water = count && await createGPUParticleKernel(ctx,count,{ method, spacing, capacity, iterations });
    const motion = [body,params,velocities];
    const coupling = [...motion,positions,contacts,rings];

    // Estimate only the command count. The device selects every dt and
    // masks surplus substeps when the exact frame interval has elapsed.
    const batchLimit = method === 'dfsph' && count ? Math.max(1,Math.floor(512/(4*iterations+10))) : 32;
    let estimate = Math.ceil(1/(60*spacing) * refinement * (method === 'sph'
      ? 4*(sound+radius*Math.hypot(...b.w)) : (1+radius*Math.hypot(...b.w))/0.35));
    async function advance(frames, previous) {
      for (let f = 1; f <= frames; f++) {
        input[11] = (previous+f)/60;
        ctx.write(params,input);
        let left = 1/60, steps = 0;
        while (left > 0) {
          const batch = Math.min(batchLimit,Math.max(1,estimate-steps));
          const commands = ctx.encoder();
          for (let i = 0; i < batch; i++) {
            drift(commands,motion,1);
            if (count) {
              water.kick(commands,positions,velocities,params);
              cavity(commands,positions,velocities,body,params,contacts);
            }
            couple(commands,coupling,1);
            if (count) water.divergence(commands,positions,velocities,params);
          }
          commands.copyBufferToBuffer(params,8,status,0,8);
          if (count) commands.copyBufferToBuffer(water.fault,0,status,8,4);
          ctx.submit(commands);
          const state = await ctx.read(status);
          if (new Uint32Array(state.buffer)[2]) await water.check();
          if (!(state[0] >= 0 && state[0] < left && state[1] > steps && state[1] <= 8192)) {
            throw new RangeError('Unresolvable GPU bottle substep');
          }
          [left,steps] = state;
          if (left > 0) estimate = Math.ceil(steps/(1-left*60));
        }
        estimate = steps;
      }
    }

    async function snapshot(frame) {
      const data = await ctx.read(body);
      const flags = new Uint32Array(data.buffer);
      const xyz = i => Array.from(data.subarray(i,i+3));
      function orientation(i) {
        const q = data.subarray(i,i+4);
        const length = Math.hypot(...q);
        if (!(Math.abs(length-1) < 1e-4)) throw new RangeError('Invalid GPU bottle orientation');
        return Array.from(q, x => x/length);
      }
      b.p = xyz(0).map((x,k) => x+origin[k]);
      b.v = xyz(4);
      b.q = orientation(8);
      b.L = xyz(12);
      b.w = xyz(16);
      if (count) {
        unpack(await ctx.read(positions),p.x,p.y,p.z,b.p);
        unpack(await ctx.read(velocities),p.vx,p.vy,p.vz,b.v);
      }
      const hit = flags[23] ? { velocity: xyz(24), time: data[27],
        orientation: orientation(28), omega: xyz(32) } : null;
      const state = bottleSnapshot(b,p,frame,spacing,gravity,!!flags[22],hit);
      if (!Number.isFinite(state.totals.kinetic+state.totals.potential)) {
        throw new RangeError('Non-finite bottle state');
      }
      return state;
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
