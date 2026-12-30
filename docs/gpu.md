# GPU compute for CMKit

CMKit has 13 [time-stepping backends](gpu-selection.md), plus contact
queries, pressure projection and parallel primitives. Use the CPU entry
points without installing dependencies. For WebGPU pass a device to the
factory. No solver requires drawing or an application page.

1. Shared WebGPU runtime, buffer ownership, reductions, prefix sums, sorting and benchmarks
2. N-body gravity, particle integration, spatial hashing and neighbour queries
3. SPH, PBF and DFSPH with moving walls and bottle coupling
4. Grid pressure projection, multigrid, Navier–Stokes and PIC/FLIP/APIC
5. 2D and 3D lattice Boltzmann, shallow water and compressible Euler
6. Parallel collision detection, rigid-body constraints, chains and deformable systems
7. Automatic backend selection, adapter profiling and numerical parity tests

The guides give equations, assumptions, units and numerical checks.
[Measurements](gpu-results.md) separate simulation from readback and
identify software adapters. The [benchmark archive](https://github.com/TonyXTYan/CMKit/blob/b84245cf4018148c285a6807ad16a85ea4b40a4b/benchmarks/gpu/3f588ad/README.md)
includes raw profiles and validation logs.
Measure on the target device before drawing
conclusions about hardware performance or frame rates.

## I. Device resources and parallel operations

Import from `@tonyxtyan/cmkit/gpu` or the package root. In a secure browser context
the caller can obtain a device with `await (await navigator.gpu.requestAdapter()).requestDevice()`
after checking for WebGPU and an available adapter. CMKit does no work on import.

- [Exclusive prefix sums and floating-point reductions](gpu-scan.md)
- [Stable unsigned key and payload sorting](gpu-sort.md)
- [Timing and adapter identification](gpu-timing.md)

`createGPUContext(device)` groups storage buffers and compute pipelines for a
simulation. Allocate with `ctx.buffer(viewOrByteCount, label)`. A view uploads
the initial data. A byte count allocates zeroed storage. Sizes and offsets
must be multiples of four. Use `ctx.write(buffer, view, byteOffset = 0)` for
later uploads. Queue writes precede all commands submitted afterwards,
including ones already recorded into an open encoder.
To clear storage between two passes, record `ctx.clear(encoder, buffer)`.

`await ctx.kernel(wgsl, label, entryPoint = 'main')` compiles a compute pipeline
with consecutive buffer bindings starting at zero in group zero. Call the
result with `(encoder, buffers, xGroups, yGroups = 1, zGroups = 1)` to record a pass.
Each distinct shader and entry point is cached per context. Reuse buffers
and pipelines across steps. Pass an encoder from `ctx.encoder()` and submit it
once with `ctx.submit(encoder)`. Submission queues work. For completion await
`device.queue.onSubmittedWorkDone()` or read back the required data.

`await ctx.read(buffer, Type = Float32Array, count, byteOffset = 0)` returns a
copy of the specified elements, by default to the end of the buffer. The
context pools staging buffers by read size. Use fixed sizes in repeated reads.
After awaiting outstanding reads, release the whole context with
`ctx.destroy()` in a `finally` block. The caller handles device loss and
uncaptured WebGPU errors and retains ownership of the device. Discard affected
simulations after a device error.

### Running checks

Run `npm test` without a GPU. The optional [device suite](../tests/run-gpu.mjs)
uses a WebGPU runtime supplied separately. For Node with Dawn, for example,

```sh
runtime=$(mktemp -d)
npm install --prefix "$runtime" --no-audit --no-fund webgpu
node tests/run-gpu.mjs "$runtime/node_modules/webgpu/index.js"
node tests/run-gpu.mjs "$runtime/node_modules/webgpu/index.js" I benchmark
```

Use `-` in place of a module path for built-in WebGPU. Select phases with
Roman numerals, or omit them to run all checks. Timing is opt-in. The suite
reports adapter details and fails on uncaptured WebGPU errors. The development
checks used Dawn and SwiftShader, a software adapter.

## II. Particles

- [Tiled direct gravity and velocity Verlet](gpu-nbody.md)
- [Spatial hashing and radius queries](gpu-neighbours.md)

For independent charged particles use the [time-centred Boris step](rigid.md#the-boris-step).
Provide non-empty matching arrays of three-component positions `q` and velocities
`v` in metres and m/s, a signed nonzero step `dt` in seconds and a signed
`chargeToMass` in C/kg, either one number or one per particle. Uniform
`electric` (V/m) and `magnetic` (T) fields default to zero.

```js
import { createCPUBoris, createWebGPUBoris } from '@tonyxtyan/cmkit/gpu';

async function cyclotron(device) {
  const options = { q: [[0,0,0]], v: [[1,0,0]], chargeToMass: 1,
    dt: 1/128, magnetic: [0,0,1] };
  const sim = device ? await createWebGPUBoris(device, options) : createCPUBoris(options);
  try {
    await sim.step(128);
    return await sim.snapshot(); // q, v and time in seconds
  } finally {
    sim.destroy?.();
  }
}
```

One invocation advances one particle through up to 256 steps in registers.
Only a four-byte error flag returns per batch. These nonrelativistic
particles exert no forces on one another. Use normal, finite single-precision
values or zero. Keep positions, velocities, step size and each component of
the field times half the charge-to-mass step within 10¹⁶ in absolute value
to leave room for intermediate products. The [device check](../tests/validate-gpu-boris.mjs)
compares 257 particles after up to 514 steps with double precision to
10⁻⁴ per component. It checks speed conservation in a magnetic field to
10⁻⁵ m/s and the exact constant-acceleration position to 10⁻⁴ m.

The optional `benchmark` command also tests [a translating ring of equal masses](../tests/benchmark-gpu-nbody.mjs)
and [cubic lattices](../tests/benchmark-gpu-neighbours.mjs). For a softened
unit ring at angle θ from a reference particle, the squared chord is
d² = 4 sin²(θ/2) and its inward radial component is d²/2. Summing the
radial attractions gives the angular speed squared for a circular orbit.
The benchmark checks 44 snapshots per backend through 198 ticks of 0.001 s
at 8, 129 and 512 bodies. The cubic test checks every neighbour index on
5³, 10³ and 17³ sites against the six face directions, removing neighbours
beyond the boundary. It times a fresh search each tick and includes a
four-byte error check per batch.

Ring timings in milliseconds on a shared Linux x64 AMD EPYC 9V74 with
Node 24.22.3, Dawn (webgpu 0.6.2) and **SwiftShader 5.0.0 in software**.
Each column gives the median of that statistic across three runs.
The batched column is per tick for batches of eight.

| Bodies | Backend | Batched p50 | Snapshot p50 | Step + snapshot p50 | Step + snapshot p95 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 8 | CPU | 0.007 | 0.016 | 0.021 | 0.058 |
| 8 | SwiftShader | 0.921 | 0.307 | 1.133 | 2.515 |
| 129 | CPU | 0.100 | 0.146 | 0.328 | 0.676 |
| 129 | SwiftShader | 2.329 | 0.511 | 3.356 | 8.511 |
| 512 | CPU | 1.461 | 0.942 | 3.352 | 11.060 |
| 512 | SwiftShader | 10.851 | 1.441 | 10.187 | 30.795 |

The largest position and velocity component errors were 1.43 × 10⁻⁸ m and
5.60 × 10⁻⁹ m/s on CPU and 8.25 × 10⁻⁷ m and 4.04 × 10⁻⁶ m/s on SwiftShader.
Use the CPU here. Measure again on a physical adapter before choosing a
backend for a different machine.

## III. Free surfaces and moving walls

- [Prescribed walls in two and three dimensions](gpu-particle.md)
- [Wendland kernels, SPH, PBF and DFSPH](gpu-particle-kernel.md)
- [Two-way coupling to a rotating bottle](gpu-bottle.md) and its [wall geometry](gpu-cavity.md)

Run the device suite with `III` for short numerical comparisons and
`flight` to simulate complete throws with each particle method.

## IV. Pressure and particle–grid transfer

- [Pressure projection](gpu-projection.md) and [multigrid](gpu-multigrid.md)
- [Incompressible Navier–Stokes and dye](gpu-flow2d.md)
- [PIC, FLIP and APIC](gpu-hybrid.md)

Both time integrators use the same staggered face layout. Check the
reported divergence and repeat at a smaller tick size or with a larger
projection budget when assessing a result.

## V. Lattices and conservation laws

- [D2Q9 with one or two relaxation times, inlet, outlet and obstacle force](gpu-lattice2d.md)
- [D3Q19 with optional Smagorinsky viscosity](lattice3d.md)
- [Shallow water with a bed, friction and wetting or drying](gpu-shallow.md)
- [Compressible ideal gas in one to three dimensions](gpu-euler.md)

The lattice solvers take ticks in lattice units. Give the two finite-volume
solvers a fixed `dt` in seconds. Reduce it if the Courant check fails.
All four keep their state on the device between calls. Run `V` to check
the four backends, or `lattice` to time D3Q19 against the CPU.

## VI. Contact and constrained motion

- [Continuous collision queries and earliest contact](gpu-contacts.md)
- [Rigid motion, ball joints and hinges](gpu-rigid.md)
- [Fixed-end spring chains](gpu-chain.md)
- [Deformable networks, cloth and tetrahedra](gpu-deformable.md)

Rigid and deformable constraints share a greedy colouring of the input
rows. Within each colour the participating body sets are disjoint, so
each constraint can update its bodies without conflicting writes.
Apply colours in sequence and check residuals as the iteration budget
changes. The order can affect convergence. The CPU and GPU use the same
order. Use `VI` to check these four families on a device.

## VII. Selection and validation

Use [`createSimulation`](gpu-selection.md) for automatic or explicit
selection among JavaScript, WebGPU and, for the 3D bottle, C/Wasm.
The default uses JavaScript without calibration if no accelerator is
supplied. A recognised software adapter is excluded from automatic
selection unless explicitly enabled.

- [Time units and shared fluid controls](gpu-fluid-backends.md)
- [Snapshot fields and error tolerances](gpu-parity.md)
- [Profiling in Node and headless Chromium](gpu-profile.md)
- [Measurements and limits](gpu-results.md)

The device suite's `VII` checks all 13 time-stepping families, including
negative controls that deliberately expose binary32 rounding at the
start or later in a run. Both controls must disqualify the candidate.
