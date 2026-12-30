# Choosing a simulation backend

Use `createSimulation(kind, options, settings)` from
`@tonyxtyan/cmkit/gpu` or the package root. It works in Node, workers
and browsers. WebGPU and the bottle's WebAssembly module are optional,
caller-supplied resources. Importing the package requests neither.

```js
import { createSimulation } from '@tonyxtyan/cmkit/gpu';

async function orbit(device) {
  const initial = {
    m: [1,1], q: [[-0.5,0],[0.5,0]], v: [[0,-Math.SQRT1_2],[0,Math.SQRT1_2]],
    G: 1, dt: 0.001,
  };
  const sim = await createSimulation('nbody', initial, { device });
  try {
    const start = await sim.snapshot(); // time 0, even after calibration
    await sim.step(100);
    const end = await sim.snapshot();
    return { backend: sim.backend, reason: sim.reason, start, end };
  } finally {
    sim.destroy();
  }
}
```

At unit separation the acceleration of each mass has magnitude one
in these units. A circular orbit of radius ½ therefore needs speed
√½. A tick advances the chosen time integrator once. Await each
operation before starting another. `step(ticks = 1)` accepts a non-negative
safe integer. Read solver-specific fields with `await sim.snapshot()`.
Discard a failed simulation and call `destroy()` to release its resources.
A live simulation never changes backend or replays a failed step.

## Available simulations

| Kind | Model | Time per tick |
| --- | --- | --- |
| `nbody` | [Direct gravitational or ballistic motion](gpu-nbody.md) | `dt` seconds |
| `boris` | [Charges in uniform fields](gpu.md#ii-particles) | `dt` seconds |
| `bottle3d` | [A 500 mL bottle with water](gpu-bottle.md) | 1/60 s |
| `particle` | [Particle fluid](gpu-particle.md) | `dt` seconds |
| `flow2d` | [Viscous flow and dye](gpu-flow2d.md) | `dt` seconds |
| `hybrid2d` | [Particle–grid liquids](gpu-hybrid.md) | `dt` seconds |
| `lattice2d` | [D2Q9](gpu-lattice2d.md) | One lattice unit |
| `lattice3d` | [D3Q19](lattice3d.md) | One lattice unit |
| `shallow` | [Shallow water](gpu-shallow.md) | `dt` seconds |
| `euler` | [Compressible gas](gpu-euler.md) | `dt` seconds |
| `chain` | [Spring chain](gpu-chain.md) | `dt` seconds |
| `rigid` | [Rigid bodies and joints](gpu-rigid.md) | `dt` seconds |
| `deformable` | [Cloth and solids](gpu-deformable.md) | `dt` seconds |

Use the solver's options, taking account of the [fluid adapters](gpu-fluid-backends.md).
For the bottle, pass `wasm` in the third argument. Its SPH and PBF methods
have CPU, C/Wasm and WebGPU implementations. The DFSPH bottle requires an
explicit `backend: 'webgpu'` because it has no matching CPU reference.
Use the dedicated factories for single operations such as a pressure
projection or contact search.

## Selection rules

- `backend` defaults to `'auto'`. Explicit `'cpu'`, `'wasm'` and `'webgpu'`
  settings skip profiling and fail if the requested implementation is
  unavailable. The returned `backend` names the live solver, `reason`
  explains the choice and `profile` contains the measured comparison or
  `null` when no measurement was needed.
- Supply `device` to include WebGPU or `wasm` for a trusted, compiled
  [bottle module](bottle3d.md#running-the-benchmarks). Leave both out
  for CPU use with no calibration. By default an identified software or
  fallback adapter is excluded. Set `allowSoftware: true` to include it.
  Missing identifying metadata cannot establish hardware acceleration.
- Calibration uses disposable simulations. Use deterministic initial
  fields and pure callbacks. **Keep inputs unchanged until the factory
  returns.** Include enough time in the profile to exercise the phenomena
  that matter. For long runs, test longer-term invariants separately.
- `objective: 'interactive'` compares the p95 of one step with a snapshot.
  `'throughput'` compares median time per tick over batches. Both use
  milliseconds, exclude initialisation and require a fractional saving
  over CPU of at least `minimumGain` (default 0.1, range [0,1)).
  Ties favour CPU. A short-lived application may prefer to select a
  backend explicitly to avoid the calibration and compilation cost.
- A mismatched or failed candidate is excluded. Automatic selection
  requires a valid CPU reference. If the recommended implementation fails
  to initialise the live state, the factory can still start on CPU.
  After a step begins there is no automatic failover.

## Profiling and numerical checks

Use `await profileSimulation(kind, options, settings)` to inspect candidates
without starting a live simulation. This also measures supplied software
adapters for comparison. The report includes the adapter, timing objective,
gain threshold, `chosenBackend`, `reason` and `candidates`. An unavailable
CPU reference leaves `chosenBackend` null. Each candidate records its
backend, eligibility, status and, where applicable, a reason.

| Status | Meaning |
| --- | --- |
| `ok` | Completed and passed the state comparisons |
| `skipped` | No resource, no reference or excluded by automatic selection |
| `failed` | Creation, stepping, snapshot or a device operation failed |
| `mismatch` | Exceeded a numerical tolerance or disagreed on state structure |

The initial probe records `coldSetupMs` and tests tick zero and one.
A fresh instance then runs the [timed benchmark](gpu-timing.md) with
`warmup` (default 1), `samples` (5) and `batch` (4). This second setup
can reuse driver caches. Its time is `timing.setupMs`. The final comparison
at tick `(warmup + samples) * (batch + 1)` runs outside timing. A mismatch
at that final tick retains the timings for diagnosis. The default five
samples give a rough estimate, with p95 equal to the maximum. Increase
the sample count when choosing between close results.

`parity.checks` gives the comparisons by tick. `parity.field` and
`parity.tick` locate the largest tolerance ratio. Override `absolute` or
`relative` only when the [field tolerances](gpu-parity.md) need adjusting
for the problem's units or accuracy target. An exact comparison sets both
to zero. Passing a profile bounds differences only at those observations.
In particular, a coarse high-spin [bottle throw](gpu-profile.md#bottle-stress-case)
can diverge even if the first step agrees.

Profiles are local to a single call. Reuse a measured choice by passing
the selected backend explicitly for the same device, problem and settings.
Recheck after a device, resolution or workload change. See the
[reproducible cases](gpu-profile.md) to run the same tests in Node or
headless Chromium.
