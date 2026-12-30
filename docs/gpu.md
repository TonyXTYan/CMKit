# GPU compute for CMKit

Work through the following phases in order in one draft pull request. Keep simulation independent of drawing, use an explicit device and preserve the dependency-free CPU entry points.

1. Shared WebGPU runtime, buffer ownership, reductions, prefix sums, sorting and benchmarks
2. N-body gravity, particle integration, spatial hashing and neighbour queries
3. SPH, PBF and DFSPH with moving walls and bottle coupling
4. Grid pressure projection, multigrid, Navier–Stokes and PIC/FLIP/APIC
5. 2D and 3D lattice Boltzmann, shallow water and compressible Euler
6. Parallel collision detection, rigid-body constraints, chains and deformable systems
7. Automatic backend selection, adapter profiling and numerical parity tests

Check each phase against an independent solution or CPU calculation. Record limits, units and tolerances. Separate compilation, batched simulation and readback times, and identify software adapters in every performance report. Hardware speed and frame rates require measurements on the target device.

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
