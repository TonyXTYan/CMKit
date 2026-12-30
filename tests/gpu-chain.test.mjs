import assert from 'node:assert/strict';
import test from 'node:test';
import { createCPUChain, createWebGPUChain } from '../js/gpu-chain.js';
import { chainMotion, chainProjection } from '../js/chain.js';

function difference(a,b) {
  return Math.max(...a.x.map((x,i) => Math.abs(x-b.x[i])),...a.v.map((v,i) => Math.abs(v-b.v[i])));
}

test('Chain Verlet converges at second order against independent mode superposition', () => {
  const x = [0.2,-0.4,0.1,0.9,-0.3], v = [0.3,0.4,-0.7,-0.6,0.9];
  const exact = chainMotion(x,v,1,2,3);
  const energy = chainProjection(x,v,2,3).reduce((sum,r) => sum+r.energy,0);
  let last;
  for (const ticks of [32,64,128]) {
    const sim = createCPUChain({ x,v,mass:2,spring:3,dt:1/ticks });
    const initial = sim.snapshot();
    assert.ok(Math.abs(initial.energy-energy)<1e-13);
    sim.step(ticks);
    const s = sim.snapshot(), error = difference(s,exact);
    assert.equal(s.time,1);
    assert.ok(Math.abs(s.modifiedEnergy-initial.modifiedEnergy)<1e-12);
    if (last) assert.ok(Math.abs(last/error-4)<0.01);
    assert.ok(error < 3/ticks**2);
    last = error;
    sim.destroy();
  }
});

test('Unequal masses and wall springs have an exact antisymmetric eigenvector', () => {
  // At x=[1,-1] the forces are [-4,8] N, hence acceleration is -2x.
  const options = { mass:[2,4],spring:[2,1,6],dt:1/256 };
  const sim = createCPUChain({ ...options,x:[1,-1] });
  sim.step();
  sim.step(255);
  const s = sim.snapshot();
  const q = Math.cos(Math.SQRT2), v = -Math.SQRT2*Math.sin(Math.SQRT2);
  assert.ok(difference(s,{ x:[q,-q],v:[v,-v] })<5e-6);
  const back = createCPUChain({ ...options,dt:-options.dt,x:s.x,v:s.v });
  back.step(256);
  assert.ok(difference(back.snapshot(),{ x:[1,-1],v:[0,0] })<1e-12);
});

test('One mass feels both end springs, inputs and snapshots are detached', () => {
  const x = new Float32Array([1]), spring = [1,3];
  const sim = createCPUChain({ x,spring,mass:2,dt:0.5 });
  x[0] = spring[0] = 0;
  sim.step(0);
  sim.snapshot().x[0] = -12;
  assert.equal(sim.snapshot().energy,2);
  sim.step();
  const s = sim.snapshot();
  assert.deepEqual(s.x,[0.75]);
  assert.deepEqual(s.v,[-0.875]);
  assert.equal(s.kinetic,0.875**2);
  assert.equal(s.potential,2*0.75**2);
  for (const n of [-1,NaN,1.5,2**53]) assert.throws(() => sim.step(n),RangeError);
  sim.destroy();
  assert.throws(() => sim.snapshot(),/destroyed/);
});

test('Large chain motion stays inside the discrete stencil cone', () => {
  const x = new Float64Array(65537);
  x[32768] = 1;
  const sim = createCPUChain({ x,dt:0.25 });
  sim.step(16);
  const s = sim.snapshot();
  assert.ok(s.x.every((value,i) => Math.abs(i-32768)<=16 || value===0));
  assert.ok(s.v.every((value,i) => Math.abs(i-32768)<=17 || value===0));
  assert.ok(s.v[32768+17]!==0);
});

test('Both chain adapters reject unstable and malformed inputs before device access', async () => {
  for (const patch of [
    { x:[] }, { v:[0,0] }, { x:[1,NaN] }, { x:[1e13] }, { mass:0 }, { mass:[1,2] },
    { spring:[1] }, { spring:[3,0] }, { spring:Infinity }, { dt:0 }, { dt:-Math.SQRT2 },
    { x:[0,0],mass:[1,0.5],spring:[1,10,1],dt:1 },
  ]) {
    const options = { x:[1],dt:0.125,...patch };
    assert.throws(() => createCPUChain(options),RangeError);
    await assert.rejects(createWebGPUChain(null,options),RangeError);
  }
  await assert.rejects(createWebGPUChain(null,{ x:[1],dt:0.125 }),TypeError);
  await assert.rejects(createWebGPUChain(null,{ x:[1],dt:1e-8,mass:1e18,spring:1e-18 }),/float32/);
});
