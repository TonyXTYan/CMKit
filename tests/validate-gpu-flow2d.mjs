import { createWebGPUFlow2D } from '../js/gpu-flow2d.js';
import { createFlow2D, taylorGreen2D } from '../js/fluids.js';
import { compareSimulationStates } from '../js/gpu-parity.js';

// Each chamber contains two horizontal cells. Opposite relaxation colours
// reach the same gradient with different pressure constants.
export const chambers = {
  nx:5,ny:3,width:5,height:3,dt:0.01,acceleration:[1,0],
  solid:(x,y) => y<1 || y>2 || Math.abs(x-2.5)<0.4,
};

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function difference(a,b) {
  check(a.length === b.length,'Unexpected grid size');
  let error = 0;
  for (let i=0; i<a.length; i++) error = Math.max(error,Math.abs(a[i]-b[i]));
  return error;
}

async function compare(device,options,ticks,checkParity=false) {
  const cpu = createFlow2D(options);
  const gpu = await createWebGPUFlow2D(device,options);
  try {
    const initial = await gpu.snapshot();
    check(initial.maxDivergence < 5e-5 && initial.pressure.every(p => p === 0),'Initial projection');
    initial.dye.fill(91);
    initial.u.fill(17);
    for (let i=0; i<ticks; i++) cpu.step(options.dt);
    await gpu.step(ticks);
    const a = cpu.snapshot(), b = await gpu.snapshot();
    if (checkParity) {
      const result = compareSimulationStates('flow2d',a,b);
      check(result.ok,'Sealed chamber mismatch in '+result.field);
    }
    check(b.time === ticks*options.dt && b.substeps === ticks,'Unexpected time or tick count');
    check(difference(a.fluid,b.fluid) === 0 && b.maxDivergence < 5e-5,'Mask or divergence error');
    const speed = Math.max(difference(a.u,b.u),difference(a.v,b.v));
    const dye = difference(a.dye,b.dye);
    check(speed < 5e-6 && dye < 5e-6 && Math.abs(initial.dyeMass-b.dyeMass) < 2e-6,
      `Flow mismatch at ${a.nx} by ${a.ny}, velocity ${speed} and dye ${dye}`);
    return b;
  } finally {
    gpu.destroy();
  }
}

async function boundaryCases(device) {
  const tank = await compare(device,{
    nx:8, ny:12, height:3, density:1000, acceleration:[0,-9.81], dt:0.001,
  },4);
  let pressureError = 0;
  for (let i=0; i<tank.pressure.length; i++) {
    const y = (Math.floor(i/tank.nx)+0.5)*tank.dy;
    pressureError = Math.max(pressureError,Math.abs(tank.pressure[i]-9810*(1.5-y)));
  }
  check(pressureError < 0.05 && tank.kineticEnergy < 1e-10,'Hydrostatic balance');

  const pair = await compare(device,chambers,1,true);
  const chamberError = difference(pair.pressure.slice(5,10),[-0.5,0.5,0,-0.5,0.5]);
  check(chamberError<1e-5,'Inconsistent pressure reference between sealed chambers');

  const line = y => -0.1+0.5*y/0.3;
  const shear = await compare(device,{
    nx:6, ny:11, height:0.3, walls:{ bottom:-0.1, top:0.4 }, kinematicViscosity:0.025,
    periodic:[true,false], velocity:(_,y) => [line(y),0], dt:0.001,
  },4);
  check(shear.u.every((v,i) => Math.abs(v-line((Math.floor(i/7)+0.5)*shear.dy)) < 1e-6),
    'Couette shear changed');

  const split = await compare(device,{
    nx:15, ny:9, width:3, solid:x => Math.abs(x-1.5) < 0.07,
    velocity:(x,y) => [Math.cos(x+y),Math.sin(x*y)],
    dye:(x,y) => x < 1.5 && y < 0.5 ? 1 : 0, diffusivity:0.01, kinematicViscosity:0.02,
    advection:'upwind', dt:0.002, iterations:256,
  },4);
  check(split.solver === 'relaxation' && split.dye.every((c,k) => k%15 < 7 || c === 0),
    'Dye crossed a solid partition');
  for (let j=0; j<9; j++) {
    for (const i of [0,7,8,15]) check(split.u[i+16*j] === 0,'Flow through a wall');
  }

  const cavity = await compare(device,{
    nx:16, ny:16, walls:{ top:1 }, kinematicViscosity:0.01,
    dye:(x,y) => x < 0.5 && y < 0.5 ? 1 : 0, dt:0.002,
  },4);
  check(cavity.kineticEnergy > 0,'Lid failed to entrain fluid');
  return { pressureError, chamberError, splitDivergence:split.maxDivergence };
}

