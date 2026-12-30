import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUFlow2D, compareSimulationStates } from '@tonyxtyan/cmkit/gpu';
import { createFlow2D } from '../js/flow2d.js';
import { grid2D } from '../js/fluid-grid.js';
import { createPressureReader } from '../js/gpu-projection.js';
import { chambers } from './validate-gpu-flow2d.mjs';

const grid = { nx:8, ny:6, dt:0.001 };

test('two sealed chambers give the same flow parity despite independent pressure offsets', () => {
  const sim = createFlow2D(chambers);
  sim.step(chambers.dt);
  const state = sim.snapshot();
  const read = createPressureReader(grid2D(chambers),state.fluid);
  const scale = 1.5/chambers.dt;
  const phi = new Float32Array(15);
  // A 1 Pa pressure rise balances 1 m/s² over 1 m at density 1 kg/m³.
  phi.set([3/scale,4/scale,0,-4/scale,-3/scale],5);
  const pressure = read(phi,scale);
  assert.ok(compareSimulationStates('flow2d',state,{...state,pressure}).ok);
  phi[9] += 0.5/scale;
  assert.equal(compareSimulationStates('flow2d',state,{...state,pressure:read(phi,scale)}).ok,false);
});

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
