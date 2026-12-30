import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkSimulation, describeGPU } from '../js/gpu-timing.js';

test('separate setup, completed batch, snapshot and single step with readback', async t => {
  // Simulated queue records work now but charges it only on completion.
  let now = 0, pending = 50, tick = 0, disposed = false;
  t.mock.method(performance,'now',() => now);
  const device = {
    queue: { async onSubmittedWorkDone() { now += pending; pending = 0; } },
    adapterInfo: { architecture: 'swiftshader' },
  };
  const checks = [];
  const result = await benchmarkSimulation(() => {
    now += 5;
    pending += 8;
    return {
      step(n) { pending += tick < 5 ? 1000 : 2*n; tick += n; },
      snapshot() { pending += 3; return tick; },
      async destroy() { disposed = true; },
    };
  }, {
    device, warmup: 1, samples: 2, batch: 4,
    async check(value,n) {
      assert.equal(value,n);
      checks.push(n);
      now += 7;
    },
  });
  const constant = mean => ({ mean, p50: mean, p95: mean, max: mean });
  assert.deepEqual(checks,[4,5,9,10,14,15]);
  assert.equal(result.setupMs,13);
  assert.deepEqual(result.msPerTick,constant(2));
  assert.deepEqual(result.snapshotMs,constant(3));
  assert.deepEqual(result.stepAndSnapshotMs,constant(5));
  assert.equal(result.adapter.software,true);
  assert.ok(disposed);
});

test('CPU timings use nearest-rank percentiles without a device or warmup', async t => {
  let now = 0, cost = 20;
  t.mock.method(performance,'now',() => now);
  const result = await benchmarkSimulation(() => ({
    step(n) { now += n*cost; if (n === 1) cost--; },
    snapshot() { now += 2; },
  }),{ warmup: 0, batch: 3, samples: 20 });
  assert.equal(result.adapter,null);
  assert.deepEqual(result.msPerTick,{ mean: 10.5, p50: 10, p95: 19, max: 20 });
});

test('reject invalid workloads before allocation and clean up on failure', async () => {
  for (const options of [{ warmup: -1 }, { samples: 0 }, { batch: 0.5 }, { batch: 2**52 }]) {
    await assert.rejects(benchmarkSimulation(() => assert.fail(),options), RangeError);
  }
  await assert.rejects(benchmarkSimulation(() => assert.fail(),{ device: {} }), TypeError);
  await assert.rejects(benchmarkSimulation(() => assert.fail(),{ check: null }), TypeError);
  let closed = false;
  await assert.rejects(benchmarkSimulation(() => ({
    step() {}, snapshot() {}, destroy() { closed = true; },
  }),{ check() { throw new Error('bad state'); } }), /bad state/);
  assert.ok(closed);
});

test('report fallback flags, software identifiers and absent adapter metadata', () => {
  const describe = adapterInfo => describeGPU({ adapterInfo, queue: { onSubmittedWorkDone() {} } });
  assert.equal(describe({ isFallbackAdapter: true }).software,true);
  assert.equal(describe({ description: 'Mesa llvmpipe' }).software,true);
  assert.equal(describe({ vendor: 'example', device: 'discrete' }).model,'discrete');
  assert.equal(describe().description,'');
});
