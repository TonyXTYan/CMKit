import test from 'node:test';
import assert from 'node:assert/strict';
import * as gpu from '@tonyxtyan/cmkit/gpu';
import * as root from '@tonyxtyan/cmkit';
import { gpuSimulation } from '../js/gpu-simulation.js';

test('GPU backends import without a device and have matching entry points', () => {
  for (const [name, fn] of Object.entries(gpu)) {
    assert.equal(typeof fn, 'function');
    assert.equal(fn, root[name]);
  }
  for (const value of [undefined, null, {}, { queue: {} }]) {
    assert.throws(() => gpu.createGPUContext(value), TypeError);
  }
});

test('GPU primitives reject impossible sizes before allocating or compiling', async () => {
  const ctx = { device: { limits: {
    maxStorageBufferBindingSize: 4096, maxBufferSize: 8192, maxComputeWorkgroupsPerDimension: 32,
  } } };
  for (const f of [gpu.createGPUScan, gpu.createGPUReduction, gpu.createGPUSort]) {
    for (const n of [NaN, 0, 1.5, -1, 1025, Infinity]) await assert.rejects(f(ctx, n), RangeError);
  }
  await assert.rejects(gpu.createGPUReduction(ctx, 32, 'median'), RangeError);
  await assert.rejects(gpu.createGPUSort(ctx, 32, { keyBits: 0 }), RangeError);
});


test('a failed GPU batch cannot be resumed, concurrent operations fail cleanly', async () => {
  let allocated = true;
  const ctx = { destroy() { allocated = false; } };
  const sim = gpuSimulation(ctx, async (count, prior) => {
    assert.equal(prior, 0);
    assert.equal(count, 1);
    throw new Error('Simulation failed');
  }, tick => tick);
  await assert.rejects(sim.step(0.1), RangeError);
  await sim.step(0);
  assert.equal(await sim.snapshot(), 0);
  const failed = sim.step();
  assert.throws(() => sim.destroy(), /Await/);
  await Promise.all([assert.rejects(sim.snapshot(), /previous/), assert.rejects(failed, /Simulation failed/)]);
  await assert.rejects(sim.step(), /destroyed/);
  sim.destroy();
  assert.equal(allocated, false);
});
