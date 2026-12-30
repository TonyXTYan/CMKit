# Profiling the simulation backends

[The profile suite](../tests/profile-gpu.mjs) compares deterministic
workloads in Node or a browser. It uses the same options and clocks on
each backend. Call it from an ES module with an optional WebGPU device
and a compiled [bottle fluid Wasm module](bottle3d.md#running-the-benchmarks).
The caller retains the device. The suite never requests an adapter,
compiles a Wasm module or draws frames.

```js
import { profileCase, profileSuite } from './tests/profile-gpu.mjs';

async function compare(device, wasm) {
  const rows = await profileSuite({
    device, wasm, kinds: ['bottle3d', 'flow2d', 'rigid'],
    report: row => console.log(JSON.stringify(row)),
  });
  return rows;
}

const settings = profileCase('particle'); // fresh solver options
```

Omit `kinds` for all 13 cases. The suite runs them sequentially, calls
`report(row)` once per case and returns an array in the requested order.
The default reporter is `console.log`. Each row contains `kind`, a
`scenario` and the full `profileSimulation` result under `profile`.
The scenario records a description, grid `shape` or object `count`,
simulated time per tick `dt`, total benchmark `ticks`, simulated
`duration` and time `units`. Only the bottle receives `wasm`.

## Reference workloads

Each `profileCase(kind)` call constructs fresh arrays and pure initial
fields. All cases use the ordinary solver defaults unless the fixture
supplies a value. The last column gives simulated time per tick in
seconds, except for the two lattice models.

| Kind | Workload | Tick |
| --- | --- | ---: |
| `nbody` | 257 equal masses on an inclined unit ring, total mass 1, softening 0.08 | 0.001 |
| `boris` | 1,025 particles with positive, zero and negative charge-to-mass ratios in uniform electric and magnetic fields | 1/128 |
| `bottle3d` | 500 mL shell with 45 PBF particles, five spacings across, 35% fill, initial angular velocity [0,0,2] rad/s | 1/60 |
| `particle` | 4 × 4 × 4 SPH water particles spaced 1 cm apart in an 8 cm box | 0.00025 |
| `flow2d` | 16 × 16 periodic Taylor–Green vortex carrying a Gaussian dye patch | 0.001 |
| `hybrid2d` | APIC dam release with 96 markers on a 10 × 10 grid | 0.005 |
| `lattice2d` | 32 × 16 D2Q9 flow past a circular obstacle, TRT collisions and interpolated links | 1 lattice tick |
| `lattice3d` | 16 × 12 × 10 D3Q19 flow past a sphere with Smagorinsky coefficient 0.18 | 1 lattice tick |
| `shallow` | 21 × 13 periodic oblique wave, second-order shallow-water solver | 0.002 |
| `euler` | 100-cell Sod shock tube with HLLC fluxes and second-order reconstruction | 0.001 |
| `chain` | 1,025 masses between fixed ends, varying mass and spring constants | 0.025 |
| `rigid` | Eight pairs of bodies with offset hinges, one fixed body per pair | 0.01 |
| `deformable` | 30-node pinned sheet with edge and area constraints, six XPBD sweeps | 0.01 |

## Bottle stress case

The default comparison covers just 30 ticks (0.5 s) in flight. A
gentle rotation keeps individual particle trajectories close enough
to compare over that interval. The profile ends before the first
floor contact, so it cannot establish landing accuracy.

In a separate check on SwiftShader 5.0.0, a software adapter,
the largest absolute CPU to GPU particle coordinate difference at 30 ticks
was about 1.1 µm. Changing only the starting spin to the full throw
[2,1,25] rad/s increased that difference to about 12.5 mm. Small changes
in the timing of wall impulses affect subsequent particle motion. For the
full throw, also check [conservation, clearance and impact timing](gpu-bottle.md#checks).
To repeat the stress case, keep the 35% fill, five spacings across
the shell, PBF pressure method, 0.6 m initial height and 2.5 m/s upward
launch. Change the spin and run both the 30-tick comparison and a
72-tick comparison (1.2 s) that includes ground contact.

```js
import { profileCase } from './tests/profile-gpu.mjs';
import { profileSimulation } from '@tonyxtyan/cmkit/gpu';

async function stress(device, wasm) {
  const options = { ...profileCase('bottle3d'), omega: [2,1,25] };
  const flight = await profileSimulation('bottle3d', options, { device, wasm });
  const landing = await profileSimulation('bottle3d', options, {
    device, wasm, warmup: 1, samples: 11, batch: 5,
  });
  return { flight, landing };
}
```

A candidate that exceeds a state tolerance gets a `mismatch` result.
For performance decisions use the intended throw and resolution.

## Reading a profile

1. The profiler creates a reference CPU simulation, checks its initial
   state and advances one tick. It compares the same two states on
   each supplied candidate. These checks run outside the timed samples.
2. For each passing candidate a fresh instance runs the
   [simulation benchmark](gpu-timing.md). The suite defaults to
   `warmup: 1`, `samples: 5` and `batch: 4`. Each round measures one
   four-tick advance, the following snapshot and a separate one-tick
   advance with its own snapshot. Device timings include queue completion.
   The host measures setup separately. Earlier checks can warm caches.
3. The benchmark advances `(warmup + samples) × (batch + 1)` ticks
   including warm-up. At the final tick the profiler compares the
   [simulation state](gpu-parity.md) against the CPU result again.
   Increasing the sample count or batch size also lengthens the physical
   trajectory and may change whether a candidate passes.
4. Review `profile.candidates` for status, eligibility, parity and timings.
   Missing resources are skipped. A failed or mismatched backend cannot
   win. Software adapters are measured for comparison and excluded from
   selection by default. The interactive objective uses p95 of
   `stepAndSnapshotMs` and requires at least a 10% saving to switch away
   from CPU. `profile.chosenBackend` and `profile.reason` describe the
   decision.

With five samples the nearest-rank p95 is the largest measured latency.
For a stable estimate use longer runs and repeat on the target machine
with no unrelated GPU work. Check `profile.adapter` and record host,
driver and browser versions. A 1/60 s simulation tick only sets the
physical interval. Reaching 60 ticks per wall-clock second with snapshots
requires each tick and readback to fit within about 16.67 ms on average.
These measurements exclude any renderer.

## Run from a shell

The [optional CLI](../tests/run-gpu-profile.mjs) writes JSON to standard
output. The dependency-free command runs on the CPU. Supplying a compiled
module also measures C/Wasm for the bottle. Add case names to restrict the
suite or omit them for all cases.

```sh
node tests/run-gpu-profile.mjs --cpu
node tests/run-gpu-profile.mjs --cpu --wasm bottle3d-fluid.wasm bottle3d
node tests/run-gpu-profile.mjs --runtime "$runtime/node_modules/webgpu/index.js" --samples 20 chain rigid
```

For the last command see the [Dawn setup](gpu.md#running-checks).
Without `--runtime` or `--cpu`, Node uses a built-in adapter if available.
An explicitly supplied runtime must provide an adapter.

For an isolated browser test use a local Chromium executable and a
separate Playwright installation. Set `CHROMIUM` to the executable path.

```sh
runner=$(mktemp -d)
npm install --prefix "$runner" --no-audit --no-fund playwright
NODE_PATH="$runner/node_modules" node tests/run-gpu-profile.mjs --browser "$CHROMIUM"
NODE_PATH="$runner/node_modules" node tests/run-gpu-profile.mjs --browser "$CHROMIUM" \
  --swiftshader --wasm bottle3d-fluid.wasm --stress
```

Playwright intercepts the test origin in a fresh headless browser. It
serves the numerical modules in memory and closes the browser on exit.
The first command permits ordinary CPU fallback. The second requests
a software adapter using Chromium's `--enable-unsafe-webgpu` and
`--use-angle=swiftshader` test flags and verifies software identification.
Use these flags only in the isolated local test. Neither mode renders
or accesses a personal browser profile.

Set `--warmup`, `--samples` and `--batch` to adjust the standard profile.
`--stress` adds the 30-tick fast bottle case with a fixed timing window.
A measured mismatch excludes the candidate. The CLI exits unsuccessfully
on execution errors, an unavailable reference or an uncaptured device error.
Inspect the individual statuses for differences in accuracy and the
[measurement notes](gpu-results.md) for a worked comparison.

For the separate 152-particle, 120-frame **CPU** throw benchmark, use
`--frames` with an optional compiled module. This mode reuses
[the frame benchmark](../tests/benchmark-bottle3d.mjs). It includes
requestAnimationFrame scheduling measurements when run in Chromium.
To compare the SIMD build, substitute that Wasm file in the same commands.

```sh
node tests/run-gpu-profile.mjs --frames --wasm bottle3d-fluid.wasm
NODE_PATH="$runner/node_modules" node tests/run-gpu-profile.mjs --frames \
  --browser "$CHROMIUM" --wasm bottle3d-fluid.wasm
```
