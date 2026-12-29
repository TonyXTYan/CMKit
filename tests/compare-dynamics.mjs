import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { doublePendulumStep, orbitStep } from '../js/cmkit.js';

if (process.argv.length !== 3) {
  console.error('Usage: node tests/compare-dynamics.mjs <MathKit checkout>');
  process.exit(1);
}
const { midpointStep, rk4Step } = await import(pathToFileURL(
  resolve(process.argv[2], 'js/numerical-analysis/index.js')));

const distance = (x, y) => Math.hypot(...x.map((value, i) => value - y[i]));

// Solve the symmetric inertia matrix directly by Cramer's rule, independent
// of the elimination and trigonometric rearrangement in doublePendulumStep.
const params = [1, 2, 1, 0.75, 9.81];
function pendulum(t, [a, b, u, v]) {
  const [m, n, l, r, g] = params;
  const s = Math.sin(a - b);
  const A = (m + n) * l * l, B = n * l * r * Math.cos(a - b), C = n * r * r;
  const f = -(m + n) * g * l * Math.sin(a) - n * l * r * v * v * s;
  const k = -n * g * r * Math.sin(b) + n * l * r * u * u * s;
  const det = A * C - B * B;
  return [u, v, (C * f - B * k) / det, (A * k - B * f) / det];
}

let actual = [2, 1, 0.3, -0.2], reference = actual;
let worst = 0;
const dt = 0.0025;
for (let i = 0; i < 400; i++) {
  actual = doublePendulumStep(actual, dt, params);
  reference = rk4Step(pendulum, i * dt, reference, dt);
  worst = Math.max(worst, distance(actual, reference));
}
assert.ok(worst < 1e-11, `Pendulum disagreement ${worst}`);
console.log('Maximum state difference over one second of double pendulum motion:', worst);

// Independent reference for μ = 1. At t = π/2 the unit circle reaches (0,1).
function gravity(t, [x, y, u, v]) {
  const r3 = Math.hypot(x, y) ** 3;
  return [u, v, -x / r3, -y / r3];
}

function error(step, count) {
  const h = Math.PI / (2 * count);
  let z = [1, 0, 0, 1];
  for (let i = 0; i < count; i++) z = step(gravity, i * h, z, h);
  return distance(z, [0, 1, -1, 0]);
}

for (const [name, step, order] of [
  ['Midpoint', midpointStep, 2], ['RK4', rk4Step, 4],
  ['Velocity Verlet', (_f, _t, z, h) => orbitStep(z, h, 1), 2],
]) {
  const fine = error(step, 128);
  const ratio = error(step, 64) / fine;
  console.log(name, 'quarter-orbit error and reduction factor:', fine, ratio);
  assert.ok(Math.abs(ratio / 2 ** order - 1) < 0.05);
  assert.ok(fine < (order === 4 ? 1e-8 : 3e-4));
}
