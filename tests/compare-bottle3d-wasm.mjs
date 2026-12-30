// Optional parity check. Compile tests/bottle3d-fluid.c as described in the guide.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBottleFlip3D } from '@tonyxtyan/cmkit/bottle3d';
import { createFluid3D } from '../js/particle-kernel.js';
import { createWasmFluid3D } from '../js/bottle3d-wasm.js';

if (process.argv.length !== 3) {
  console.error('Usage: node tests/compare-bottle3d-wasm.mjs <bottle3d-fluid.wasm>');
  process.exit(1);
}
const compiled = new WebAssembly.Module(readFileSync(process.argv[2]));
const wasm = createWasmFluid3D(compiled);
const axes = ['x', 'y', 'z'];

// Compress and perturb a cubic lattice, with both separating and approaching pairs.
// A distant first particle also exercises the merging of far-away grid cells.
function lattice(n, h, outlier) {
  const side = Math.ceil(Math.cbrt(n));
  const p = {};
  for (const [k, axis] of axes.entries()) {
    p[axis] = Float64Array.from({ length: n }, (_, i) => h *
      (0.86 * (Math.floor(i / side ** k) % side) + 0.05 * Math.sin(i * 13 + k)));
    p['v' + axis] = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 7 + k));
    if (outlier) p[axis][0] = -100 * h;
  }
  return p;
}

for (const method of ['sph', 'pbf']) {
  let error = 0;
  for (const [n, h, outlier] of [[0, 0.01], [1, 0.01], [63, 0.013, true], [343, 0.008], [2048, 0.005]]) {
    const jsKick = createFluid3D(n, h, method), wasmKick = wasm(n, h, method);
    const a = lattice(n, h, outlier), b = structuredClone(a);
    for (let step = 0; step < 5; step++) {
      const dt = method === 'pbf' && step % 2 ? h / 12 : h / 64;
      jsKick(a, dt);
      wasmKick(b, dt);
      for (const axis of axes) {
        const v = 'v' + axis;
        for (let i = 0; i < n; i++) {
          assert.equal(b[axis][i], a[axis][i]);
          error = Math.max(error, Math.abs(a[v][i] - b[v][i]));
          a[axis][i] += a[v][i] * dt;
          b[axis][i] = a[axis][i]; // Compare both kicks at identical positions.
        }
      }
      assert.ok(error <= 1e-12, `Velocity disagreement at n=${n}, step=${step}: ${error} m/s`);
    }
  }
  console.log(`Maximum absolute ${method} velocity difference between JavaScript and WebAssembly: ${error} m/s`);
}
assert.throws(() => wasm(2049, 0.01), RangeError);
assert.throws(() => wasm(3, 0.01)(lattice(2, 0.01), 1e-4), RangeError);
assert.throws(() => wasm(3, 0.01, 'unknown'), RangeError);

// Also run the whole coupled trajectory, without copying positions between
// solvers. The documented build disables multiply-add contraction.
for (const columns of [6,7]) for (const method of ['sph', 'pbf']) {
  const js = createBottleFlip3D({ columns, method });
  const compiledSim = createBottleFlip3D({ columns, method, wasm: compiled });
  const count = js.snapshot().particles.x.length;
  if (columns === 7) assert.equal(count,152);
  assert.deepEqual(compiledSim.snapshot(),js.snapshot());
  for (let i = 0; i < 120; i++) {
    js.step();
    compiledSim.step();
    assert.deepEqual(compiledSim.snapshot(), js.snapshot());
  }
  console.log(method, count, 'particles matched over 120 coupled frames');
}
