import { createWebGPUParticleFluid } from '../js/gpu-particle-fluid.js';
import { createParticleFluid } from '../js/particle-fluid.js';

const h = 0.01, dt = 0.00025;
const methods = ['sph','pbf','dfsph'];
const lattice = (n,d) => Array.from({ length:n**d },(_,i) =>
  Array.from({ length:d },(_,k) => (Math.floor(i/n**k)%n+0.5)*h));

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function error(a,b) {
  check(a.length === b.length,'Unexpected particle state size');
  return Math.max(...a.map((v,i) => typeof v === 'number' ? Math.abs(v-b[i]) : error(v,b[i])));
}

async function run(device,options,ticks) {
  const sim = await createWebGPUParticleFluid(device,{ spacing:h, dt, ...options });
  try {
    await sim.step(ticks);
    return await sim.snapshot();
  } finally {
    sim.destroy();
  }
}

async function compare(device,method,d,scenario) {
  const n = d === 2 ? 6 : 4;
  const positions = lattice(n,d);
  const options = { positions, spacing:h, method, gravity:scenario === 'column' ? 9.81 : 0 };
  if (scenario === 'free') {
    options.velocities = positions.map((_,i) => [0.03*Math.sin(i),0.2,0.02*Math.cos(i)].slice(0,d));
    options.kinematicViscosity = 1e-4;
    options.surfaceTension = 0.072;
  } else {
    const size = (scenario === 'column' ? 2*n : n)*h;
    options.bounds = [Array(d).fill(0),Array(d).fill(size)];
  }
  const reference = createParticleFluid(options);
  const initial = reference.snapshot();
  for (let i=0; i<8; i++) reference.step(dt);
  const expected = reference.snapshot();
  const actual = await run(device,{ ...options, iterations:24 },8);
  const dx = error(actual.positions,expected.positions);
  const dv = error(actual.velocities,expected.velocities);
  const drho = error(actual.densities,expected.densities);
  const df = method === 'dfsph';
  check(actual.time === 8*dt && actual.mass === expected.mass &&
    dx < (df ? 1e-5 : 1e-7) && dv < (df ? 0.005 : 1e-5) && drho < (df ? 0.5 : 0.005),
    `${method} ${scenario} ${d}D errors ${dx} m, ${dv} m/s, ${drho} kg/m³`);
  if (scenario === 'free') {
    check(error(initial.momentum,actual.momentum) < 1e-6 &&
      error(initial.angularMomentum,actual.angularMomentum) < 1e-7,'Lost momentum in free flight');
  } else if (scenario === 'lattice') {
    check(actual.kineticEnergy < 1e-10 && drho < 0.002,'Unbalanced box ghost sites');
  } else {
    check(actual.positions.every(row => row.every(x => x >= h/2-1e-8 && x <= 2*n*h-h/2+1e-8)),
      'Particle left the box');
    check(actual.wallImpulse[1] < 0 && actual.maxCompression < (df ? 1e-4 : 0.002),'Unstable water column');
  }
  return { dx, dv, drho };
}

async function movingPlanes(device) {
  const c = Math.sqrt(3)/2, velocity = [0.1,0,0];
  // Both normal constraints are active. A free particle keeps its speed
  // along the common edge and moves with the wedge in the normal plane.
  for (const method of methods) {
    const state = await run(device,{
      method, gravity:0, positions:[[h/2,c*h,0]], velocities:[[-0.9,-1,0.25]],
      planes:[{ normal:[1,0,0], offset:0, velocity },{ normal:[-0.5,c,0], offset:0, velocity }],
    },4);
    check(error(state.velocities[0],[0.1,0,0.25]) < 2e-6 &&
      error(state.positions[0],[h/2+0.1*state.time,c*h,0.25*state.time]) < 1e-8 &&
      error(state.wallImpulse,[-0.001,-0.001,0]) < 1e-8,'Moving wedge response');
  }

  // Cross a command batch and then a public step boundary.
  const piston = await createWebGPUParticleFluid(device,{
    spacing:h, dt:0.001, method:'pbf', gravity:0, positions:[[0.05,0.1]], velocities:[[-0.9,0.2]],
    planes:[{ normal:[1,0], offset:0, velocity:[0.5,0] }],
  });
  try {
    await piston.step(40);
    const a = await piston.snapshot();
    check(error(a.positions[0],[0.025,0.108]) < 5e-7 && error(a.velocities[0],[0.5,0.2]) < 1e-6 &&
      error(a.wallImpulse,[-0.14,0]) < 1e-7,'Moving piston impulse');
    a.positions[0][0] = 77;
    await piston.step(5);
    const b = await piston.snapshot();
    check(error(b.positions[0],[0.0275,0.109]) < 5e-7 && error(b.wallImpulse,[0,0]) < 1e-7,
      'Piston time, snapshot isolation or stale wall impulse');
  } finally {
    piston.destroy();
  }
}

