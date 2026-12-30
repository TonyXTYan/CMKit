import assert from 'node:assert/strict';
import { createCPUBoris, createWebGPUBoris } from '../js/gpu-boris.js';

export async function validateBoris(device) {
  const q = Array.from({ length: 257 }, (_, i) => [0.5, -i / 64, 0]);
  const v = q.map((_, i) => [1,i/512,-0.5]);
  const chargeToMass = q.map((_,i) => i % 3 - 1);
  for (const magnetic of [[0,0,1],[0,0,0],[0.5,-0.25,0.75]]) {
    const electric = magnetic[2] === 1 ? [0,0,0] : [0.25,0,1];
    const options = { q, v, chargeToMass, dt: 1/128, magnetic, electric };
    const gpu = await createWebGPUBoris(device, options);
    const cpu = createCPUBoris(options);
    try {
      await assert.rejects(gpu.step(-1), RangeError);
      for (const count of [0,1,3,510]) {
        const pending = gpu.step(count);
        await assert.rejects(gpu.snapshot(), /previous/);
        await pending;
        cpu.step(count);
        const a = await gpu.snapshot(), b = cpu.snapshot();
        assert.equal(a.time, b.time);
        for (let i = 0; i < q.length; i++) {
          for (const field of ['q','v']) for (let j = 0; j < 3; j++) {
            assert.ok(Math.abs(a[field][i][j]-b[field][i][j]) < 1e-4);
          }
          if (magnetic[2] === 1) {
            assert.ok(Math.abs(Math.hypot(...a.v[i])-Math.hypot(...v[i])) < 1e-5);
          } else if (!magnetic[2]) {
            for (let j = 0; j < 3; j++) {
              const exact = q[i][j]+a.time*(v[i][j]+0.5*a.time*chargeToMass[i]*electric[j]);
              assert.ok(Math.abs(a.q[i][j]-exact) < 1e-4);
            }
          }
        }
      }
    } finally {
      gpu.destroy();
    }
    await assert.rejects(gpu.snapshot(), /destroyed/);
  }
  const fast = await createWebGPUBoris(device,
    { q: [[0,0,0]], v: [[1e12,0,0]], chargeToMass: 0, dt: 1e5 });
  try {
    await assert.rejects(fast.step(), RangeError);
    await assert.rejects(fast.snapshot(), /destroyed/);
  } finally {
    fast.destroy();
  }
}
