import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUFlow2D } from '@tonyxtyan/cmkit/gpu';

const grid = { nx:8, ny:6, dt:0.001 };

test('WebGPU flow rejects invalid domains, callbacks and settings before device use', async () => {
  for (const bad of [
    { nx:2 }, { ny:3.5 }, { periodic:[1,false] }, { width:1e-9 }, { height:1e10 },
    { solid:() => 0 }, { solid:() => true }, { velocity:() => [NaN,0] }, { dye:() => 1e10 },
    { walls:{ bottom:-1 }, periodic:[false,true] }, { walls:{ left:Infinity } },
    { dt:0 }, { dt:undefined }, { diffusivity:-1 }, { density:0 }, { kinematicViscosity:-1 },
    { acceleration:[0] }, { advection:'unknown' }, { solver:'unknown' },
    { iterations:0 }, { cycles:33 }, { maxIterations:32 }, { tolerance:0 },
  ]) await assert.rejects(createWebGPUFlow2D(null,{ ...grid, ...bad }),RangeError);
  await assert.rejects(createWebGPUFlow2D(null,grid),TypeError);
});

test('fixed steps must resolve both wall speeds and diffusion', async () => {
  for (const bad of [{ walls:{ top:100 } }, { kinematicViscosity:2 }, { diffusivity:2 }]) {
    await assert.rejects(createWebGPUFlow2D(null,{ ...grid, ...bad }),/reduce dt/);
  }
});
