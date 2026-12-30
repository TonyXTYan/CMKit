import assert from 'node:assert/strict';
import { createBottleFlip3D } from '../js/bottle3d.js';
import { createCavity, shape } from '../js/bottle3d-shape.js';
import { floorHeight, shell } from '../js/bottle3d-body.js';
import { createWebGPUBottleFlip3D } from '../js/gpu-bottle.js';

const difference = (a,b) => Math.max(...a.map((value,i) => Math.abs(value-b[i])));

function track(initial) {
  const errors = { centre:0, momentum:0, angularMomentum:0, wall:0, ground:0 };
  const { project } = createCavity(initial.spacing);
  const out = new Float64Array(6);
  const start = initial.totals;
  function check(s) {
    const { body:b, particles:p, totals, time } = s;
    assert.equal(totals.mass,start.mass);
    assert.ok(Math.abs(Math.hypot(...b.orientation)-1) < 2e-6);
    const { R } = shell(b.position,b.velocity,b.orientation,b.omega,b.mass);
    errors.ground = Math.max(errors.ground,floorHeight(R)-b.position[1]);
    for (let i = 0; i < p.x.length; i++) {
      const x = p.x[i]-b.position[0], y = p.y[i]-b.position[1], z = p.z[i]-b.position[2];
      const local = [0,1,2].map(k => R[k]*x+R[k+3]*y+R[k+6]*z);
      if (project(...local,out)) {
        errors.wall = Math.max(errors.wall,Math.hypot(...local.map((a,j) => a-out[j])));
      }
    }
    assert.ok(errors.ground < 1e-6 && errors.wall < 1e-6,JSON.stringify(errors));
    if (!s.firstImpact) {
      // The only external force in flight is homogeneous gravity.
      const exact = { centre:[], momentum:[], angularMomentum:start.angularMomentum };
      for (let j = 0; j < 3; j++) {
        const g = j === 1 ? -9.81 : 0;
        exact.centre.push(start.centre[j]+time*(start.momentum[j]/start.mass+0.5*g*time));
        exact.momentum.push(start.momentum[j]+start.mass*g*time);
      }
      for (const k of Object.keys(exact)) errors[k] = Math.max(errors[k],difference(totals[k],exact[k]));
      assert.ok(errors.centre < 3e-5 && errors.momentum < 2e-5 && errors.angularMomentum < 1e-6,
        JSON.stringify(errors));
    }
  }
  return { check, errors };
}

async function flight(device, options, frames) {
  const sim = await createWebGPUBottleFlip3D(device,options);
  const cpu = options.method === 'dfsph' ? null : createBottleFlip3D(options);
  try {
    await sim.step(0);
    const initial = await sim.snapshot();
    const { check, errors } = track(initial);
    const timings = [], full = [];
    let hit = null, state;
    for (let i=1; i<=frames; i++) {
      const start = performance.now();
      await sim.step();
      const ready = performance.now();
      state = await sim.snapshot();
      const end = performance.now();
      if (i > 2) {
        timings.push(ready-start);
        full.push(end-start);
      }
      check(state);
      assert.equal(state.time,i/60);
      cpu?.step();
      if (i === 1 && cpu) {
        const ref = cpu.snapshot();
        assert.ok(difference(state.body.omega,ref.body.omega) < 0.015);
        assert.ok(difference(state.body.position,ref.body.position) < 1e-5);
      }
      if (hit) assert.deepEqual(state.firstImpact,hit);
      if (state.contact && !hit) {
        hit = state.firstImpact;
        assert.ok(hit.time <= state.time+1e-6 && hit.time >= state.time-1/60-1e-6);
        assert.ok(hit.velocity[1] < 0);
      }
      if (i === 20) assert.ok(Math.hypot(...state.body.omega) < 0.8*Math.hypot(...initial.body.omega));
    }
    if (frames >= 60) {
      assert.ok(hit);
      if (cpu) assert.ok(Math.abs(hit.time-cpu.snapshot().firstImpact.time) < 0.01);
      assert.ok(state.totals.kinetic+state.totals.potential < initial.totals.kinetic+initial.totals.potential);
    }
    const quantile = (data,p) => data.sort((a,b) => a-b)[Math.ceil(data.length*p)-1];
    return { method:options.method, count:initial.particles.x.length, frames, errors, impact:hit?.time,
      cpuImpact:cpu?.snapshot().firstImpact?.time,
      ...(timings.length ? { p50Ms:quantile(timings,0.5), p95Ms:quantile(timings,0.95),
        p95WithSnapshotMs:quantile(full,0.95) } : {}) };
  } finally {
    sim.destroy();
  }
}

