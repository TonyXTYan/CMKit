// Adapter descriptions may be empty for privacy. A missing software marker
// alone cannot establish that a workload ran on physical hardware.
export function describeGPU(device) {
  if (typeof device?.queue?.onSubmittedWorkDone !== 'function') {
    throw new TypeError('Expected a WebGPU device with a completion queue');
  }
  const { vendor = '', architecture = '', device: model = '', description = '',
    isFallbackAdapter = false } = device.adapterInfo ?? {};
  const software = isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render driver|\bwarp\b/i
    .test([vendor,architecture,model,description].join(' '));
  return { vendor, architecture, model, description, isFallbackAdapter, software };
}

function summary(times) {
  times.sort((a,b) => a-b);
  const rank = p => times[Math.ceil(p*times.length)-1];
  return { mean: times.reduce((a,b) => a+b,0)/times.length,
    p50: rank(0.5), p95: rank(0.95), max: times.at(-1) };
}

/** Time a fresh simulation using the host clock, waiting for queued work.
 * create() supplies step(ticks), snapshot() and optionally destroy().
 * All callbacks may be asynchronous. check(snapshot,tick) runs outside timing. */
export async function benchmarkSimulation(create, {
  device, warmup = 2, samples = 20, batch = 8, check,
} = {}) {
  if (typeof create !== 'function' || (check !== undefined && typeof check !== 'function')) {
    throw new TypeError('Expected a simulation factory and optional check function');
  }
  if (![warmup,samples,batch].every(Number.isSafeInteger) || warmup < 0 || samples < 1 || batch < 1 ||
      !Number.isSafeInteger((warmup+samples)*(batch+1))) {
    throw new RangeError('Expected non-negative warmup, positive samples and batch, and safe tick count');
  }
  const adapter = device === undefined ? null : describeGPU(device);
  const ticks = [], snapshots = [], combined = [];
  if (device) await device.queue.onSubmittedWorkDone();
  const start = performance.now();
  const sim = await create();
  try {
    if (device) await device.queue.onSubmittedWorkDone();
    const setupMs = performance.now()-start;
    let tick = 0;
    for (let i = -warmup; i < samples; i++) {
      const begin = performance.now();
      await sim.step(batch);
      if (device) await device.queue.onSubmittedWorkDone();
      const ready = performance.now();
      const state = await sim.snapshot();
      if (device) await device.queue.onSubmittedWorkDone();
      const end = performance.now();
      if (i >= 0) {
        ticks.push((ready-begin)/batch);
        snapshots.push(end-ready);
      }
      tick += batch;
      if (check) await check(state,tick);

      // Single-step latency allows the readback to follow the step directly.
      const single = performance.now();
      await sim.step(1);
      const next = await sim.snapshot();
      if (device) await device.queue.onSubmittedWorkDone();
      const elapsed = performance.now()-single;
      if (i >= 0) combined.push(elapsed);
      tick++;
      if (check) await check(next,tick);
    }
    return { adapter, setupMs, warmup, samples, batch,
      msPerTick: summary(ticks), snapshotMs: summary(snapshots), stepAndSnapshotMs: summary(combined) };
  } finally {
    await sim?.destroy?.();
  }
}