async function periodicTransport(device) {
  const s = await compare(device,{
    nx:12, ny:8, periodic:[true,true], velocity:() => [1,0.5],
    dye:(x,y) => x > 0.6 && y > 0.7 ? 1 : 0, dt:0.02,
  },10);
  check(s.dye[0] > 0.3 && s.dye.every(x => x >= -1e-6 && x <= 1+1e-6),'Dye seam or limiter error');
  for (let j=0; j<s.ny; j++) check(s.u[13*j] === s.u[13*j+12],'Open x seam');
  for (let i=0; i<s.nx; i++) check(s.v[i] === s.v[i+96],'Open y seam');

  // With zero transverse speed and no x variation, only the imposed
  // acceleration changes the shear. Its integral is quadratic in time.
  const driven = await compare(device,{
    nx:7, ny:5, periodic:[true,true], dt:0.04,
    acceleration:(x,y,t) => [4*t+0.25*Math.sin(2*Math.PI*y),0],
  },4);
  driven.u.forEach((value,i) => {
    const y = (Math.floor(i/8)+0.5)*driven.dy, t = driven.time;
    check(Math.abs(value-(2*t*t+0.25*t*Math.sin(2*Math.PI*y))) < 1e-6,'Stage forcing time');
  });
}

async function decay(device) {
  const exact = (x,y,t) => taylorGreen2D(x,y,t,{ speed:1, waveNumber:2*Math.PI, kinematicViscosity:0.02 });
  const results = [];
  let previous = Infinity;
  for (const n of [8,16,32]) {
    const s = await compare(device,{
      nx:n, ny:n, dt:0.001, kinematicViscosity:0.02, periodic:[true,true], solver:'multigrid',
      velocity:(x,y) => { const { u,v } = exact(x,y,0); return [u,v]; },
    },20);
    let error = 0;
    for (let j=0; j<n; j++) for (let i=0; i<n; i++) {
      error = Math.max(error,
        Math.abs(s.u[i+(n+1)*j]-exact(i/n,(j+0.5)/n,s.time).u),
        Math.abs(s.v[i+n*j]-exact((i+0.5)/n,j/n,s.time).v));
    }
    const energyError = Math.abs(s.kineticEnergy-0.25*Math.exp(-4*0.02*(2*Math.PI)**2*s.time));
    check(error < previous/3.5 && error < 0.11/(n*n) && energyError < 0.06/(n*n),
      'Taylor–Green convergence or energy decay failed');
    previous = error;
    results.push({ n, error, energyError, divergence:s.maxDivergence });
  }
  return results;
}

async function guardChecks(device) {
  const options = { nx:8, ny:8, dt:0.02, periodic:[true,true] };
  let rejected = false;
  try {
    const bad = await createWebGPUFlow2D(device,{ ...options, solver:'relaxation', iterations:1,
      tolerance:0.01, velocity:(x,y) => [x,y] });
    bad.destroy();
  } catch (e) {
    if (!/Unresolved grid divergence/.test(e.message)) throw e;
    rejected = true;
  }
  check(rejected,'Unresolved initial pressure accepted');
  const sim = await createWebGPUFlow2D(device,{ ...options, acceleration:[200,0] });
  try {
    try { await sim.step(); } catch (e) { if (/reduce dt/.test(e.message)) return; throw e; }
    throw new Error('Excessive stage speed accepted');
  } finally {
    sim.destroy();
  }
}

export async function validateFlow2D(device) {
  const walls = await boundaryCases(device);
  await periodicTransport(device);
  await guardChecks(device);
  return { ...walls, decay:await decay(device) };
}
