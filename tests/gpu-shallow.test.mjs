import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUShallowWater } from '../js/gpu-shallow.js';

const valid = { nx:5,depth:() => 1,dt:0.002 };

test('Shallow-water options reject unsupported scales before GPU access', async () => {
  for (const patch of [
    { nx:2 }, { ny:0 }, { width:1e-12 }, { dt:0 }, { dt:Infinity }, { dt:undefined },
    { periodic:[true,2] }, { gravity:0 }, { gravity:NaN }, { dryTolerance:1e-25 },
    { manning:-0.1 }, { manning:1e-30 }, { order:3 }, { maxStep:0.01 },
  ]) {
    await assert.rejects(createWebGPUShallowWater(null,{ ...valid,...patch }),RangeError);
  }
});

test('Shallow-water input rejects dry momentum and non-finite data', async () => {
  for (const patch of [
    { depth:1 }, { depth:() => -1 }, { depth:() => NaN }, { depth:() => 1e-55 },
    { bed:() => Infinity }, { bed:() => 1e31 }, { velocity:() => [1] },
    { velocity:() => [NaN,1] }, { depth:() => 1e-10,velocity:() => [0,1] },
  ]) {
    await assert.rejects(createWebGPUShallowWater(null,{ ...valid,...patch }),RangeError);
  }
});

test('Shallow-water inputs are sampled at cell centres once per field', async () => {
  const samples = [], expected = [];
  const point = (x,y) => { samples.push([x,y]); return 1; };
  await assert.rejects(createWebGPUShallowWater(null,{
    nx:3,ny:2,width:3,height:2,dt:0.001,depth:point,bed:point,velocity:(x,y) => [point(x,y),0],
  }),/WebGPU device/);
  for (const y of [0.5,1.5]) for (const x of [0.5,1.5,2.5]) {
    for (let f=0; f<3; f++) expected.push([x,y]);
  }
  assert.deepEqual(samples,expected);
});
