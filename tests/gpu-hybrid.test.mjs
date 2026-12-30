import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebGPUHybridFluid2D } from '../js/gpu-hybrid.js';

test('hybrid WebGPU rejects malformed transfers before requesting resources', async () => {
  const valid = { nx:8, ny:8, positions:[[0.5,0.5]], dt:0.01 };
  for (const invalid of [
    { dt:undefined }, { dt:-1 }, { dt:Infinity }, { dt:1e-12 }, { method:'sph' },
    { positions:[] }, { positions:[[0.01,0.1]] }, { positions:[[NaN,0.2]] },
    { positions:[[1,0]],periodic:[true,true] }, { positions:[[0.5]] },
    { velocities:[[0,Infinity]] }, { velocities:[] }, { velocities:[[1e13,0]] },
    { method:'flip',flipRatio:-0.25 }, { method:'pic',flipRatio:1 },
    { method:'pic',affine:[[1,0,0,0]] }, { affine:[[0,1,0]] },
    { solver:'multigrid' }, { iterations:0 }, { iterations:5000 },
    { acceleration:[0,NaN] }, { density:0 }, { spacing:1 }, { spacing:1e-10 },
    { maxStep:0.1 }, { tolerance:0 }, { maxIterations:10 },
  ]) {
    await assert.rejects(createWebGPUHybridFluid2D(null,{ ...valid,...invalid }),RangeError);
  }
  await assert.rejects(createWebGPUHybridFluid2D(null,valid),TypeError);
});
