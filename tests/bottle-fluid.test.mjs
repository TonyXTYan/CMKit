import test from 'node:test';
import assert from 'node:assert/strict';
import { createFluid } from '../js/particle-kernel.js';

const h = 0.006, dt = 0.0001; // metres, seconds
const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

function particles(rows) {
  const column = i => Float64Array.from(rows, row => row[i] ?? 0);
  return { x: column(0), y: column(1), vx: column(2), vy: column(3) };
}

test('free surfaces and empty or isolated fluid need no external pressure', () => {
  for (const n of [0, 1, 25]) {
    const p = particles(Array.from({ length: n }, (_, i) => [i % 5 * h, Math.floor(i / 5) * h, 1, -2]));
    createFluid(n, h, 5 * h, 5 * h)(p, dt);
    for (let i = 0; i < n; i++) {
      near(p.vx[i], 1);
      near(p.vy[i], -2);
    }
  }
});

test('radial viscosity slows closing particles without tangential drag or attraction', () => {
  const p = particles([[0, 0, 1, 3], [h, 0, -1, -1]]);
  const kick = createFluid(2, h, 2 * h, h);
  kick(p, dt);
  // At r = h, W = 3/16, −W′ = 5/(8h), μ = −2/1.01 m/s.
  // Each density (1 + 3/16) is below the rest sum, hence zero pressure.
  const loss = dt * 5 / (8 * h) * (0.25 * 6 * 2 / 1.01) / (1 + 3 / 16);
  near(p.vx[0], 1 - loss);
  near(p.vx[1], -1 + loss);
  assert.deepEqual([...p.vy], [3, -1]);
  p.vx.set([-1, 1]);
  kick(p, dt);
  assert.deepEqual([...p.vx], [-1, 1]);
});

// Independent pressure check: sum all pairs and differentiate the compression
// energy numerically. Integrating P/ρ² from ρ₀ gives c²(log s + 1/s − 1), s=ρ/ρ₀.
function energy({ x, y }) {
  const w = r => r < 2 * h ? (1 - r / (2 * h)) ** 4 * (1 + 2 * r / h) : 0;
  const rest = w(0) + 4 * w(h) + 4 * w(Math.SQRT2 * h);
  let total = 0;
  for (let i = 0; i < x.length; i++) {
    let rho = 0;
    for (let j = 0; j < x.length; j++) rho += w(Math.hypot(x[i] - x[j], y[i] - y[j]));
    if (rho > rest) total += 36 * (Math.log(rho / rest) + rest / rho - 1);
  }
  return total;
}

test('pressure is the negative gradient of compression energy in a rotated, translated patch', () => {
  const n = 16;
  const p = particles(Array.from({ length: n }, (_, i) => {
    const a = (i % 4 + 0.05 * Math.sin(i)) * 0.8 * h;
    const b = Math.floor(i / 4) * 0.8 * h;
    return [1.5 + 0.6 * a - 0.8 * b, -2 + 0.8 * a + 0.6 * b];
  }));
  const before = structuredClone(p);
  createFluid(n, h, 4 * h, 4 * h)(p, dt);
  assert.deepEqual(p.x, before.x);
  assert.deepEqual(p.y, before.y);
  assert.ok(energy(p) > 0);
  const eps = 1e-5 * h;
  for (const [position, velocity] of [[p.x, p.vx], [p.y, p.vy]]) {
    for (let i = 0; i < n; i++) {
      const original = position[i];
      position[i] = original + eps;
      const plus = energy(p);
      position[i] = original - eps;
      const minus = energy(p);
      position[i] = original;
      near(velocity[i], -dt * (plus - minus) / (2 * eps), 1e-8);
    }
  }
});

test('a dense patch retains every pair when the neighbour cache grows', () => {
  // All 32·31/2 pairs are inside the support, exceeding the initial 12·32 entries.
  const n = 32;
  const p = particles(Array.from({ length: n }, (_, i) => [i * h / n, 0]));
  createFluid(n, h, h, h)(p, dt);
  const eps = 1e-5 * h;
  p.x[0] = eps;
  const plus = energy(p);
  p.x[0] = -eps;
  const minus = energy(p);
  near(p.vx[0], -dt * (plus - minus) / (2 * eps), 1e-8);
  near(p.vx[n - 1], -p.vx[0]);
});

test('internal impulses conserve both linear and angular momentum across repeated kicks', () => {
  const n = 50;
  const p = particles(Array.from({ length: n }, (_, i) =>
    [i % 5 * 0.8 * h, Math.floor(i / 5) * 0.9 * h, Math.cos(i), Math.sin(i)]));
  const total = () => {
    let x = 0, y = 0, angular = 0;
    for (let i = 0; i < n; i++) {
      x += p.vx[i];
      y += p.vy[i];
      angular += p.x[i] * p.vy[i] - p.y[i] * p.vx[i];
    }
    return [x, y, angular];
  };
  const initial = total();
  const kick = createFluid(n, h, 5 * h, 10 * h);
  for (let step = 0; step < 20; step++) {
    kick(p, dt);
    for (let i = 0; i < n; i++) {
      p.x[i] += dt * p.vx[i];
      p.y[i] += dt * p.vy[i];
    }
    total().forEach((value, i) => near(value, initial[i]));
  }
});

test('invalid geometry, state or step is refused', () => {
  assert.throws(() => createFluid(-1, h, h, h), RangeError);
  assert.throws(() => createFluid(1, 0, h, h), RangeError);
  assert.throws(() => createFluid(1, h, h, Infinity), RangeError);
  const kick = createFluid(2, h, 2 * h, h);
  const p = particles([[0, 0], [h, 0]]);
  assert.throws(() => kick(p, -1), RangeError);
  assert.throws(() => kick(particles([]), dt), RangeError);
  p.x[1] = NaN;
  assert.throws(() => kick(p, dt), RangeError);
});
