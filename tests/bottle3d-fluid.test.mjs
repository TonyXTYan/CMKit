import assert from 'node:assert/strict';
import test from 'node:test';
import { createFluid3D } from '../js/particle-kernel.js';

const h = 0.01; // metres
const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

function particles(rows) {
  const col = i => Float64Array.from(rows, row => row[i] ?? 0);
  return { x: col(0), y: col(1), z: col(2), vx: col(3), vy: col(4), vz: col(5) };
}

function octahedron(d, speed = 0) {
  return particles([[0, 0, 0], [d, 0, 0, -speed], [-d, 0, 0, speed],
    [0, d, 0, 0, -speed], [0, -d, 0, 0, speed], [0, 0, d, 0, 0, -speed], [0, 0, -d, 0, 0, speed]]);
}

function totals({ x, y, z, vx, vy, vz }) {
  let px = 0, py = 0, pz = 0, lx = 0, ly = 0, lz = 0, energy = 0;
  for (let i = 0; i < x.length; i++) {
    px += vx[i];
    py += vy[i];
    pz += vz[i];
    lx += y[i] * vz[i] - z[i] * vy[i];
    ly += z[i] * vx[i] - x[i] * vz[i];
    lz += x[i] * vy[i] - y[i] * vx[i];
    energy += (vx[i] ** 2 + vy[i] ** 2 + vz[i] ** 2) / 2;
  }
  return { momentum: [px, py, pz, lx, ly, lz], energy };
}

for (const method of ['sph', 'pbf']) {
  test(`${method} leaves a cubic lattice and its free surfaces at rest`, () => {
    for (const n of [0, 1, 27]) {
      const p = particles(Array.from({ length: n }, (_, i) =>
        [i % 3 * h, Math.floor(i / 3) % 3 * h, Math.floor(i / 9) * h]));
      createFluid3D(n, h, method)(p, 0.0003);
      near(totals(p).energy, 0, 1e-24);
    }
  });

  test(`${method} matches the single active density constraint of an octahedron`, () => {
    const d = 0.9 * h, dt = 0.0003;
    const p = octahedron(d);
    // Central density 2.537305 exceeds the cubic lattice sum 2.47460…
    // Each vertex has only 1 + W(d) + 4W(√2 d) + W(2d) < 1.6.
    const rho = 2.537305, rest = 2.4746008388768064;
    const slope = 5 * d * (1 - d / (2 * h)) ** 3 / (h * h);
    // For PBF the central gradient vanishes by symmetry. Six vertex
    // gradients contribute to the scalar equation. Two relaxed sweeps
    // reduce the residual by (1 − 0.35)².
    const pressure = method === 'sph' ? 36 * (rho - rest) / rho ** 2
      : (1 - 0.65 ** 2) * (rho - rest) / ((rest / 6) ** 2 + 6 * (dt * slope) ** 2);
    const speed = dt * slope * pressure;
    createFluid3D(7, h, method)(p, dt);
    for (const c of ['x', 'y', 'z']) {
      for (let i = 0; i < 7; i++) near(p['v' + c][i], speed * p[c][i] / d);
    }
  });

  test(`${method} damps only the closing component of a dilute pair`, () => {
    const dt = 0.0002;
    const p = particles([[0, 0, 0, 1, 2, 1], [0, 0, h, -2, 4, -1]]);
    const kick = createFluid3D(2, h, method);
    kick(p, dt);
    // At r=h the derivative magnitude is 5/(8h), μ=−2/1.01 and ρ=1+3/16.
    const loss = dt * 5 / (8 * h) * (0.25 * 6 * 2 / 1.01) / (1 + 3 / 16);
    near(p.vz[0], 1 - loss);
    near(p.vz[1], -1 + loss);
    assert.deepEqual([...p.vx], [1, -2]);
    assert.deepEqual([...p.vy], [2, 4]);
    p.vz.set([-1, 1]);
    kick(p, dt);
    assert.deepEqual([...p.vz], [-1, 1]);
  });

  test(`${method} conserves all six momenta in a moving patch and dissipates energy`, () => {
    const n = 64;
    const p = particles(Array.from({ length: n }, (_, i) => [
      1 + (i % 4) * h, -2 + Math.floor(i / 4) % 4 * h, 0.2 + Math.floor(i / 16) * h,
      Math.sin(i), Math.cos(2 * i), Math.sin(i * 0.7),
    ]));
    const before = totals(p);
    const kick = createFluid3D(n, h, method);
    const dt = method === 'sph' ? 0.00025 : 0.001;
    for (let step = 0; step < 20; step++) {
      kick(p, dt);
      for (let i = 0; i < n; i++) {
        p.x[i] += dt * p.vx[i];
        p.y[i] += dt * p.vy[i];
        p.z[i] += dt * p.vz[i];
      }
      const after = totals(p);
      after.momentum.forEach((v, i) => near(v, before.momentum[i]));
      assert.ok(after.energy < before.energy);
    }
  });
}

test('PBF responds to predicted compression before the current density reaches rest', () => {
  const a = octahedron(0.92 * h, 1);
  const b = structuredClone(a);
  // Initially ρ ≈ 2.449. At dt = 0.4 ms the predicted radius is about
  // 0.88 h, which activates the centre constraint. Viscosity is identical.
  createFluid3D(7, h, 'sph')(a, 0.0004);
  createFluid3D(7, h, 'pbf')(b, 0.0004);
  assert.ok(b.vx[1] > a.vx[1]);
  for (const c of ['x', 'y', 'z']) assert.deepEqual(a[c], b[c]);
});

test('SPH retains all interactions when clusters overfill the initial pair cache', () => {
  const n = 64, dt = 0.0001;
  // Two coincident groups a spacing apart. Each particle sees 32 weights
  // of one and 32 of 3/16. Only the opposite group has nonzero gradients.
  const p = particles(Array.from({ length: n }, (_, i) => [0, 0, i < 32 ? 0 : h]));
  const rho = 32 * (1 + 3 / 16);
  const pressure = 36 * (rho - 2.4746008388768064) / rho ** 2;
  const speed = dt * 32 * (5 / (8 * h)) * 2 * pressure;
  createFluid3D(n, h, 'sph')(p, dt);
  for (let i = 0; i < n; i++) near(p.vz[i], i < 32 ? -speed : speed);
});

test('invalid geometry, method, state or time is refused', () => {
  assert.throws(() => createFluid3D(2049, h, 'sph'), RangeError);
  assert.throws(() => createFluid3D(2, 0, 'pbf'), RangeError);
  assert.throws(() => createFluid3D(2, h, 'unknown'), RangeError);
  const kick = createFluid3D(7, h, 'pbf');
  assert.throws(() => kick(particles([]), 0.001), RangeError);
  const p = octahedron(h);
  assert.throws(() => kick(p, -1), RangeError);
  p.z[6] = NaN;
  assert.throws(() => kick(p, 0.001), RangeError);
});