export async function validateBottle(device) {
  for (const method of ['sph','pbf','dfsph']) await flight(device,{ method,columns:5 },2);
  const height = -shape.profile[0][0];
  const drop = await createWebGPUBottleFlip3D(device,{ fill:0,position:[0,height+0.02,0],
    velocity:[0,-1,0],omega:[0,0,0] });
  try {
    await drop.step(3);
    const { firstImpact, particles } = await drop.snapshot();
    const exact = 0.04/(Math.sqrt(1+0.04*9.81)+1);
    assert.equal(particles.x.length,0);
    assert.ok(firstImpact.time >= exact-1e-6 && firstImpact.time < exact+0.0035);
    assert.ok(Math.hypot(...firstImpact.omega) < 1e-6);
    assert.ok(Math.abs(firstImpact.velocity[1]+1+9.81*firstImpact.time) < 1e-5);
  } finally {
    drop.destroy();
  }
  // Opposite contact points must be visited in the same order in this
  // sequential friction solve. Include a tilt below float32 epsilon.
  for (const angle of [0,1e-8]) {
    const options = { fill:0, position:[0,height+angle*0.024,0],
      orientation:[Math.cos(angle/2),Math.sin(angle/2),0,0],
      velocity:[2,-2,0], omega:[0,40,0], friction:1.5, restitution:0.2, gravity:0 };
    const cpu = createBottleFlip3D(options);
    const gpu = await createWebGPUBottleFlip3D(device,options);
    try {
      cpu.step();
      await gpu.step();
      const expected = cpu.snapshot(), actual = await gpu.snapshot();
      assert.ok(difference(actual.body.velocity,expected.body.velocity) < 0.001);
      assert.ok(difference(actual.body.omega,expected.body.omega) < 0.01);
      assert.ok(actual.totals.kinetic <= 0.5*(0.025*8+actual.body.inertia[1]*40**2));
    } finally {
      gpu.destroy();
    }
  }
  const q = [Math.cos(0.005),Math.sin(0.005),0,0];
  const zero = [0,0,0];
  const support = floorHeight(shell(zero,zero,q,zero,0.025).R);
  const resting = await createWebGPUBottleFlip3D(device,{ position:[0,support,0],
    orientation:q, velocity:zero, omega:zero, gravity:0, fill:0 });
  try {
    await resting.step();
    const state = await resting.snapshot();
    assert.ok(state.contact);
    assert.ok(state.firstImpact);
    assert.doesNotThrow(() => createBottleFlip3D({ orientation:state.body.orientation }));
    assert.doesNotThrow(() => createBottleFlip3D({ orientation:state.firstImpact.orientation }));
  } finally {
    resting.destroy();
  }
  const overflow = await createWebGPUBottleFlip3D(device,{ capacity:1, columns:5 });
  try {
    await assert.rejects(overflow.step(),/capacity/);
    await assert.rejects(overflow.snapshot(),/destroyed/);
  } finally {
    overflow.destroy();
  }
}

export async function validateFlights(device) {
  for (const method of ['pbf','sph','dfsph']) console.log(await flight(device,{ method,columns:7 },72));
}
