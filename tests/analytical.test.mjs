import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticalPeriod, numericalPeriod, smallAnglePeriod } from '@tonyxtyan/cmkit/pendulum';

test('the zero-amplitude limit uses K(0) = π/2', () => {
  const period = analyticalPeriod(0, 2, 9.81, (complement) => {
    assert.equal(complement, 1);
    return Math.PI / 2;
  });
  assert.ok(Math.abs(period / smallAnglePeriod(2, 9.81) - 1) < 1e-15);
});

test('release at ±60° gives k = 1/2 and scales the quarter period by √(L/g)', () => {
  // K(1/2) from the binomial series (π/2) Σ binom(2n,n)² / 64ⁿ.
  // Each successive term is at most 1/4 of its predecessor.
  let term = Math.PI / 2;
  let sum = term;
  for (let n = 1; n <= 28; n++) {
    term *= ((2 * n - 1) / (4 * n)) ** 2;
    sum += term;
  }
  for (const sign of [-1, 1]) {
    const period = analyticalPeriod(sign * Math.PI / 3, 9, 4, (complement) => {
      assert.ok(Math.abs(complement - Math.sqrt(3) / 2) < 2e-16);
      return sum;
    });
    assert.ok(Math.abs(period / (6 * sum) - 1) < 1e-15);
    const measured = numericalPeriod(sign * Math.PI / 3, 9, 4);
    assert.ok(Math.abs(measured / period - 1) < 2e-11);
  }
});

test('a release so close to the top that sin(A/2) rounds to one still has a finite period', () => {
  const amplitude = Math.PI - 1e-10;
  assert.equal(Math.sin(amplitude / 2), 1);
  // Leading term K ~ log(4/k′), with a correction of order k′² log(4/k′).
  const period = analyticalPeriod(amplitude, 1, 1, (complement) => Math.log(4 / complement));
  // Allow for the rounding of π and the subtraction defining the release angle.
  assert.ok(Math.abs(period - 4 * Math.log(8e10)) < 1e-5);
});

test('the analytical period requires a libration, physical scales and a usable integral', () => {
  const K = () => Math.PI / 2;
  for (const angle of [Math.PI, -Math.PI, 4, NaN, Infinity]) {
    assert.throws(() => analyticalPeriod(angle, 1, 1, K), RangeError);
  }
  for (const x of [0, -1, Infinity, NaN]) {
    assert.throws(() => analyticalPeriod(0.1, x, 1, K), RangeError);
    assert.throws(() => analyticalPeriod(0.1, 1, x, K), RangeError);
    assert.throws(() => analyticalPeriod(0.1, 1, 1, () => x), RangeError);
  }
  assert.throws(() => analyticalPeriod(0.1, 1, 1), TypeError);
});
