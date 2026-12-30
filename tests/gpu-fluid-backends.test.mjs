import test from 'node:test';
import assert from 'node:assert/strict';
import { fluidFactories } from '../js/gpu-fluid-backends.js';
import { createParticleFluid,createFlow2D,createHybridFluid2D,createLatticeBoltzmann2D,
  createLatticeBoltzmann3D,createShallowWater,createEulerFlow } from '../js/fluids.js';
import { fluids } from './validate-gpu-fluid-backends.mjs';

const direct = {
  particle:createParticleFluid,flow2d:createFlow2D,hybrid2d:createHybridFluid2D,
  lattice2d:createLatticeBoltzmann2D,lattice3d:createLatticeBoltzmann3D,
  shallow:createShallowWater,euler:createEulerFlow,
};

function near(a,b) {
  assert.ok(Math.abs(a-b)<1e-12,`${a} differs from ${b}`);
}

for (const [kind,native] of Object.entries(direct)) {
  test(kind+' converts ticks to the native CPU units and keeps independent state',() => {
    const options = kind==='particle' ? {
      positions:[[0,0],[0.05,0]],spacing:0.05,dt:0.001,method:'pbf',
      velocities:[[0.2,0.3],[-0.1,0.4]],kinematicViscosity:0.001,
    } : fluids[kind];
    const make = fluidFactories(kind,Object.freeze({ ...options }));
    const sim = make.cpu(), second = make.cpu();
    const expected = native(options);
    for (const count of [0,1,3,0,2]) {
      if (options.dt === undefined) expected.step(count);
      else for (let i=0; i<count; i++) expected.step(options.dt);
      if (count===1) sim.step();
      else sim.step(count);
      assert.deepEqual(sim.snapshot(),expected.snapshot());
    }
    assert.equal(second.snapshot().time,0);
    assert.throws(() => sim.step(-1),RangeError);
    assert.throws(() => sim.step(0.5),RangeError);
    assert.throws(() => sim.step(NaN),RangeError);
    assert.deepEqual(sim.snapshot(),expected.snapshot());
    sim.destroy();
    assert.throws(() => sim.step(),/destroyed/);
    assert.throws(() => sim.snapshot(),/destroyed/);
    second.destroy();
  });
}

test('Particle planes use normal motion and retain the offset of a near-unit input',() => {
  const options = fluids.particle;
  const sim = fluidFactories('particle',options).cpu();
  // v_wall dot n = 0.2 m/s, v_initial dot n = -0.1 m/s.
  sim.step(3);
  const state = sim.snapshot();
  for (const [k,n] of [0.6,0.8].entries()) {
    near(state.positions[0][k],(0.1+0.05+0.2*3*options.dt)*n);
    near(state.velocities[0][k],0.2*n);
    near(state.wallImpulse[k],-0.3*state.mass*n);
  }
  assert.deepEqual(options.planes[0].normal,[0.6000003,0.8000004]);
  assert.equal(options.boundaries,undefined);
});

test('Particle impulse includes gravity over the last whole batch and survives zero ticks',() => {
  const dt = 0.002;
  const sim = fluidFactories('particle',{
    positions:[new Float32Array([0,0.125])],planes:[{normal:[0,1],offset:0,velocity:[7,0.2]}],
    dt,spacing:0.25,method:'sph',gravity:9.81,
  }).cpu();
  const first = sim.snapshot();
  first.momentum.fill(NaN);
  sim.step(3);
  const s = sim.snapshot();
  near(s.wallImpulse[1],-s.mass*(0.2+3*dt*9.81));
  sim.step(0);
  assert.deepEqual(sim.snapshot(),s);
  s.momentum.fill(NaN);
  sim.step(2);
  near(sim.snapshot().wallImpulse[1],-s.mass*2*dt*9.81);
  sim.step();
  sim.step(4);
  near(sim.snapshot().wallImpulse[1],-s.mass*4*dt*9.81);
});

test('CPU-only adaptive settings and particle callbacks are preserved or explicitly refused',async () => {
  const options = { positions:[[0,0.05]],spacing:0.1,method:'sph',gravity:0,dt:0.002,
    velocities:[[0,-1]],boundaries:[([,y]) => ({distance:y,normal:[0,1]})] };
  const make = fluidFactories('particle',options);
  const sim = make.cpu();
  sim.step(2);
  near(sim.snapshot().velocities[0][1],0);
  await assert.rejects(make.webgpu(null),/boundaries/);
  for (const kind of ['shallow','hybrid2d','euler','particle']) {
    const factory = fluidFactories(kind,{ ...fluids[kind],maxStep:0.0005 });
    const cpu = factory.cpu();
    cpu.step();
    near(cpu.snapshot().time,fluids[kind].dt);
    await assert.rejects(factory.webgpu(null),/maxStep/);
  }
  await assert.rejects(fluidFactories('flow2d',{...fluids.flow2d,maxIterations:100}).webgpu(null),/maxIterations/);
});

test('A failed native step invalidates the whole CPU batch',() => {
  const sim = fluidFactories('particle',{
    positions:[[0,0.5]],spacing:0.1,dt:0.001,method:'sph',
    boundaries:[([,y],t) => {
      if (t>0.001) throw new Error('Invalid wall speed');
      return {distance:y,normal:[0,1]};
    }],
  }).cpu();
  assert.throws(() => sim.step(2),/Invalid wall speed/);
  assert.throws(() => sim.snapshot(),/destroyed/);
});

test('Invalid time units, unknown physics and malformed planes fail before stepping',() => {
  assert.throws(() => fluidFactories('constructor',{}),/Unknown/);
  for (const [kind,input] of Object.entries(fluids)) {
    for (const dt of input.dt===undefined ? [1] : [undefined,0,NaN,Infinity]) {
      assert.throws(() => fluidFactories(kind,{...input,dt}),/dt/);
    }
    assert.throws(() => fluidFactories(kind,{...input,obstacle:() => true}),/obstacle/);
  }
  assert.throws(() => fluidFactories('hybrid2d',{...fluids.hybrid2d,solid:() => true}),/solid/);
  assert.throws(() => fluidFactories('flow2d',{...fluids.flow2d,walls:{north:1}}),/north/);
  assert.throws(() => fluidFactories('particle',{...fluids.particle,planes:[{normal:[1,0],speed:1}]}),/speed/);
  assert.throws(() => fluidFactories('particle',{...fluids.particle,maxWallSpeed:0.1}).cpu(),/maxWallSpeed/);
  for (const plane of [{normal:[0,2],offset:0},{normal:[1,0]},{normal:[0,1],offset:0,velocity:[0]}]) {
    assert.throws(() => fluidFactories('particle',{...fluids.particle,planes:[plane]}).cpu(),RangeError);
  }
});
