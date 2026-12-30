import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUProjection2D, pressureField, createGPUProjection2D } from '../js/gpu-projection.js';
import { grid2D } from '../js/fluid-grid.js';

test('closed regions use a mean gauge and air has zero pressure', () => {
  const phi = [1,1,2,4], mask = [1,0,1,1];
  const p = pressureField(phi,mask,3);
  assert.ok(Math.abs(p[0]+4) < 1e-14 && p[1] === 0 && Math.abs(p[3]-5) < 1e-14);
  assert.deepEqual(pressureField(phi,mask,3,true),new Float64Array([3,0,6,12]));
  assert.deepEqual(pressureField(phi,[1,1,1,1],2,true),new Float64Array([-2,-2,0,4]));
  assert.throws(() => pressureField([NaN],[1],1),RangeError);
});

test('projection refuses unsupported grid and solver settings', async () => {
  const options = { nx:3,ny:4 };
  for (const fluid of [[], new Uint8Array(12), new Array(12).fill(2), Array(12)]) {
    await assert.rejects(createWebGPUProjection2D(null,{ ...options,fluid }),RangeError);
  }
  const grid = grid2D(options);
  for (const invalid of [{ iterations:0 },{ cycles:33 },{ solver:'bad' },{ freeSurface:1 },
    { freeSurface:true, obstacles:true },{ freeSurface:true, solver:'multigrid' }]) {
    await assert.rejects(createGPUProjection2D(null,grid,invalid),RangeError);
  }
});
