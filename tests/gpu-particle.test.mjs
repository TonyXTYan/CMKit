import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUParticleFluid } from '../js/gpu-particle-fluid.js';

const options = { positions:[[0.05,0.1]], spacing:0.01, dt:0.00025 };

test('particle settings fail before requesting GPU resources', async () => {
  for (const bad of [
    { spacing:1e-9 }, { dt:0 }, { dt:NaN }, { density:0 }, { soundSpeed:0 }, { gravity:-1 },
    { surfaceTension:-1 }, { artificialViscosity:-1 }, { kinematicViscosity:-1 }, { method:'unknown' },
    { positions:[] }, { positions:[[1]] }, { positions:[[0,0],[1,1,1]] }, { positions:[[Infinity,0]] },
    { positions:[[0,0],[1,1],[1+1e-10,1]] }, { velocities:[] }, { velocities:[[0,NaN]] },
    { bounds:[[0,0],[1,0.009]] }, { bounds:[[0,0],[1,0.1]] }, { bounds:[[0,0],[1,1,1]] },
    { boundaries:[() => {}] }, { maxStep:0.001 }, { maxIterations:32 },
    { planes:[{ normal:[2,0], offset:0 }] }, { planes:[{ normal:[1,0], offset:0.05 }] },
    { planes:[{ normal:[1,0], offset:0, velocity:[1,0,0] }] },
    { iterations:0 }, { capacity:1.2 }, { capacity:1025 },
  ]) await assert.rejects(createWebGPUParticleFluid(null,{ ...options, ...bad }),RangeError);
  await assert.rejects(createWebGPUParticleFluid(null,options),TypeError);
});

test('fixed fluid steps must respect initial travel and explicit force limits', async () => {
  for (const bad of [
    { velocities:[[9,9]] }, { method:'sph', velocities:[[5,0]] },
    { method:'sph', planes:[{ normal:[1,0], offset:0, velocity:[5,0] }] },
    { dt:0.009, artificialViscosity:0 }, { artificialViscosity:1 },
    { kinematicViscosity:0.005 }, { surfaceTension:100 },
  ]) await assert.rejects(createWebGPUParticleFluid(null,{ ...options, ...bad }),RangeError);
});

test('signed zeros disable only their own fixed-step stability limit', async () => {
  for (const key of ['gravity','surfaceTension','artificialViscosity','kinematicViscosity']) {
    const inactive = { ...options, [key]:-0 };
    await assert.rejects(createWebGPUParticleFluid(null,inactive),TypeError);
    const cap = key === 'kinematicViscosity' ? { surfaceTension:100 } : { kinematicViscosity:0.1 };
    await assert.rejects(createWebGPUParticleFluid(null,{ ...inactive, ...cap }),/Reduce the fixed/);
  }
});
