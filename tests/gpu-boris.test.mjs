import test from 'node:test';
import assert from 'node:assert/strict';
import { createCPUBoris, createWebGPUBoris } from '@tonyxtyan/cmkit/gpu';

const options = { q: [[1,2,3]], v: [[1,0,0]], chargeToMass: 1, dt: 2, magnetic: [0,0,1] };

test('Boris ensemble rotates velocity and drifts half a tick on each side', () => {
  const sim = createCPUBoris(options);
  sim.step();
  assert.deepEqual(sim.snapshot(), { q: [[2,1,3]], v: [[0,-1,0]], time: 2 });
  assert.deepEqual(options.q, [[1,2,3]]);
  sim.snapshot().q[0][0] = 3;
  sim.step(3);
  assert.deepEqual(sim.snapshot(), { q: options.q, v: options.v, time: 8 });
  assert.throws(() => sim.step(-1), RangeError);
});

test('Boris ensemble rejects ambiguous or unrepresentable inputs', async () => {
  for (const extra of [{ dt: 0 }, { dt: 1e-60 }, { v: [] }, { q: [[NaN,0,0]] },
    { chargeToMass: [] }, { magnetic: [1,2] }, { electric: [1,2,Infinity] }, { chargeToMass: 1e36 }]) {
    const input = { ...options, ...extra };
    assert.throws(() => createCPUBoris(input), RangeError);
    await assert.rejects(createWebGPUBoris(null, input), RangeError);
  }
});
