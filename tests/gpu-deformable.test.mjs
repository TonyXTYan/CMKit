import test from 'node:test';
import assert from 'node:assert/strict';
import { createCPUDeformable,createWebGPUDeformable } from '../js/gpu-deformable.js';
import { cloth,pyramids } from './validate-gpu-deformable.mjs';

const zero = [0,0,0];
const basic = { positions:[zero,[1.2,0,0]],acceleration:zero,dt:0.1,edges:[[0,1,1]] };
function near(value,exact,tolerance=1e-12) {
  assert.ok(Math.abs(value-exact)<tolerance,`${value} differs from ${exact}`);
}

test('XPBD accumulates one multiplier per compliant constraint within a tick',() => {
  for (const iterations of [1,8,32]) {
    const sim = createCPUDeformable({ ...basic,pinned:[0],masses:2,iterations,
      distanceCompliance:0.01,edges:[[0,1,1,0.005]] });
    sim.step();
    const s = sim.snapshot();
    // k = 200 N/m and m = 2 kg, implicit extension 0.2/(1+k h²/m).
    near(s.positions[1][0],1.1);
    near(s.velocities[1][0],-1);
    near(s.kineticEnergy,1);
    near(s.elasticEnergy,1);
    near(s.maxError.distance,0.1);
    near(s.time,0.1);
  }
});

test('XPBD resets multipliers every tick and settles at the static extension mg/k',() => {
  for (const dt of [0.01,0.02]) {
    const sim = createCPUDeformable({positions:[zero,[0,-1,0]],pinned:[0],dt,iterations:1,
      acceleration:[0,-10,0],edges:[[0,1]],distanceCompliance:0.001});
    sim.step(4/dt);
    near(sim.snapshot().lengths[0],1.01,1e-9);
  }
});

test('Free edge projection preserves the mass centre and net momentum',() => {
  const sim = createCPUDeformable({ ...basic,masses:[1,3],velocities:[[1,2,3],[1,2,3]] });
  sim.step(3);
  const { positions,velocities,lengths,momentum,elasticEnergy } = sim.snapshot();
  near(lengths[0],1);
  near(positions[0][0],0.45);
  near(positions[1][0],1.45);
  near(velocities[0][0],1);
  near(elasticEnergy,0);
  momentum.forEach((p,k) => near(p,4*(k+1)));
});

test('Triangle area projection leaves tangential motion unconstrained',() => {
  const sim = createCPUDeformable({ positions:[zero,[2,0,0],[1,1.4,0]],pinned:[0,1],
    velocities:[zero,zero,[0.2,0,0]],triangles:[[0,1,2,1]],dt:0.1,acceleration:zero });
  sim.step();
  const s = sim.snapshot();
  near(s.positions[2][0],1.02);
  near(s.positions[2][1],1);
  near(s.velocities[2][1],-4);
  near(s.areas[0],1);
  assert.deepEqual(s.lengths,[]);
});

test('Opposite signed tetrahedra respond symmetrically to initial dilation',() => {
  const sim = createCPUDeformable(pyramids);
  sim.step();
  const { volumes,positions,velocities,maxError,elasticEnergy,colours } = sim.snapshot();
  assert.equal(colours,2);
  for (const [i,sign] of [[0,1],[1,-1]]) {
    near(volumes[i],sign*1.1/6);
    near(positions[i+3][2],sign*1.1);
    near(velocities[i+3][2],-sign);
  }
  near(maxError.volume,0.1/6);
  near(elasticEnergy,2);
});

test('A plane arrests normal motion while a moving pin follows its velocity',() => {
  const sim = createCPUDeformable({ ...basic,edges:[],positions:[[0,0.25,0],[1,1,0]],
    velocities:[[2,-3,-3],[0.2,0,0]],pinned:[1],plane:{normal:[0,4,3],offset:0.1} });
  sim.step();
  const { positions,velocities,maxError } = sim.snapshot();
  near(positions[1][0],1.02);
  near(positions[0][0],0.2);
  near(0.8*positions[0][1]+0.6*positions[0][2],0.1);
  near(0.8*velocities[0][1]+0.6*velocities[0][2],0);
  near(0.6*velocities[0][1]-0.8*velocities[0][2],0.6);
  near(maxError.plane,0);
});

