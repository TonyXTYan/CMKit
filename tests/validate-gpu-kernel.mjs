import { createGPUParticleKernel } from '../js/gpu-particle-kernel.js';
import { createGPUContext } from '../js/gpu-runtime.js';
import { particleKernel } from '../js/particle-kernel.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

const h = 0.01;
const settings = { spacing:h, soundSpeed:6, artificialViscosity:0.09,
  kinematicViscosity:0.0007, surfaceTension:0.07, density:980 };
const coordinates = ['x','y','z'], speeds = ['vx','vy','vz'];

function patch(d,side,scale) {
  const n = side**d;
  const positions = new Float32Array(4*n), velocities = new Float32Array(4*n);
  for (let i=0; i<n; i++) {
    for (let k=0; k<d; k++) {
      const lattice = Math.floor(i/(side**k))%side - (side-1)/2;
      const index = 4*i+k;
      positions[index] = h*scale*lattice;
      velocities[index] = -5*positions[index] + 0.03*Math.sin(7*i+k);
    }
    positions[4*i+3] = -12.5;
    velocities[4*i+3] = i+1;
  }
  return { n,positions,velocities };
}

function state(positions,velocities) {
  const n = positions.length/4;
  const output = {};
  for (let k=0; k<3; k++) {
    output[coordinates[k]] = Float64Array.from({ length:n },(_,i) => positions[4*i+k]);
    output[speeds[k]] = Float64Array.from({ length:n },(_,i) => velocities[4*i+k]);
  }
  return output;
}

function verifyInvariants(positions,initial,final) {
  const delta = new Float64Array(6);
  for (let i=0; i<positions.length; i+=4) {
    check(initial[i+3] === final[i+3],'Changed velocity padding');
    for (let k=0; k<3; k++) {
      const j = i+(k+1)%3, l = i+(k+2)%3;
      delta[k] += final[i+k]-initial[i+k];
      delta[k+3] += positions[j]*(final[l]-initial[l]) - positions[l]*(final[j]-initial[j]);
    }
  }
  // Per unit total mass, in m/s and m²/s.
  const n = positions.length/4;
  check(Math.hypot(...delta.subarray(0,3))/n < 1e-6,'Linear momentum drift');
  check(Math.hypot(...delta.subarray(3))/n < 1e-7,'Angular momentum drift');
}

async function run(ctx,options,mode,{ n,positions,velocities },dt,ticks = 1) {
  const fluid = await createGPUParticleKernel(ctx,n,options);
  const p = ctx.buffer(positions), v = ctx.buffer(velocities);
  const step = ctx.buffer(new Float32Array([dt,17]));
  const idle = ctx.buffer(new Float32Array([0]));
  const encoder = ctx.encoder();
  for (let k=0; k<ticks; k++) fluid[mode](encoder,p,v,step);
  fluid.kick(encoder,p,v,idle);
  fluid.divergence(encoder,p,v,idle);
  ctx.submit(encoder);
  await fluid.check();
  const output = await ctx.read(v);
  const q = await ctx.read(p);
  check(q.every((x,i) => x === positions[i]),'Impulse changed a position');
  verifyInvariants(positions,velocities,output);
  return state(positions,output);
}

function difference(a,b) {
  let error = 0;
  for (const key of speeds) {
    for (let i=0; i<a[key].length; i++) error = Math.max(error,Math.abs(a[key][i]-b[key][i]));
  }
  return error;
}

async function compare(ctx,dimension,method) {
  const block = patch(dimension,dimension === 2 ? 12 : 6,0.91);
  const dt = Math.fround(0.0002);
  const reference = state(block.positions,block.velocities);
  const cpu = particleKernel(block.n,h,{ ...settings,method,dimensions:dimension });
  for (let k=0; k<5; k++) cpu.kick(reference,dt);
  const actual = await run(ctx,{ ...settings,dimension,method },'kick',block,dt,5);
  const error = difference(reference,actual);
  check(error < 2e-5,`${method} in ${dimension}D differs by ${error}`);
  return { dimension,method,count:block.n,error };
}

async function projection(ctx,dimension,mode,iterations) {
  const options = { spacing:h, method:'dfsph', dimension, iterations, artificialViscosity:0 };
  const density = mode === 'kick';
  const dt = Math.fround(0.0005);
  const block = patch(dimension,dimension === 2 ? 12 : 6,density ? 0.98 : 1);
  const ref = particleKernel(block.n,h,{ ...options,dimensions:dimension });
  const free = state(block.positions,block.velocities);
  const before = ref.measure(free);
  function residual(p) {
    const rate = ref.measure(p).compressionRate;
    let worst = 0;
    for (let i=0; i<block.n; i++) {
      const fraction = before.densities[i]/1000;
      const error = density ? fraction - 1 + dt*rate[i] : fraction >= 0.98 ? rate[i] : 0;
      worst = Math.max(worst,error);
    }
    return worst;
  }
  const initial = residual(free);
  const result = await run(ctx,options,mode,block,dt);
  const final = residual(result);
  const solved = ref.solve(free,density ? dt : 0,() => {},1e-8,1024);
  const error = difference(result,free);
  check(initial > 0 && solved.residual <= 1e-8,'Invalid DFSPH reference');
  check(final < 0.12*initial && error < 0.16,'Insufficient DFSPH correction');
  if (iterations === 96) {
    check(final < (density ? 2e-6 : 5e-4) && error < 1e-4,'DFSPH failed to approach CPU solution');
  }
  return { dimension,mode,iterations,initial,final,error,cpuResidual:solved.residual };
}

async function invalid(ctx) {
  for (const [pattern,patchState] of [
    [/capacity/,s => { s.options.capacity = 1; }],
    [/coordinates/,s => { s.positions[0] = Infinity; }],
    [/velocity/,s => { s.velocities[0] = NaN; }],
    [/velocity/,s => { s.dt = -0.001; }],
    [/velocity/,s => { s.dt = NaN; }],
    [/Coincident/,s => { s.positions[4] = s.positions[0]; }],
  ]) {
    const s = { ...patch(2,3,1), options:{ spacing:h,dimension:2 }, dt:0.0001 };
    patchState(s);
    try {
      await run(ctx,s.options,'kick',s,s.dt);
    } catch (e) {
      if (e instanceof RangeError && pattern.test(e.message)) continue;
      throw e;
    }
    throw new Error('Invalid particle kernel input was accepted');
  }
}

export async function validateParticleKernel(device) {
  const ctx = createGPUContext(device);
  const kicks = [], projections = [];
  try {
    for (const d of [2,3]) {
      for (const method of ['sph','pbf']) kicks.push(await compare(ctx,d,method));
      for (const mode of ['kick','divergence']) {
        for (const iterations of [12,96]) projections.push(await projection(ctx,d,mode,iterations));
      }
    }
    await invalid(ctx);
    return { kicks,projections };
  } finally {
    ctx.destroy();
  }
}
