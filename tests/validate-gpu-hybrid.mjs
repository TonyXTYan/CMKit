import { createHybridFluid2D } from '../js/hybrid-fluid.js';
import { createWebGPUHybridFluid2D } from '../js/gpu-hybrid.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

const markers = (w,h,x=0,y=0) => Array.from({ length:w*h }, (_,i) =>
  [(x+i%w+0.5)/20,(y+Math.floor(i/w)+0.5)/20]);
const common = { nx:10,ny:10,dt:0.01 };

function error(a,b) {
  check(a.length === b.length,'Different array lengths');
  return a.reduce((m,x,i) => Math.max(m,typeof x === 'number' ? Math.abs(x-b[i]) : error(x,b[i])),0);
}

async function run(device,options,ticks) {
  const sim = await createWebGPUHybridFluid2D(device,options);
  try {
    const initial = await sim.snapshot();
    check(initial.grid === null && initial.time === 0,'Unexpected initial grid');
    initial.positions[0][0] = NaN;
    await sim.step(ticks);
    const final = await sim.snapshot();
    check(final.time === options.dt*ticks && final.mass === initial.mass,'Hybrid time or mass mismatch');
    check(final.grid.iterations === ticks*(options.iterations ?? 100),'Incorrect sweep count');
    check(final.grid.maxDivergence < 2e-5,'Excessive hybrid divergence');
    return { initial,final };
  } finally {
    sim.destroy();
  }
}

async function hydrostatic(device,method) {
  const { final } = await run(device,{ ...common,method,positions:markers(20,10) },2);
  check(Math.abs(final.mass-500)<1e-10,'Incorrect water mass');
  check(final.kineticEnergy < 1e-9,'Hydrostatic tank gained energy');
  // Gauge pressure vanishes at the first empty row, centred at y=0.55 m.
  const exact = Array.from({ length:100 },(_,i) => 981*Math.max(0,5-Math.floor(i/10)));
  const pressure = error(final.grid.pressure,exact);
  check(pressure < 0.01,'Incorrect hydrostatic pressure');
  return pressure;
}

async function dam(device,method) {
  const options = { ...common,method,positions:markers(8,12) };
  const { final } = await run(device,{...options,tolerance:2e-5},25);
  const cpu = createHybridFluid2D(options);
  for (let i=0; i<25; i++) cpu.step(options.dt);
  const ref = cpu.snapshot();
  const { u,v,pressure,fluid,maxDivergence } = final.grid;
  check(error(fluid,ref.grid.fluid) === 0,'Dam occupancy mismatch');
  check(error(u,ref.grid.u)<2e-5 && error(v,ref.grid.v)<2e-5,'Dam velocity mismatch');
  check(final.positions.some(([x]) => x>0.5),'Water column did not spread');
  check(final.positions.every(q => q.every(a => a>=0.025-1e-7 && a<=0.975+1e-7)),'Marker escaped');
  for (let i=0; i<10; i++) {
    check(u[11*i] === 0 && u[11*i+10] === 0 && v[i] === 0 && v[100+i] === 0,'Wall leakage');
  }
  const dp = error(final.positions,ref.positions), dv = error(final.velocities,ref.velocities);
  const pressureError = error(pressure,ref.grid.pressure);
  check(dp < 2e-6 && dv < 2e-5 && pressureError < 0.1,'Dam release disagrees with CPU');
  if (method === 'apic') check(error(final.affine,ref.affine) < 2e-4,'Incorrect APIC derivatives');
  return { method,dp,dv,pressureError,maxDivergence };
}

async function translation(device,method) {
  const positions = markers(4,4,16,16);
  const options = { ...common,method,positions,dt:0.05,periodic:[true,true],
    velocities:positions.map(() => [0.5,0.25]),acceleration:[0,0] };
  const { final } = await run(device,options,5);
  const { u,v } = final.grid;
  for (let i=0; i<10; i++) check(u[11*i] === u[11*i+10] && v[i] === v[i+100],'Broken periodic seam');
  check(error(final.momentum,[final.mass/2,final.mass/4]) < 1e-4,'Momentum drift');
  final.positions.forEach((point,i) => point.forEach((x,k) => {
    const d = x - positions[i][k] - (k === 0 ? 0.125 : 0.0625);
    check(x>=0 && x<1 && Math.abs(d-Math.round(d))<1e-6,'Periodic transport mismatch');
  }));
}

async function affineTransfer(device) {
  const positions = markers(8,7,5,6);
  const affine = positions.map(() => [0.7,-0.2,0.4,-0.7]);
  const velocities = positions.map(([x,y]) => [0.4+0.7*x-0.2*y,-0.5+0.4*x-0.7*y]);
  const { initial,final } = await run(device,{ ...common,positions,affine,velocities,
    ny:12,dt:0.001,acceleration:[0,0] },1);
  const derivative = error(final.affine,affine);
  check(derivative < 2e-5 && error(final.velocities,velocities)<1e-6,'Affine reproduction failed');
  check(Math.abs(final.angularMomentum-initial.angularMomentum)<2e-5,'Angular momentum drift');
  check(Math.abs(final.kineticEnergy-initial.kineticEnergy)<2e-5,'Affine field gained or lost energy');
  return derivative;
}

async function blend(device) {
  const positions = markers(10,8,5,5);
  const velocities = positions.map(([x,y]) => [0.5-y,x-0.5]);
  const options = { ...common,positions,velocities,method:'flip',flipRatio:0.75,acceleration:[0,0] };
  const { final } = await run(device,options,1);
  const cpu = createHybridFluid2D(options);
  cpu.step(options.dt);
  check(error(final.velocities,cpu.snapshot().velocities)<1e-6,'FLIP blend mismatch');
}

async function guard(device,options,reason) {
  const sim = await createWebGPUHybridFluid2D(device,options);
  try {
    let caught = false;
    try { await sim.step(); } catch (error) { caught = reason.test(error.message); }
    check(caught,'Unstable hybrid step accepted');
    caught = false;
    try { await sim.snapshot(); } catch (error) { caught = /destroyed/.test(error.message); }
    check(caught,'Failed step left marker state usable');
  } finally {
    sim.destroy();
  }
}

export async function validateHybrid(device) {
  const results = [];
  for (const method of ['pic','flip','apic']) {
    const hydrostaticPa = await hydrostatic(device,method);
    await translation(device,method);
    results.push({ ...await dam(device,method),hydrostaticPa });
  }
  await blend(device);
  await guard(device,{ ...common,positions:[[0.25,0.75]],velocities:[[10,0]],
    periodic:[true,true],acceleration:[0,0] },/travel/);
  await guard(device,{ ...common,positions:markers(8,12),iterations:1,tolerance:1e-5 },/divergence/);
  return { results,affineError:await affineTransfer(device) };
}
