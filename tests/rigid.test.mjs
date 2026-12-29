import assert from 'node:assert/strict';
import test from 'node:test';
import { rigidDerivative, rigidStep, rigidInvariants, borisStep } from '../js/rigid.js';

const I = [2, 3, 4], zero = [0, 0, 0], axis = [0, 0, 1];
const distance = (x, y) => Math.hypot(...x.map((z, i) => z-y[i]));
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a-b) < tol, `${a} differs from ${b}`);

test('principal-axis equations, applied torque and body-to-world convention', () => {
  const s = [1, 2, 3, 1, 0, 0, 0];
  near(distance(rigidDerivative(s, I), [-3, 2, -0.5, 0, 0.5, 1, 1.5]), 0);
  near(distance(rigidDerivative(s, I, [6, -6, 2]).slice(0, 3), zero), 0);
  const rotated = rigidInvariants([1, 0, 0, 1, 0, 0, 1], I);
  near(distance(rotated.angularMomentum, [0, 2, 0]), 0);
  near(rigidStep([0, 0, 0, 1, 0, 0, 0], 0.5, I, [0, 0, 8])[2], 1);
});

test('normalised RK4 has fourth-order orientation accuracy for axial spin', () => {
  function error(n) {
    let s = [0, 0, 2, 1, 0, 0, 0];
    for (let i = 0; i < n; i++) s = rigidStep(s, 1/n, I);
    return distance(s.slice(3), [Math.cos(1), 0, 0, Math.sin(1)]);
  }
  const fine = error(20);
  assert.ok(fine < 6e-8);
  near(error(10)/fine, 16, 0.1);
});

test('asymmetric top conserves energy and inertial angular momentum', () => {
  let s = [0.5, 1, -0.7, 1, 0, 0, 0];
  for (let i = 0; i < 100; i++) s = rigidStep(s, 0.01, I);
  const result = rigidInvariants(s, I);
  near(result.energy, 2.73, 1e-10);
  near(distance(result.angularMomentum, [1, 3, -2.8]), 0, 3e-10);
  near(Math.hypot(...s.slice(3)), 1);
});

test('Boris preserves magnetic speed and rotates with second-order accuracy', () => {
  function error(n) {
    let z = { x: zero, v: [1, 0, 0] };
    for (let i = 0; i < n; i++) z = borisStep(z.x, z.v, 1/n, 1, zero, axis);
    near(Math.hypot(...z.v), 1);
    return distance(z.v, [Math.cos(1), -Math.sin(1), 0]);
  }
  const fine = error(20);
  assert.ok(fine < 2.1e-4);
  near(error(10)/fine, 4, 0.01);
  const s = borisStep(zero, zero, 2, -1, axis, zero);
  assert.deepEqual(s, { x: [0, 0, -2], v: [0, 0, -2] });
  const next = borisStep(s.x, s.v, 0.2, 3, axis, [2, 1, 0]);
  const back = borisStep(next.x, next.v, -0.2, 3, axis, [2, 1, 0]);
  near(distance(back.x, s.x) + distance(back.v, s.v), 0);
});

test('bad dimensions, zero orientation and invalid scales are refused', () => {
  assert.throws(() => rigidStep(Array(7).fill(0), 0.1, I), RangeError);
  assert.throws(() => rigidDerivative([1, 0, 0, 1, 0, 0, 0], [1, 1, 0]), RangeError);
  assert.throws(() => rigidInvariants([1, 1], I), RangeError);
  assert.throws(() => borisStep(zero, zero, Infinity, 1, zero, axis), RangeError);
  assert.throws(() => borisStep(zero, zero, 1, 1, zero, [1]), RangeError);
});
