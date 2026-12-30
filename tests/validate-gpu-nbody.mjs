import { createWebGPUNBody, createCPUNBody } from '../js/gpu-nbody.js';
import { nbodyTotals } from '../js/nbody.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

async function rejects(call,pattern) {
  try { await call(); } catch (error) {
    if (pattern.test(error.message)) return;
    throw error;
  }
  throw new Error('Accepted an invalid gravity case');
}

function maxError(a,b) {
  let error = 0;
  for (let i=0; i<a.length; i++) {
    for (let k=0; k<a[i].length; k++) error = Math.max(error,Math.abs(a[i][k]-b[i][k]));
  }
  return error;
}

async function compare(device,options,batches) {
  const cpu = createCPUNBody(options), gpu = await createWebGPUNBody(device,options);
  let maxPosition = 0, maxVelocity = 0;
  try {
    await rejects(() => gpu.step(-1),/ticks/);
    for (const count of batches) {
      cpu.step(count);
      await gpu.step(count);
      const a = cpu.snapshot(), b = await gpu.snapshot();
      check(a.time === b.time,'N-body time mismatch');
      maxPosition = Math.max(maxPosition,maxError(a.q,b.q));
      maxVelocity = Math.max(maxVelocity,maxError(a.v,b.v));
    }
    check(maxPosition < 2e-5 && maxVelocity < 2e-5,'CPU and GPU gravity diverged');
    return { n:options.m.length, maxPosition, maxVelocity };
  } finally {
    gpu.destroy();
    cpu.destroy();
  }
}

async function orbit(device) {
  // Two unit masses 2 m apart, G=4, each orbiting at speed 1 m/s.
  const options = { m:[1,1], q:[[1,0],[-1,0]], v:[[0,1],[0,-1]], G:4, dt:2*Math.PI/512 };
  const sim = await createWebGPUNBody(device,options);
  try {
    await sim.step(512);
    const { q,v } = await sim.snapshot();
    const totals = nbodyTotals(options.m,q,v);
    const separation = Math.hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]);
    const orbitError = Math.max(maxError(options.q,q),maxError(options.v,v));
    const energyDrift = Math.abs(totals.kinetic-4/separation+1);
    const angularDrift = Math.abs(totals.angular[0][1]-2);
    check(orbitError < 5e-4 && energyDrift < 2e-5 && angularDrift < 2e-5 &&
      Math.hypot(...totals.momentum) < 1e-6,'Circular orbit check failed');
    return { orbitError,energyDrift,angularDrift };
  } finally {
    sim.destroy();
  }
}

async function fault(device,options,pattern) {
  const sim = await createWebGPUNBody(device,options);
  try {
    await rejects(() => sim.step(),pattern);
    await rejects(() => sim.snapshot(),/destroyed/);
  } finally {
    sim.destroy();
  }
}

export async function validateNBody(device) {
  const pair = { m:[1,1], q:[[-1],[1]], v:[[0.875],[-0.875]], dt:1 };
  // A kick below one ulp ensures exact coincidence even if inverseSqrt varies.
  await fault(device,{ ...pair,G:1e-20,v:[[1],[-1]] },/Singular/);
  await fault(device,{ ...pair,q:[[1],[1+1e-8]] },/Singular/); // collapses on upload
  await fault(device,{ ...pair,G:0,dt:1e12,v:[[1e8],[1]] },/range/);
  await rejects(() => createWebGPUNBody(device,{ ...pair,G:1e-50 }),/precision/);
  await rejects(() => createWebGPUNBody(device,{ ...pair,dt:1e30 }),/precision/);
  const softened = await compare(device,{ ...pair,q:[[1],[1]],softening:0.5,dt:-0.01 },[0,1,3]);
  const ballistic = await compare(device,{ ...pair,q:[[1],[1]],G:0,dt:1/64,acceleration:[-0.5] },[2,129]);
  const points = Array.from({ length:257 },(_,i) => i);
  const cloud = await compare(device,{
    m:points.map(i => (1+i%7)/257),
    q:points.map(i => [i%7,Math.floor(i/7)%6,Math.floor(i/42)]),
    v:points.map(i => [0.1*Math.sin(i),0.1*Math.cos(i),0.03]),
    acceleration:[0.2,-0.03,0], dt:0.004, G:3, softening:0.1,
  },[0,1,2,3]);
  return { softened,ballistic,cloud,...await orbit(device) };
}
