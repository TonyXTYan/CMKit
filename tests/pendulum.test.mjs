import assert from 'node:assert/strict';
import test from 'node:test';
import {
  numericalPeriod, pendulumAcceleration, pendulumStep, smallAnglePeriod, specificEnergy,
} from '../js/cmkit.js';

const relative = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual / expected - 1) <= tolerance, `${actual} differs from ${expected}`);

test('restoring torque and energy per unit mass, measured from the bottom', () => {
  for (const sign of [1, -1]) {
    const angle = sign * Math.PI / 2;
    assert.equal(pendulumAcceleration(angle, 2, 3), -sign * 1.5);
    // At the horizontal, height = 2 m and speed = 8 m/s.
    relative(specificEnergy({ angle, angularVelocity: -4 }, 2, 3), 32 + 6, 1e-15);
  }
  // At tiny angles the potential is gL θ²/2 to double precision.
  relative(specificEnergy({ angle: 1e-10, angularVelocity: 0 }, 2, 3), 3e-20, 1e-15);
  // Neither g sin θ nor g/L alone need be representable, even if the acceleration is.
  relative(pendulumAcceleration(1e-200, 1e-200, 1e-200), -1e-200, 1e-15);
  relative(pendulumAcceleration(1e-200, 1e-200, 1e200), -1e200, 1e-15);
});

test('stepping forwards and backwards follows the exact separatrix trajectory', () => {
  // For g/L = 4, θ(t) = 2 atan(sinh(2t)) has θ′ = 4/cosh(2t) and θ″ = −4 sin θ.
  const initial = Object.freeze({ angle: 0, angularVelocity: 4 });
  assert.deepEqual(pendulumStep(initial, 0, 2, 8), initial);
  for (const sign of [1, -1]) {
    let state = initial;
    for (let i = 0; i < 50; i++) state = pendulumStep(state, sign * 0.01, 2, 8);
    relative(state.angle, 2 * Math.atan(Math.sinh(sign)), 2e-9);
    relative(state.angularVelocity, 4 / Math.cosh(sign), 2e-9);
  }
});

test('specific energy stays within 1e-9 over twenty small-angle periods', () => {
  const length = 0.9, gravity = 9.81;
  let state = { angle: 1.4, angularVelocity: -0.2 };
  const energy = specificEnergy(state, length, gravity);
  const dt = smallAnglePeriod(length, gravity) / 512;
  for (let i = 0; i < 20 * 512; i++) {
    state = pendulumStep(state, dt, length, gravity);
    relative(specificEnergy(state, length, gravity), energy, 1e-9);
  }
});

test('the zero-amplitude limit has angular frequency √(g/L)', () => {
  relative(smallAnglePeriod(2, 8), Math.PI, 1e-15);
  relative(numericalPeriod(0, 2, 8), Math.PI, 1e-15);
  relative(numericalPeriod(1e-100, 2, 8), Math.PI, 1e-15);
  relative(smallAnglePeriod(1e200, 1e-200), 2 * Math.PI * 1e200, 1e-15);
});

// Independent midpoint quadrature. Energy conservation gives θ′² = 2(g/L)(cos θ − cos A).
// Putting sin(θ/2) = sin(A/2) sin u removes the singularity at the turning point.
function periodFromEnergy(A, length, gravity) {
  const n = 2048, h = Math.PI / (2 * n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) * h;
    sum += 1 / Math.hypot(Math.cos(u), Math.cos(A / 2) * Math.sin(u));
  }
  return 4 * Math.sqrt(length / gravity) * h * sum;
}

test('the first crossing predicts the period from the energy integral for either release direction', () => {
  for (const A of [0.01, 1, Math.PI / 2, 179 * Math.PI / 180]) {
    const reference = periodFromEnergy(A, 0.8, 9.81);
    for (const sign of [1, -1]) relative(numericalPeriod(sign * A, 0.8, 9.81), reference, 2e-11);
  }
});

test('halving the step reduces period error by about 2⁴', () => {
  const A = Math.PI / 2;
  const reference = periodFromEnergy(A, 1, 1);
  const error = n => Math.abs(numericalPeriod(A, 1, 1, n) - reference);
  relative(error(64) / error(128), 16, 0.1);
  relative(error(128) / error(256), 16, 0.1);
});

test('the closest representable release below π still swings through the bottom', () => {
  const A = Math.PI - 2 * Number.EPSILON;
  // DLMF 19.12.1 gives K = log(4/k′) + O(k′² log(4/k′)) for k′ = cos(A/2) near zero.
  relative(numericalPeriod(A, 1, 1), 4 * Math.log(4 / Math.cos(A / 2)), 2e-11);
});

test('rejects invalid states, scales, amplitudes, step counts and overflow', () => {
  const state = { angle: 0.5, angularVelocity: 1 };
  for (const x of [NaN, Infinity, '1', undefined]) {
    assert.throws(() => pendulumAcceleration(x, 1, 1), RangeError);
    assert.throws(() => specificEnergy({ ...state, angularVelocity: x }, 1, 1), RangeError);
    assert.throws(() => pendulumStep({ ...state, angle: x }, 0.1, 1, 1), RangeError);
    assert.throws(() => pendulumStep(state, x, 1, 1), RangeError);
    assert.throws(() => numericalPeriod(x, 1, 1), RangeError);
  }
  for (const x of [0, -1, Infinity, NaN, '1']) {
    assert.throws(() => smallAnglePeriod(x, 1), RangeError);
    assert.throws(() => numericalPeriod(0, 1, x), RangeError);
  }
  for (const x of [-Math.PI, Math.PI, 4]) assert.throws(() => numericalPeriod(x, 1, 1), RangeError);
  for (const n of [15, 63.5, 2 ** 20 + 1, Infinity, NaN]) {
    assert.throws(() => numericalPeriod(1, 1, 1, n), RangeError);
  }
  assert.throws(() => specificEnergy(state, 1e200, 1), RangeError);
  assert.throws(() => smallAnglePeriod(1e308, 1e-308), RangeError);
});
