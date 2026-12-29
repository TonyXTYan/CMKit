import assert from 'node:assert/strict';
import test from 'node:test';
import {
  doublePendulumDerivative as derivative, doublePendulumEnergy as energy,
  doublePendulumSensitivity as sensitivity, doublePendulumStep as step,
} from '../js/double-pendulum.js';

const p = [1, 2, 1, 0.75, 9.81];
const start = Object.freeze([2, 1, 0.3, -0.2]);
const nearby = [2 + 1e-7, 1, 0.3, -0.2];

test('at right angles the inertial coupling vanishes, but the centrifugal terms remain', () => {
  const state = [Math.PI / 2, 0, 2, -1];
  const [w1, w2, a1, a2] = derivative(state, p);
  assert.deepEqual([w1, w2], [2, -1]);
  assert.ok(Math.abs(a1 + 9.81 + 2 * 0.75 / 3) < 1e-13);
  assert.ok(Math.abs(a2 - 4 / 0.75) < 1e-13);
  // Perpendicular tangential velocities. Both masses are 1 m above their resting positions.
  assert.ok(Math.abs(energy(state, p) - (6 + 0.75 ** 2 + 3 * 9.81)) < 1e-13);
});

test('accelerations solve both coupled equations away from the axes', () => {
  const [a, b, w1, w2] = start;
  const [, , a1, a2] = derivative(start, p);
  const s = Math.sin(a - b), c = Math.cos(a - b);
  assert.ok(Math.abs(3 * (a1 + 9.81 * Math.sin(a)) + 2 * 0.75 * (a2 * c + w2 ** 2 * s)) < 1e-13);
  assert.ok(Math.abs(0.75 * a2 + 9.81 * Math.sin(b) + a1 * c - w1 ** 2 * s) < 1e-13);
});

test('RK4 preserves the rest configuration and controls energy drift on the eight-second run', () => {
  const rest = [0, 0, 0, 0];
  assert.deepEqual(step(rest, 0.1, p), rest);
  assert.equal(energy(rest, p), 0);
  const initial = energy(start, p);
  for (const [count, tolerance] of [[3200, 1e-6], [6400, 6e-8]]) {
    let x = start;
    for (let i = 0; i < count; i++) {
      x = step(x, 8 / count, p);
      assert.ok(Math.abs(energy(x, p) / initial - 1) < tolerance);
    }
  }
});

test('finite-time sensitivity is stable under step halving and depends on the release', () => {
  const coarse = sensitivity(start, nearby, 0.0025, 3200, p);
  const fine = sensitivity(start, nearby, 0.00125, 6400, p);
  assert.ok(Math.abs(coarse - fine) < 1e-6);
  assert.ok(Math.abs(fine - 1.028111) < 1e-6);
  const low = [0.1, 0.05, 0.3, -0.2];
  const shifted = [0.1 + 1e-7, 0.05, 0.3, -0.2];
  assert.ok(Math.abs(sensitivity(low, shifted, 0.0025, 3200, p)) < 0.01);
});

test('finite-time separation uses the shorter arc across the angle cut', () => {
  const x = [0, 0, 0, 0];
  const y = [-0.001, 0, 0, 0], z = [2 * Math.PI - 0.001, 0, 0, 0];
  assert.ok(Math.abs(sensitivity(x, y, 0.01, 20, p) - sensitivity(x, z, 0.01, 20, p)) < 1e-9);
  assert.throws(() => sensitivity(x, [2 * Math.PI, 0, 0, 0], 0.01, 1, p), RangeError);
});

test('refuses invalid systems, non-finite states, overflow and undefined growth rates', () => {
  for (const invalid of [[1, 1], [0, 1, 1, 1, 1], [1, 1, -1, 1, 1], [1, 1, 1, 1, Infinity]]) {
    assert.throws(() => derivative(start, invalid), RangeError);
  }
  for (const invalid of [[0], [0, NaN, 0, 0], [0, , 1, 2], [0, 0, 1e300, 0]]) {
    assert.throws(() => energy(invalid, p), RangeError);
  }
  assert.throws(() => step(start, Infinity, p), RangeError);
  assert.throws(() => sensitivity(start, start, 0.01, 1, p), RangeError);
  assert.throws(() => sensitivity(start, nearby, 0, 1, p), RangeError);
  assert.throws(() => sensitivity(start, nearby, 0.01, 0.5, p), RangeError);
});

test('mirroring commutes with a step and adjacent log growth rates combine by duration', () => {
  const mirror = x => x.map(value => -value);
  const h = 0.01;
  const reflected = step(mirror(start), h, p);
  mirror(step(start, h, p)).forEach((value, i) => assert.ok(Math.abs(value - reflected[i]) < 1e-14));
  const first = sensitivity(start, nearby, h, 1, p);
  const rest = sensitivity(step(start, h, p), step(nearby, h, p), h, 2, p);
  const total = sensitivity(start, nearby, h, 3, p);
  assert.ok(Math.abs((first + 2 * rest) / 3 - total) < 1e-12);
});