test('Cloth converges with additional colour sweeps and its anchors stay fixed',() => {
  const sheet = cloth();
  const states = [1,12].map(iterations => {
    const sim = createCPUDeformable({...sheet,iterations});
    sim.step(8);
    return sim.snapshot();
  });
  const [coarse,fine] = states;
  assert.ok(fine.maxError.distance<coarse.maxError.distance/10);
  assert.ok(fine.maxError.area<coarse.maxError.area/10);
  assert.ok(fine.maxError.distance<0.001 && fine.maxError.area<0.00003);
  assert.ok(fine.colours>1 && fine.colours<sheet.edges.length);
  for (const id of sheet.pinned) assert.deepEqual(fine.positions[id],sheet.positions[id]);
});

test('Rest geometry and snapshots are independent copies, invalid steps do not advance time',() => {
  const options = { ...basic,positions:[[0,0,0],[1,0,0]],edges:[[0,1]] };
  const sim = createCPUDeformable(options);
  options.positions[0][0] = 2;
  options.edges[0][0] = 1;
  const s = sim.snapshot();
  s.positions[0][0] = NaN;
  s.velocities[1][0] = NaN;
  s.masses[0] = 0;
  s.pinned.push(0);
  assert.throws(() => sim.step(1.2),RangeError);
  assert.throws(() => sim.step(-1),RangeError);
  sim.step(0);
  near(sim.snapshot().time,0);
  sim.step(4);
  const actual = sim.snapshot();
  near(actual.positions[0][0],0);
  near(actual.velocities[1][0],0);
  near(actual.masses[0],1);
  assert.deepEqual(actual.pinned,[]);
  sim.destroy();
  assert.throws(() => sim.snapshot(),/destroyed/);
});

test('Invalid topology, material, pins and precision are rejected at setup',async () => {
  for (const patch of [
    {positions:[]},{positions:[zero,zero]},{velocities:[zero]},{masses:[1,0]},
    {iterations:0},{dt:NaN},{pinned:[1,1]},{pinned:[0,1]},{pinned:[2]},
    {plane:{normal:zero}},{plane:{offset:0.5}},{areaCompliance:-1},
    {edges:[[0,1],[1,0]]},{edges:[[0,1,0]]},{edges:[[0,0]]},{edges:[[1,2]]},
    {edges:[[0,1,1,-1]]},{edges:[[0,1,1,1e-80]]},
    {positions:[zero,[1,0,0],[2,0,0]],triangles:[[0,1,2]]},
  ]) assert.throws(() => createCPUDeformable({ ...basic,...patch }),RangeError);
  assert.throws(() => createCPUDeformable({...pyramids,tetrahedra:[[0,1,2,4,1/6]]}),/orientation/);
  await assert.rejects(createWebGPUDeformable(null,{
    ...basic,positions:[[1000,0,0],[1000.00001,0,0]],edges:[[0,1]],
  }),/precision/);
});

test('Degenerate, inverted and out-of-range motion invalidate the instance',() => {
  for (const [options,reason] of [
    [{ ...pyramids,velocities:[zero,zero,zero,[0,0,-20],zero] },/inverted/],
    [{ ...basic,velocities:[[12,0,0],zero] },/Collapsed/],
    [{ ...basic,pinned:[0],velocities:[[0,-1,0],zero],plane:{} },/plane/],
    [{ ...basic,velocities:[[1e6,0,0],zero],acceleration:[10,0,0] },/range/],
  ]) {
    const sim = createCPUDeformable(options);
    assert.throws(() => sim.step(),reason);
    assert.throws(() => sim.snapshot(),/destroyed/);
  }
});
