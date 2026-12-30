import test from 'node:test';
import assert from 'node:assert/strict';
import * as gpu from '@tonyxtyan/cmkit/gpu';
import * as root from '@tonyxtyan/cmkit';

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
