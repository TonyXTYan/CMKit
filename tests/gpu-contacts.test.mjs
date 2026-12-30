import test from 'node:test';
import assert from 'node:assert/strict';
import { createGPUContacts, createWebGPUContacts } from '@tonyxtyan/cmkit/gpu';

test('contact geometry and motion bounds are checked before compiling a shader', async () => {
  const plane = { point:[0,1], normal:[0,1] };
  const valid = { dimension:2, maxRadius:0.2, planes:[plane] };
  for (const options of [
    { dimension:4 }, { maxRadius:0 }, { maxSpeed:-1 }, { dt:-1 }, { dt:1e-30 }, { dt:1e7,maxSpeed:1e5 },
    { capacity:0 }, { maxContacts:0 }, { maxContacts:1e12 }, { planes:[{ ...plane,normal:[0,0] }] },
    { planes:[{ point:[1,1,2],normal:[1,0] }] }, { segments:[{ start:[0,0],end:[1,NaN] }] },
    { segments:[{ start:[5,1],end:[5+1e-10,1] }] },
    { segments:{} }, { boxes:[{ min:[0,0],max:[1,-1] }] }, { boxes:[{ min:[1,1],max:[1+1e-9,2] }] },
  ]) await assert.rejects(createWebGPUContacts(null,10,{ ...valid,...options }),RangeError);
  for (const n of [0,1.2,NaN,2**23]) await assert.rejects(createGPUContacts(null,n,valid),RangeError);
  await assert.rejects(createWebGPUContacts(null,10,valid),TypeError);
});

test('parallel contacts respect buffer size, shader bindings and index limits', async () => {
  const limits = { maxStorageBuffersPerShaderStage:8,maxStorageBufferBindingSize:256,maxBufferSize:1024 };
  const ctx = { device:{limits} };
  const options = { maxRadius:1, maxContacts:6 };
  await assert.rejects(createGPUContacts(ctx,12,options),/device limits/);
  limits.maxStorageBuffersPerShaderStage = 7;
  const planes = [{point:[0,0,0],normal:[0,1,0]}];
  await assert.rejects(createGPUContacts(ctx,1,{...options,planes,maxContacts:1}),/device limits/);
  await assert.rejects(createGPUContacts(ctx,2**20,{...options,capacity:2**14}),/index range/);
});
