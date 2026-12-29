import assert from 'node:assert/strict';
import test from 'node:test';
import { circularSpeed, escapeSpeed, orbitInvariants, orbitStep } from '../js/cmkit.js';

const initial = [1, 0, 0, 0.8];
const near = (actual, target, tol = 1e-14) =>
  assert.ok(Math.abs(actual - target) <= tol, `${actual} differs from ${target}`);

test('circular and escape speeds distinguish conics, including clockwise motion', () => {
  near(circularSpeed(2, 8), 2);
  near(escapeSpeed(2, 8), Math.sqrt(8));
  const circle = orbitInvariants([0, 2, 2, 0], 8);
  assert.equal(circle.kind, 'circular');
  near(circle.energy, -2);
  near(circle.angularMomentum, -4);
  near(circle.eccentricity, 0);
  const escape = Math.sqrt(8);
  for (const [v, kind] of [
    [0, 'radial'], [escape - 1e-8, 'elliptic'], [escape, 'parabolic'], [escape + 1e-8, 'hyperbolic'],
  ]) {
    assert.equal(orbitInvariants([2, 0, 0, v], 8).kind, kind);
  }
});

test('the reversible kick, drift and kick leave the input untouched', () => {
  const after = orbitStep(initial, 0.1, 1);
  // The first half kick sets vx = −0.05. Drift at that speed for 0.1 s.
  near(after[0], 0.995);
  near(after[1], 0.08);
  assert.deepEqual(initial, [1, 0, 0, 0.8]);
  orbitStep(after, -0.1, 1).forEach((value, i) => near(value, initial[i]));
  // Doubling lengths and scaling mu by 2³ doubles all coordinates and velocities.
  orbitStep([2, 0, 0, 1.6], 0.1, 8).forEach((value, i) => near(value, 2 * after[i]));
});

test('a quarter circle approaches (0, 1) with second-order accuracy', () => {
  function error(n) {
    let s = [1, 0, 0, 1];
    for (let i = 0; i < n; i++) s = orbitStep(s, Math.PI / (2 * n), 1);
    return Math.hypot(s[0], s[1] - 1);
  }
  const fine = error(64);
  assert.ok(fine < 2e-4);
  near(error(32) / fine, 4, 0.05);
});

test('angular momentum is conserved and energy error stays small on an ellipse', () => {
  let s = initial;
  near(orbitInvariants(s, 1).eccentricity, 0.36);
  for (let i = 0; i < 2000; i++) {
    s = orbitStep(s, 0.005, 1);
    const { energy, angularMomentum } = orbitInvariants(s, 1);
    near(angularMomentum, 0.8, 1e-12);
    near(energy, -0.68, 4e-5);
  }
});

test('bad data, singular configurations and radial steps through the origin are refused', () => {
  for (const s of [[1, 0, 0], [1, 0, , 1], [0, 0, 1, 0], [1, 0, NaN, 0]]) {
    assert.throws(() => orbitInvariants(s, 1), RangeError);
    assert.throws(() => orbitStep(s, 1, 1), RangeError);
  }
  for (const x of [0, -1, NaN, Infinity]) {
    assert.throws(() => circularSpeed(x, 1), RangeError);
    assert.throws(() => escapeSpeed(1, x), RangeError);
    assert.throws(() => orbitStep(initial, 1, x), RangeError);
  }
  assert.throws(() => orbitStep(initial, Infinity, 1), RangeError);
  assert.throws(() => orbitStep([1, 0, -0.5, 0], 1, 1), RangeError);
  assert.throws(() => orbitStep([1, 0, 0, 0], 2, 1), RangeError);
});
