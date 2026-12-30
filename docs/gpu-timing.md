# Timing simulation backends

Use `benchmarkSimulation` from `@tonyxtyan/cmkit/gpu` with a factory that
creates a fresh simulation. The simulation supplies `step(ticks)`,
`snapshot()` and optionally `destroy()`. Methods and the factory may be
asynchronous. Supply the device used by the simulation when timing WebGPU.
The caller retains the device. The benchmark releases the simulation on
success and failure.

```js
import { benchmarkSimulation } from '@tonyxtyan/cmkit/gpu';
import { createLatticeBoltzmann3D, createWebGPULattice3D } from '@tonyxtyan/cmkit/fluids';

async function compare(device) {
  const grid = { nx: 12, ny: 12, nz: 12, velocity: () => [0.02,0,0] };
  function check(state, tick) {
    // Uniform periodic flow conserves density and its imposed velocity.
    if (state.time !== tick || !(Math.abs(state.mass/12**3-1) < 1e-5) ||
        !state.u.every(u => Math.abs(u-0.02) < 2e-5)) throw new Error('Unexpected flow');
  }
  const cpu = await benchmarkSimulation(() => createLatticeBoltzmann3D(grid), { check });
  const gpu = await benchmarkSimulation(() => createWebGPULattice3D(device,grid), { device, check });
  return { cpu, gpu };
}
```

The host clock measures wall time in milliseconds. Work already in the
queue finishes before setup. Keep the device idle apart from the benchmark.
The setup time includes the factory, any uploads and compilation done there.
Lazy compilation may occur in the warm-up.

By default the benchmark discards two rounds (`warmup`) and records 20
(`samples`). Each round advances the same simulation through these stages.

1. Run `step(batch)`, with `batch` defaulting to eight. Wait for queue completion
   and divide the elapsed time by the batch size to obtain `msPerTick`.
2. Take a snapshot, wait for completion and record `snapshotMs`. This includes
   any host copies, mapping and diagnostics.
3. Run one step immediately followed by a snapshot, wait for completion and
   record `stepAndSnapshotMs`. This measures the latency of a separate tick
   with readback.

The optional `check(snapshot, totalTicks)` runs after each snapshot outside
the timed intervals, including during warm-up. A full run advances
`(warmup + samples) * (batch + 1)` ticks. The report gives the arithmetic
mean, nearest-rank p50, p95 and maximum for each distribution. Setup is
measured once in `setupMs`. Timings include host scheduling and queue
synchronisation. They exclude rendering and do not predict display refresh.

`adapter` is null for CPU runs. For WebGPU it holds `describeGPU(device)`,
including available vendor, architecture, model and description strings.
`software` flags fallback adapters and recognised software drivers such as
SwiftShader and llvmpipe. Browsers can withhold the identifying information,
so a false value does not confirm physical GPU execution.

For a second example, call `await benchmarkGPU(device)` from
[the scan benchmark](../tests/benchmark-gpu.mjs). It compares CPU and WebGPU
on 65,537 unsigned integers, checking every prefix against a closed form.
Each tick scans the same input once. A snapshot copies the entire output.
