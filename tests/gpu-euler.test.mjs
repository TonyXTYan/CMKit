import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUEulerFlow } from '../js/gpu-euler.js';

const rest = { density:1, pressure:1, velocity:[0] };
const config = { nx:8, dt:0.001, initial:() => rest };

test('gas configuration and primitive-state errors are caught before device use', async () => {
  for (const invalid of [
    { nx:2 }, { ny:2 }, { nz:4 }, { ny:4 }, { nx:2**22 }, { depth:0 }, { width:1e-12 },
    { order:3 }, { method:'unknown' }, { dt:0 }, { dt:NaN }, { maxStep:0.002 }, { gamma:1 },
    { boundaries:{ front:'wall' } }, { boundaries:{ right:'periodic' } }, { boundaries:{ left:'unknown' } },
    { boundaries:{ right:{ ...rest, velocity:[0,0] } } }, { solid:() => true }, { solid:() => 0 },
    { initial:() => ({ ...rest, density:0 }) }, { initial:() => ({ ...rest, pressure:NaN }) },
    { initial:() => ({ ...rest, velocity:[Infinity] }) },
  ]) await assert.rejects(createWebGPUEulerFlow(null,{ ...config, ...invalid }),RangeError);
  await assert.rejects(createWebGPUEulerFlow(null,config),TypeError);
});

test('gas steps respect all active acoustic speeds and retain resolvable thermal energy', async () => {
  const rest3D = () => ({ ...rest, velocity:[0,0,0] });
  await assert.rejects(createWebGPUEulerFlow(null,{ ...config, ny:8, nz:8, initial:rest3D, dt:0.02 }),/CFL/);
  await assert.rejects(createWebGPUEulerFlow(null,{ ...config, cfl:0.51 }),RangeError);
  await assert.rejects(createWebGPUEulerFlow(null,{ ...config, dt:1e-6,
    initial:() => ({ ...rest, velocity:[1000] }) }),/internal energy/);
});
