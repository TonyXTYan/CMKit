import assert from 'node:assert/strict';
import test from 'node:test';
import { chainMode, chainProjection, chainMotion } from '@tonyxtyan/cmkit/chain';
import { coupledMotion } from '@tonyxtyan/cmkit';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} differs from ${b}`);

test('the six shapes are orthonormal eigenvectors of the fixed-wall spring equations', () => {
  const modes = Array.from({ length: 6 }, (_, j) => chainMode(6, j + 1, 2, 3));
  modes.forEach(({ omega, shape }, j) => {
    if (j > 0) assert.ok(omega > modes[j - 1].omega);
    modes.forEach((mode, k) => {
      near(shape.reduce((sum, a, i) => sum + a * mode.shape[i], 0), j === k ? 1 : 0);
    });
    const z = [0, ...shape, 0];
    shape.forEach((a, i) => near(3 * (2 * a - z[i] - z[i + 2]), 2 * omega ** 2 * a));
  });
});

test('one mass has two springs and a three-mass antisymmetric mode has a central node', () => {
  const single = chainMotion([2], [3], Math.PI / 4, 1, 2);
  near(single.x[0], 1.5);
  near(single.v[0], -4);
  const x = [1, 0, -1], v = [0, 0, 0];
  const rows = chainProjection(x, v, 2, 1);
  near(rows[1].omega, 1);
  near(rows[1].q, Math.SQRT2);
  rows.forEach(({ energy }, j) => near(energy, j === 1 ? 2 : 0));
  const after = chainMotion(x, v, Math.PI / 2, 2, 1);
  after.x.forEach(value => near(value, 0));
  after.v.forEach((value, i) => near(value, -x[i]));
});

test('two masses agree with the independent half-sum and half-difference solution', () => {
  const pair = coupledMotion({ mass: 2, spring: 3, coupling: 3 }, { x1: 1, x2: -0.4, v1: 0.1, v2: 1 }, 0.7);
  const s = chainMotion([1, -0.4], [0.1, 1], 0.7, 2, 3);
  near(s.x[0], pair.x1);
  near(s.x[1], pair.x2);
  near(s.v[0], pair.v1);
  near(s.v[1], pair.v2);
});

test('the sum of conserved modal energies includes both wall springs', () => {
  const x = [0.2, -0.4, 0.1, 0.9, -0.3], v = [0.3, 0.4, -0.7, -0.6, 0.9];
  const rows = chainProjection(x, v, 2, 3);
  const z = [0, ...x, 0];
  const kinetic = v.reduce((sum, speed) => sum + speed ** 2, 0);
  const potential = z.slice(1).reduce((sum, a, i) => sum + 1.5 * (a - z[i]) ** 2, 0);
  near(rows.reduce((sum, mode) => sum + mode.energy, 0), kinetic + potential);
  const s = chainMotion(x, v, 1.7, 2, 3);
  chainProjection(s.x, s.v, 2, 3).forEach((mode, j) => near(mode.energy, rows[j].energy));
  const back = chainMotion(s.x, s.v, -1.7, 2, 3);
  x.forEach((value, i) => near(back.x[i], value));
  v.forEach((value, i) => near(back.v[i], value));
});

test('zero time preserves small components without aliasing the inputs', () => {
  const x = [1e100, 1e-100, 1e100], v = [0, 0, 0];
  const s = chainMotion(x, v, 0, 1, 2);
  assert.deepEqual(s, { x, v });
  assert.notEqual(s.x, x);
  assert.notEqual(s.v, v);
});

test('invalid modes, mismatched vectors and unusable physical inputs are refused', () => {
  for (const j of [0, 1.5, 4]) assert.throws(() => chainMode(3, j, 1, 1), RangeError);
  assert.throws(() => chainMode(10001, 1, 1, 1), RangeError);
  assert.throws(() => chainProjection([], [], 1, 1), RangeError);
  assert.throws(() => chainProjection([1], [0, 0], 1, 1), RangeError);
  assert.throws(() => chainProjection([1], [NaN], 1, 1), RangeError);
  assert.throws(() => chainProjection([1e308], [0], 1, 1), RangeError);
  assert.throws(() => chainMode(1, 1, 0, 1), RangeError);
  assert.throws(() => chainMotion([1], [0], 0, 1, -1), RangeError);
  assert.throws(() => chainMotion([1], [0], Infinity, 1, 1), RangeError);
});
