import { createCPUChain, createWebGPUChain } from '../js/gpu-chain.js';
import { chainMode } from '../js/chain.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function difference(a,b) {
  let error = 0;
  for (let i=0; i<a.x.length; i++) {
    error = Math.max(error,Math.abs(a.x[i]-b.x[i]),Math.abs(a.v[i]-b.v[i]));
  }
  return error;
}

async function mode(device,n,j,ticks) {
  const mass = 2, spring = 3;
  const { shape,omega } = chainMode(n,j,mass,spring);
  const dt = 1/128;
  const gpu = await createWebGPUChain(device,{ x:shape,mass,spring,dt });
  try {
    const initial = await gpu.snapshot();
    await gpu.step(ticks);
    const s = await gpu.snapshot();
    const phase = omega*dt*ticks;
    const exact = { x:shape.map(a => a*Math.cos(phase)),v:shape.map(a => -omega*a*Math.sin(phase)) };
    const error = difference(exact,s);
    const drift = Math.abs(s.modifiedEnergy/initial.modifiedEnergy-1);
    const theta = 2*Math.asin(omega*dt/2);
    const discrete = { x:shape.map(a => a*Math.cos(theta*ticks)),
      v:shape.map(a => -Math.sin(theta)/dt*a*Math.sin(theta*ticks)) };
    const numerical = difference(discrete,s);
    check(error < 5e-5 && numerical < 1e-5 && drift < 2e-5,'Mode or modified energy error');
    return { n,j,ticks,error,numerical,drift };
  } finally { gpu.destroy(); }
}

async function heterogeneous(device,n,ticks) {
  const a = Array.from({ length:n },(_,i) => i);
  const options = { x:a.map(i => Math.sin(0.123*i)),v:a.map(i => Math.cos(0.41*i)),
    mass:a.map(i => 1+(i%5)/7),spring:[...a.map(i => 1+(i%7)/5),3],dt:-0.025 };
  const cpu = createCPUChain(options), gpu = await createWebGPUChain(device,options);
  try {
    const initial = cpu.snapshot();
    let error = 0, drift = 0;
    for (const count of [0,1,2,15,16,17,ticks]) {
      cpu.step(count);
      await gpu.step(count);
      const s = await gpu.snapshot(), expected = cpu.snapshot();
      check(s.time === expected.time,'Chain clock mismatch');
      error = Math.max(error,difference(s,expected));
      drift = Math.max(drift,Math.abs(s.modifiedEnergy/initial.modifiedEnergy-1));
    }
    check(error < 2e-5 && drift < 2e-5,'Heterogeneous chain tile error');
    return { n,ticks:cpu.snapshot().time/options.dt,error,drift };
  } finally {
    gpu.destroy();
    cpu.destroy();
  }
}

async function pulse(device) {
  // An exactly representable initial condition stresses tile boundaries
  // at both the maximum block length and a shorter trailing dispatch.
  const x = new Float32Array(1031);
  for (const i of [0,221,445,1029]) x[i] = 1;
  const gpu = await createWebGPUChain(device,{ x,dt:0.25 });
  const cpu = createCPUChain({ x,dt:0.25 });
  try {
    x.fill(0);
    (await gpu.snapshot()).x.fill(0);
    for (const ticks of [16,3,64]) {
      await gpu.step(ticks);
      cpu.step(ticks);
      const actual = await gpu.snapshot(), expected = cpu.snapshot();
      check(difference(actual,expected) < 2e-6,'Tile halo or end boundary error');
      check(actual.x[700] === 0 && actual.v[700] === 0,'Spurious propagation');
    }
  } finally {
    gpu.destroy();
    cpu.destroy();
  }
}

async function guard(device) {
  const sim = await createWebGPUChain(device,{ x:[1e12],v:[1e12],spring:0.01,dt:0.5 });
  try {
    let failed = false, closed = false;
    try { await sim.step(); } catch (e) { failed = e instanceof RangeError; }
    try { await sim.snapshot(); } catch (e) { closed = /destroyed/.test(e.message); }
    check(failed && closed,'Failed to stop at the chain state bound');
  } finally {
    sim.destroy();
  }
}

export async function validateChain(device) {
  await guard(device);
  await pulse(device);
  const modes = [], mixed = [];
  for (const [n,j,ticks] of [[1,1,257],[3,2,128],[128,17,512],[256,256,513],[1025,127,250]]) {
    modes.push(await mode(device,n,j,ticks));
  }
  for (const n of [63,257,477,65537]) mixed.push(await heterogeneous(device,n,129));
  return { modes,mixed };
}
