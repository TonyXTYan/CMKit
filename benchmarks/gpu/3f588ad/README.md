# CMKit GPU measurements, 30 December 2026

[Source revision](https://github.com/TonyXTYan/CMKit/tree/3f588ad17543313969019d9ed543ab953853257b) · [Draft #16](https://github.com/TonyXTYan/CMKit/pull/16) · [Methods and results](https://github.com/TonyXTYan/CMKit/blob/3f588ad17543313969019d9ed543ab953853257b/docs/gpu-results.md) · [Reproduction commands](https://github.com/TonyXTYan/CMKit/blob/3f588ad17543313969019d9ed543ab953853257b/docs/gpu-profile.md)

Start with [profiles.csv](profiles.csv). Each row represents a backend candidate.
The raw profiles are available for [Node with SwiftShader](node-swiftshader.json),
[Chromium with SwiftShader](chromium-swiftshader.json) and [Node with Mesa llvmpipe](node-llvmpipe.json).
Both WebGPU drivers ran in software. No run measured rendering.

All 13 standard workloads passed. The extra high-spin bottle case exceeded the
particle tolerance at tick 30 on both drivers. The selector excluded that candidate.
The profile uses 45 particles for the bottle. The separate frame and flight tests use 152.

| Files | Contents |
| --- | --- |
| `*-frames-*` | JavaScript and scalar or SIMD C/Wasm. Times include snapshots. Browser callback rates include scheduling. |
| [SwiftShader flight](flight-swiftshader.log) and [llvmpipe flight](flight-llvmpipe.log) | 72-frame SPH, PBF and DFSPH throws, first impact, conservation, clearance and CPU launch sensitivity. |
| `validation-*` | 24 device checks per environment. Some ran concurrently, so use the separate profiles for timing. Chromium used browser equivalents for Node assertions. |
| `wasm-*`, `node-tests.log`, `package-exports.log` | Coupled snapshot comparisons, host tests and package imports. |
| [Earlier kernel benchmarks](primitives-37984e3.log) | Scan, gravity, neighbours and contact timings from [37984e3](https://github.com/TonyXTYan/CMKit/commit/37984e3). |
