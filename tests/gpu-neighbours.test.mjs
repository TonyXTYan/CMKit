import test from 'node:test';
import assert from 'node:assert/strict';
import { createGPUNeighbours } from '../js/gpu-neighbours.js';

test('neighbour queries reject invalid geometry or storage before compiling', async () => {
  const limits = {
    maxBufferSize: 8192, maxStorageBufferBindingSize: 4096,
    maxComputeWorkgroupsPerDimension: 2, maxStorageBuffersPerShaderStage: 8,
  };
  const ctx = { device: { limits } };
  for (const count of [0, -1, NaN, 1.5, Infinity, 257]) {
    await assert.rejects(createGPUNeighbours(ctx,count,{ cutoff:1, capacity:1 }),RangeError);
  }
  for (const cutoff of [undefined, -1, 0, NaN, Infinity, 2 ** -61, 2 ** 41]) {
    await assert.rejects(createGPUNeighbours(ctx,4,{ cutoff }),RangeError);
  }
  for (const capacity of [0, 0.5, Infinity, 256]) {
    await assert.rejects(createGPUNeighbours(ctx,4,{ cutoff:1, capacity }),RangeError);
  }
  for (const dimension of [0, 1, 4, '2']) {
    await assert.rejects(createGPUNeighbours(ctx,4,{ cutoff:1, dimension }),RangeError);
  }
  limits.maxStorageBuffersPerShaderStage = 5;
  await assert.rejects(createGPUNeighbours(ctx,129,{ cutoff:1, capacity:1 }),/storage bindings/);
  limits.maxStorageBuffersPerShaderStage = 3;
  await assert.rejects(createGPUNeighbours(ctx,1,{ cutoff:1 }),/storage bindings/);
});
