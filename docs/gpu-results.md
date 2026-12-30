# Simulation measurements

For revision `3f588ad`, [compare all 90 backend candidates in the CSV](https://github.com/TonyXTYan/CMKit/blob/b84245cf4018148c285a6807ad16a85ea4b40a4b/benchmarks/gpu/3f588ad/profiles.csv)
or [browse the benchmark archive on `assets-only`](https://github.com/TonyXTYan/CMKit/blob/b84245cf4018148c285a6807ad16a85ea4b40a4b/benchmarks/gpu/3f588ad/README.md)
for raw Node and Chromium profiles, bottle flight timings and validation logs.

Measurements used a shared Linux x64 host reporting an AMD EPYC 9V74,
four CPU cores of quota, Node 24.22.3 and headless Chromium 156.0.8078.79.
The WebGPU timings use **SwiftShader**, a software implementation.
Node used Dawn via `webgpu` 0.6.2. A separate validation run used Mesa
llvmpipe 25.0.7 with LLVM 19.1.7, also in software.
Chromium's default headless configuration returned no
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
120 coupled frames for each method at six and seven columns.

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
both environments. The largest normalised discrepancy was below 0.050
of the allowed error. All 13 also passed on llvmpipe in Node, with a
maximum ratio below 0.053. The additional
[high-spin stress case](gpu-profile.md#bottle-stress-case) failed particle
agreement on tick 30 in all three runs. It is excluded from the table.

Numbers below are **median batched milliseconds per tick** over five
samples of four ticks, after one warm-up round. Each batch waits for
completion and includes the solver's status reads. Setup, the full
snapshot and any drawing are excluded. These are short runs on a shared
host, useful for checking the profiling path. Use the separate p95
step-plus-snapshot metric for latency decisions.

| Case | Node CPU | Node SwiftShader | Chromium CPU | Chromium SwiftShader |
| --- | ---: | ---: | ---: | ---: |
| N-body | 0.460 | 6.809 | 0.350 | 3.425 |
| Boris | 7.010 | 0.586 | 5.500 | 0.925 |
| Gentle PBF bottle, 45 particles | 3.401 | 28.486 | 0.975 | 13.300 |
| SPH in a box | 0.351 | 2.045 | 0.300 | 1.625 |
| Incompressible flow | 1.617 | 49.187 | 0.300 | 48.175 |
| APIC | 0.959 | 9.846 | 1.050 | 8.350 |
| D2Q9 | 0.074 | 0.410 | 0.100 | 1.525 |
| D3Q19 | 0.754 | 0.463 | 1.200 | 2.650 |
| Shallow water | 0.309 | 0.672 | 0.400 | 2.225 |
| Compressible Euler | 0.093 | 0.580 | 0.125 | 1.775 |
| Spring chain | 0.016 | 0.646 | 0.025 | 1.175 |
| Hinged rotors | 4.545 | 0.858 | 5.700 | 3.675 |
| Cloth | 0.604 | 1.371 | 0.950 | 2.625 |

For the gentle bottle the scalar C/Wasm medians were 1.296 and 0.350 ms
per tick. Its p95 with a full snapshot was 1.933 and 1.100 ms respectively.
In these two runs the default interactive policy selected the C/Wasm
bottle and JavaScript for the other twelve cases. In the separate
llvmpipe run JavaScript won the gentle bottle case. The fast throw
selected C/Wasm in all three runs. Software adapters remain available for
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
| PBF | 120.80 | 327.05 | 0.6568527 | 0.6568530 |
| SPH | 365.48 | 688.90 | 0.6562580 | 0.6563091 |
| DFSPH | 384.89 | 727.74 | 0.6568558 | Unavailable |

All three passed the [invariant and geometry checks](gpu-bottle.md#checks).
The largest in-flight centre-of-mass component error was below 1.81 µm.
The largest required displacement to restore cavity clearance was below
0.031 µm. All three ran well outside the 60 Hz budget on SwiftShader.

### Launch sensitivity

At frame 30 the largest individual particle coordinate difference between
CPU and WebGPU was 60.86 mm for PBF and 35.95 mm for SPH. Both exceed
the [selection tolerances](gpu-parity.md). The first impact times still
agreed to within 0.4 µs and 52 µs respectively for this launch.

To separate sensitivity to initial conditions from implementation
differences, `flight` repeats the same 152-particle PBF throw entirely
in double precision. Changing the starting z spin from 25 rad/s by
−10⁻⁷ and +10⁻⁷ rad/s moved individual particle coordinates by up to
30.66 and 10.13 mm at frame 30. The first impact times shifted by
+1.72 and −0.21 µs. This test measures two small perturbations. It
does not bound trajectory error or predict whether the bottle will land
upright. Keep the particle check enabled for applications that depend
on individual trajectories.
