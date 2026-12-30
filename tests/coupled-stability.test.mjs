import assert from 'node:assert/strict';
import test from 'node:test';
import { coupledStability } from '../js/cmkit.js';

const base = { a: 1, b: 1, c: -3, d: 4, g: 0.5, h: 1 };
const near = (x, y) => assert.ok(Math.abs(x / y - 1) < 2e-14, `${x} differs from ${y}`);

test('complex stiffness eigenvalues can coexist with strict decay', () => {
  const { a, b, c, d } = base;
  assert.ok((a - d) ** 2 + 4 * b * c < 0);
  assert.deepEqual(coupledStability(base),
    { product: -3, lower: -6, upper: 4, omega2: 2, stable: true });
  // At the lower endpoint p(z)=(z²+2)(z²+3z+5). At the upper one p(0)=0.
  for (const value of [-6.1, -6, -5.9, -2.25, 0, 3.9, 4, 4.1]) {
    assert.equal(coupledStability({ ...base, c: value }).stable, -6 < value && value < 4);
  }
});

test('compare against the full quartic Hurwitz determinants', () => {
  for (const [a, d] of [[1, 1], [1, 9], [25, 4]]) {
    for (const [g, h] of [[1, 1], [0.125, 0.5], [3, 2]]) {
      for (const b of [-4, 0, 1]) {
        for (const c of [-16, -1, 0, 2, 30]) {
          const A = 2 * (g + h), B = a + d + 4 * g * h, C = 2 * (g * d + h * a), D = a * d - b * c;
          const r = coupledStability({ a, b, c, d, g, h });
          assert.equal(r.stable, D > 0 && A * B > C && A * B * C > C * C + A * A * D);
          assert.deepEqual(r, coupledStability({ a: d, b: c, c: b, d: a, g: h, h: g }));
        }
      }
    }
  }
});

test('large damping products, small products and lost damping ratios', () => {
  for (const [a, g, bound] of [[1e-150, 1e200, -4e250], [1e150, 1e-200, -4e-250]]) {
    near(coupledStability({ a, b: 0, c: 0, d: a, g, h: g }).lower, bound);
  }
  for (const [g, units] of [[2 ** -283, 1], [2 ** -282.5, 2]]) {
    const a = 2 ** -510;
    const s = coupledStability({ a, b: 1, c: 0, d: a, g, h: g });
    assert.equal(s.lower, -units * Number.MIN_VALUE);
  }
  // Ω² rounds to one subnormal unit, but the damping term needs 1¼.
  const tiny = coupledStability({ a: 2 ** 150, b: 1, c: 0, d: Number.MIN_VALUE, g: 2 ** 800, h: 2 ** -426 });
  assert.equal(tiny.omega2, Number.MIN_VALUE);
  near(tiny.lower, -1.25 * 2 ** -698);
  const r = coupledStability({ a: 1e300, b: 1, c: -0.5, d: 1e-300, g: 1e300, h: 1e-300 });
  near(r.lower, -1);
  near(r.omega2, 2e-300);
  assert.ok(r.stable);
});

test('reject unsupported coefficients and unrepresentable products', () => {
  for (const patch of [{ g: 0 }, { h: -1 }, { a: 0 }, { d: -4 }, { c: true }, { b: NaN },
    { c: Infinity }, { b: 1e200, c: 1e200 }, { b: 1e-200, c: -1e-200 },
    { a: 1e200, d: 1e200 }, { g: 1e200, h: 1e200 }]) {
    assert.throws(() => coupledStability({ ...base, ...patch }), RangeError);
  }
});