async function translatedWalls(device) {
  // A common 5 km translation must not consume the 4 mm clearance.
  // The first tick is free flight, the second makes contact.
  for (const d of [2,3]) {
    const base = [5000,-4000,3000].slice(0,d);
    const normal = [1,0,0].slice(0,d);
    const options = {
      method:'pbf', gravity:0, spacing:h, dt:0.002,
      positions:[[5000.009,...base.slice(1)]], velocities:[[-1,0.25,0].slice(0,d)],
      ...(d === 2 ? { planes:[{ normal,offset:base[0] }] } :
        { bounds:[[5000,-4001,2999],[5001,-3999,3001]] }),
    };
    const sim = await createWebGPUParticleFluid(device,options);
    try {
      for (const tick of [1,2]) {
        await sim.step();
        const state = await sim.snapshot();
        const p = [5000.009-tick*0.002,-4000+tick*0.0005,3000].slice(0,d);
        const u = [tick === 1 ? -1 : 0,0.25,0].slice(0,d);
        const L = state.mass*(p[0]*u[1]-p[1]*u[0]);
        check(error(state.positions[0],p) < 1e-8 && error(state.centre,p) < 1e-8 &&
          error(state.velocities[0],u) < 1e-6 && Math.abs(state.angularMomentum[2]-L) < 1e-7 &&
          Math.abs(state.wallImpulse[0]+(tick === 1 ? 0 : state.mass)) < 1e-8,
          'Translated wall response or world-frame snapshot');
      }
    } finally {
      sim.destroy();
    }
  }
}

async function rejection(device,options,pattern) {
  const sim = await createWebGPUParticleFluid(device,{ method:'pbf', gravity:0, spacing:h, dt, ...options });
  try {
    let failed = false;
    try { await sim.step(); } catch (e) { failed = e instanceof RangeError && pattern.test(e.message); }
    check(failed,'Expected simulation failure matching '+pattern);
    try { await sim.snapshot(); } catch (e) { if (/destroyed/.test(e.message)) return; }
    throw new Error('Failed simulation remained usable');
  } finally {
    sim.destroy();
  }
}

export async function validateParticleFluid(device) {
  const results = {};
  for (const method of methods) {
    const peak = results[method] = { dx:0, dv:0, drho:0 };
    for (const d of [2,3]) for (const scenario of ['lattice','column','free']) {
      const errors = await compare(device,method,d,scenario);
      for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key],errors[key]);
    }
  }
  const positions = lattice(6,2);
  const compress = iterations => run(device,{ iterations, positions, dt:0.001, gravity:0,
    artificialViscosity:0, velocities:positions.map(([x,y]) => [0.15-5*x,0.15-5*y]) },1);
  const one = await compress(1), many = await compress(64);
  check(many.maxCompression < one.maxCompression/20 && many.maxCompressionRate < 0.001,
    'DFSPH failed to reduce compression');
  await movingPlanes(device);
  await translatedWalls(device);
  for (const method of ['sph','pbf','dfsph']) {
    const step = 1/4096;
    await rejection(device,{ method,dt:step, artificialViscosity:0,
      positions:[[-step,0,0],[step,0,0]], velocities:[[1,0,0],[-1,0,0]] },/Coincident/);
    await rejection(device,{ method,dt:step, artificialViscosity:0, capacity:1,
      positions:[[-2*h-step/2,0,0],[0,0,0],[2*h+step/2,0,0]],
      velocities:[[1,0,0],[0,0,0],[-1,0,0]] },/capacity/);
  }
  await rejection(device,{ positions:[[0,0]], planes:[-1,1].map(s =>
    ({ normal:[s,0], offset:-h/2, velocity:[s,0] })) },/wall projection/);
  await rejection(device,{ positions:[[0,0],[h,0],[0,h]], capacity:1 },/capacity/);
  await rejection(device,{ positions:[[0,0]], velocities:[[0,-0.49]], gravity:9.81,
    artificialViscosity:0, dt:0.005 },/travel/);
  return results;
}
