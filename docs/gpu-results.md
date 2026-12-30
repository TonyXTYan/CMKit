# Simulation measurements

Measurements used a shared Linux x64 host reporting an AMD EPYC 9V74,
four CPU cores of quota, Node 24.22.3 and headless Chromium 156.0.8078.79.
WebGPU ran on **SwiftShader**, a software implementation. Node used Dawn
via `webgpu` 0.6.2. Chromium's default headless configuration returned no
adapter. The isolated [browser test](gpu-profile.md#run-from-a-shell)
requested software explicitly. Physical GPU performance is unmeasured.

## Bottle at 60 simulation ticks per second

Start with PBF and compare the supplied C/Wasm kernel with JavaScript
on the target device. For the [500 mL bottle](bottle3d.md) at 35% fill
and seven spacings across the shell, the model tracks 152 water particles.
Launch the bottle upwards at 2.5 m/s with spin [2,1,25] rad/s. One tick
advances 1/60 s of physical time. The budget for a 60 Hz loop is 16.67 ms
including any drawing and application work.

The [frame benchmark](../tests/benchmark-bottle3d.mjs) discards one
120-frame throw and measures two more, including particle, shell and
diagnostic snapshots. The browser waits for one animation callback per
tick. Each compute sample excludes that wait. The final column counts
samples over budget. No run includes rendering.

| Engine | Method | Implementation | Mean ms | p95 ms | Over 16.67 ms |
| --- | --- | --- | ---: | ---: | ---: |
| Node | SPH | JS | 8.86 | 17.35 | 14/240 |
| Node | SPH | C/Wasm | 4.39 | 6.61 | 2/240 |
| Node | PBF | JS | 4.69 | 10.14 | 0/240 |
| Node | PBF | C/Wasm | 1.76 | 2.98 | 0/240 |
| Chromium | SPH | JS | 13.95 | 28.00 | 52/240 |
| Chromium | SPH | C/Wasm | 6.25 | 14.20 | 5/240 |
| Chromium | PBF | JS | 5.49 | 10.40 | 0/240 |
| Chromium | PBF | C/Wasm | 3.74 | 8.20 | 0/240 |

Browser callback rates for these four Chromium rows were 51.3, 59.8,
60.0 and 59.5 Hz respectively, against an idle 60.5 Hz. Even with spare
compute time the scheduler can miss a refresh. A larger particle count,
different motion or busier host can change the result substantially.
On a repeat of the 240-frame Chromium C/Wasm PBF test, the p95 was
8.10 ms, the maximum was 19.0 ms and the callback rate was 59.7 Hz.
One of the 480 samples across the two runs exceeded 16.67 ms.

### Optional Wasm SIMD experiment

Compile [the same C source](../tests/bottle3d-fluid.c) with the
[documented flags](bottle3d.md#running-the-benchmarks), adding
`-msimd128` and changing the filename to `bottle3d-simd.wasm`.
Zig 0.17.1 emitted `f64x2.add` and `v128` loads and stores with these
settings. This enables vectorisation in parts of the update. The
[comparison script](../tests/compare-bottle3d-wasm.mjs) found zero
maximum velocity difference in the kernel checks and agreement over
120 coupled frames for each method.

| Engine | Method | SIMD mean ms | SIMD p95 ms | Over 16.67 ms |
| --- | --- | ---: | ---: | ---: |
| Node | SPH | 5.38 | 7.85 | 2/240 |
| Node | PBF | 2.09 | 4.26 | 0/240 |
| Chromium | SPH | 6.84 | 15.00 | 9/240 |
| Chromium | PBF | 2.75 | 6.50 | 0/240 |

The SIMD browser runs averaged 59.7 callbacks per second for both methods.
On that repeat the JavaScript PBF p95 changed from 10.4 to 13.8 ms, with
seven samples over budget. These runs show host variation and no consistent
SIMD advantage. Profile a compiled module before choosing it.

## Standard CPU and WebGPU cases

Run the [13 workloads](gpu-profile.md#reference-workloads) with the
default profile settings. All snapshots at ticks 0, 1 and 30 passed in
both environments. The largest normalised discrepancy was 0.24 of the
allowed error. The additional [high-spin stress case](gpu-profile.md#bottle-stress-case)
failed particle agreement on tick 30. It is excluded from the table.

Numbers below are **median batched milliseconds per tick** over five
samples of four ticks, after one warm-up round. Each batch waits for
completion and includes the solver's status reads. Setup, the full
snapshot and any drawing are excluded. These are short runs on a shared
host, useful for checking the profiling path. Use the separate p95
step-plus-snapshot metric for latency decisions.

| Case | Node CPU | Node SwiftShader | Chromium CPU | Chromium SwiftShader |
| --- | ---: | ---: | ---: | ---: |
| N-body | 0.738 | 7.583 | 0.250 | 4.475 |
| Boris | 6.821 | 0.535 | 4.075 | 1.025 |
| Gentle PBF bottle, 45 particles | 1.304 | 15.415 | 3.050 | 12.100 |
| SPH in a box | 2.262 | 1.595 | 0.625 | 1.525 |
| Incompressible flow | 1.294 | 55.441 | 0.450 | 48.050 |
| APIC | 1.383 | 13.878 | 0.625 | 13.425 |
| D2Q9 | 0.284 | 3.842 | 0.100 | 2.950 |
| D3Q19 | 1.024 | 2.128 | 0.525 | 3.150 |
| Shallow water | 0.541 | 2.708 | 0.250 | 1.050 |
| Compressible Euler | 0.119 | 0.866 | 0.125 | 1.300 |
| Spring chain | 0.010 | 1.865 | 0.025 | 3.000 |
| Hinged rotors | 9.609 | 1.209 | 3.850 | 1.575 |
| Cloth | 0.526 | 2.171 | 0.750 | 2.850 |

For the gentle bottle the scalar C/Wasm medians were 0.397 and 0.300 ms
per tick. Its p95 with a full snapshot was 0.928 and 1.500 ms respectively.
The default interactive policy selected the C/Wasm bottle and JavaScript
for the other twelve cases. Software adapters remain available for
explicit comparisons. A simulation tick can represent a very different
physical interval across these workloads.

## Device-resident bottle throws

Run `flight` with the [device suite](gpu.md#running-checks) for three
72-frame throws including impact. These use the same seven-column
launch as the frame benchmark. The following timings exclude the first
two frames, preparation, compilation and validation. The first column
of timings excludes snapshots. The last timing includes them.

| Method | Median step (ms) | p95 step + snapshot (ms) | First impact (s) | CPU first impact (s) |
| --- | ---: | ---: | ---: | ---: |
| PBF | 112.40 | 299.08 | 0.6568524 | 0.6568530 |
| SPH | 286.78 | 621.46 | 0.6562932 | 0.6563091 |
| DFSPH | 396.63 | 959.90 | 0.6568540 | Unavailable |

All three passed the [invariant and geometry checks](gpu-bottle.md#checks).
The largest in-flight centre-of-mass component error was below 2.07 µm.
The largest required displacement to restore cavity clearance was below
0.057 µm. These are aggregate and boundary checks. They do not imply
that each particle follows its CPU trajectory. All three ran well
outside the 60 Hz budget on SwiftShader.
