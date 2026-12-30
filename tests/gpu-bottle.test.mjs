import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUBottleFlip3D } from '../js/gpu-bottle.js';

test('GPU bottle checks physical state and numerical limits before allocating', async () => {
  for (const options of [{ columns:4 },{ omega:[0,0,Infinity] },{ fill:1.1 },{ method:'unknown' },
    { fill:1e-23 },{ capacity:0 },{ capacity:1025 },{ iterations:0.5 },{ wasm:{} }]) {
    await assert.rejects(createWebGPUBottleFlip3D(null,options),RangeError);
  }
  await assert.rejects(createWebGPUBottleFlip3D(null,{ method:'dfsph' }),TypeError);
});
