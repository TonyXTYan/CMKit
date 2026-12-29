import assert from 'node:assert/strict';
import test from 'node:test';
import { brachistochroneRace as race } from '@tonyxtyan/cmkit/brachistochrone';

const pi = Math.PI;
const near = (x, y) => assert.ok(Math.abs(x - y) <= 1e-13 * Math.abs(y), `${x} differs from ${y}`);

test('the unit cycloid through its lowest point and its straight chord', () => {
  const r = race(pi, 2, 1, pi / 2);
  near(r.cycloidTime, pi);
  near(r.straightTime, Math.sqrt(pi ** 2 + 4));
  near(r.cycloid[0], pi / 2 - 1);
  near(r.cycloid[1], 1);
  const fraction = pi ** 2 / (4 * (pi ** 2 + 4));
  near(r.straight[0], pi * fraction);
  near(r.straight[1], 2 * fraction);
});

test('the cycloid dips below the finish and the two beads stop independently', () => {
  // R = 1 and terminal angle 3π/2.
  const x = 3 * pi / 2 + 1;
  const r = race(x, 1, 1, pi);
  near(r.cycloidTime, 3 * pi / 2);
  near(r.cycloid[0], pi);
  near(r.cycloid[1], 2);
  const first = race(x, 1, 1, 5);
  assert.deepEqual(first.cycloid, [x, 1]);
  assert.ok(first.straight[0] < x);
  assert.deepEqual(race(x, 1, 1, 10).straight, [x, 1]);
});

test('free fall and the nearly vertical and nearly level limits', () => {
  const v = race(0, 4, 2, 1);
  near(v.cycloidTime, 2);
  near(v.straightTime, 2);
  near(v.cycloid[1], 1);
  assert.deepEqual(v.straight, v.cycloid);
  const steep = race(1e-12, 1, 2, 0.5);
  near(steep.cycloid[0], 1e-12 / 8);
  near(steep.cycloid[1], 0.25);
  const shallow = race(1, 1e-20, 1, Math.sqrt(pi / 2));
  near(shallow.cycloidTime, Math.sqrt(2 * pi) - Math.SQRT2 * 1e-10);
  near(shallow.cycloid[0], 0.5);
  near(shallow.cycloid[1], 1 / pi);
});

test('the inverse recovers a family of known cycloids and their time parametrisation', () => {
  const radius = 3.7, g = 9.81;
  for (const a of [0.2, 0.75, 1.5, 2.9, 3.2, 4, 6.2]) {
    const x = radius * (a - Math.sin(a)), y = radius * (1 - Math.cos(a));
    const time = a * Math.sqrt(radius / g);
    for (const u of [0, 0.1, 0.5, 0.85]) {
      const r = race(x, y, g, u * time);
      near(r.cycloidTime, time);
      assert.ok(r.cycloidTime < r.straightTime);
      const b = u * a;
      // Series for initial x, where direct subtraction loses digits.
      const dx = b < 0.1 ? b ** 3 / 6 - b ** 5 / 120 + b ** 7 / 5040 - b ** 9 / 362880 : b - Math.sin(b);
      near(r.cycloid[0], radius * dx);
      near(r.cycloid[1], 2 * radius * Math.sin(b / 2) ** 2);
    }
  }
});

test('the squared time gap agrees with the exact comparison on both branches', () => {
  const radius = 0.82, g = 3.71;
  for (const p of [0.6, 1, pi / 2, 2, 2.7, 3]) {
    const s = Math.sin(p), c = Math.cos(p);
    const x = 2 * radius * (p - s * c), y = 2 * radius * s ** 2;
    const r = race(x, y, g, 0);
    near(g * y * (r.straightTime ** 2 - r.cycloidTime ** 2), 8 * (radius * (s - p * c)) ** 2);
  }
});

test('invalid geometry, time, gravity and unrepresentable arrival times are refused', () => {
  for (const args of [[-1, 1, 1, 0], [1, 0, 1, 0], [1, 1, 0, 0], [1, 1, 1, -1],
    [NaN, 1, 1, 0], [1, Infinity, 1, 0], [1, 1, '1', 0], [1e300, 1e-100, 1, 1]]) {
    assert.throws(() => race(...args), RangeError);
  }
});
