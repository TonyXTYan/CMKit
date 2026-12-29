import assert from 'node:assert/strict';
import test from 'node:test';
import { billiardAt, billiardSensitivity, nextCollision } from '@tonyxtyan/cmkit/billiards';

const start = Object.freeze([-0.75, 0.3, 1, 0]);
const nearby = [-0.75, 0.3 + 1e-7, 1, 0];
const near = (actual, expected, tol = 1e-13) =>
  assert.ok(Math.abs(actual - expected) < tol, `${actual} differs from ${expected}`);
const match = (actual, expected) => actual.forEach((x, i) => near(x, expected[i]));

test('oblique reflection solves the circle intersection and keeps tangential velocity', () => {
  // The 3-4-5 triangle gives the contact point and the normal (−4/5, 3/5).
  const hit = nextCollision(start, 0.5);
  assert.equal(hit.kind, 'disc');
  near(hit.time, 0.35);
  match(hit.state, [-0.4, 0.3, -0.28, 0.96]);
  const [, , u, v] = hit.state;
  near(-0.8 * u + 0.6 * v, 0.8);
  near(0.6 * u + 0.8 * v, 0.6);
  match(billiardAt(start, hit.time, 0.5), hit.state);
  match(billiardAt(start, 0.6, 0.5), [-0.47, 0.54, -0.28, 0.96]);
});

test('short positive flights do not collapse to contacts at time zero', () => {
  const h = Number.EPSILON;
  near(nextCollision([0.5 + h, 0, -1, 0], 0.5).time / h, 1);
  near(nextCollision([-2e-200, 0, 1, 0], 1e-200).time / 1e-200, 1);
});

test('a tangent passes through, an outgoing boundary start travels to the next impact', () => {
  for (const s of [[-1, 0.5, 1, 0], [0, 0.5, 1, 0], [0.5, 0, 1, 0]]) {
    const hit = nextCollision(s, 0.5);
    assert.equal(hit.kind, 'x');
    near(hit.time, 1 - s[0]);
  }
  assert.equal(nextCollision([1, 0, 0, 1], 0.5).kind, 'y');
  match(billiardAt([0.5, 0, 2, 0], 0.5, 0.5), [0.5, 0, 2, 0]);
});

test('a corner reflects both components on the empty square', () => {
  const x = [0, 0, 1, 1];
  assert.equal(nextCollision(x, 0).kind, 'corner');
  match(billiardAt(x, 1, 0), [1, 1, -1, -1]);
  match(billiardAt(x, 4, 0), x);
  match(billiardAt(start, 0, 0), start);
});

test('folding a straight line gives the empty-square position and velocity', () => {
  // Each wall crossing enters a reflected copy of the square, two metres wide.
  const fold = (point, speed, t) => {
    const z = point + t * speed;
    const tile = Math.floor((z + 1) / 2);
    const sign = tile % 2 === 0 ? 1 : -1;
    return [sign * (z - 2 * tile), sign * speed];
  };
  const s = [0.31, -0.62, -0.83, 1.19];
  for (const t of [0.1, 2, 7, 13.7]) {
    const [x, u] = fold(s[0], s[2], t);
    const [y, v] = fold(s[1], s[3], t);
    match(billiardAt(s, t, 0), [x, y, u, v]);
  }
});

test('four impacts agree with exact unfolding, and reversing velocity retraces the path', () => {
  // Disc then top, left and bottom walls. See symbolic/billiards.py.
  const reverse = ([x, y, u, v]) => [x, y, -u, -v];
  const final = billiardAt(start, 4, 0.5);
  match(final, [-0.578, -0.196, 0.28, 0.96]);
  match(billiardAt(reverse(final), 4, 0.5), reverse(start));
});

test('speed and domain survive 1000 collisions', () => {
  let x = start;
  for (let i = 0; i < 1000; i++) {
    x = nextCollision(x, 0.5).state;
    near(Math.hypot(x[2], x[3]), 1, 2e-12);
    assert.ok(Math.hypot(x[0], x[1]) >= 0.5 - 1e-14);
    assert.ok(Math.max(Math.abs(x[0]), Math.abs(x[1])) <= 1);
  }
});

test('compare equal times against the empty square, with a smaller offset as a check', () => {
  near(billiardSensitivity(start, nearby, 8, 0), 0);
  const rate = billiardSensitivity(start, nearby, 8, 0.5);
  near(rate, 0.89429204, 1e-6);
  near(rate, billiardSensitivity(start, [-0.75, 0.3 + 5e-8, 1, 0], 8, 0.5), 1e-4);
});

test('rejects invalid geometry, forbidden directions and undefined sensitivity', () => {
  for (const x of [[0, 0], [0, , 1, 0], [0, 0, 1, 0], [2, 0, 1, 0], [1, 0, 1, 0],
    [0.5, 0, -1, 0], [1, 0, 0, 0], [0.7, 0, Infinity, 0]]) {
    assert.throws(() => nextCollision(x, 0.5), RangeError);
  }
  for (const r of [-1, 1, NaN, '0']) assert.throws(() => nextCollision(start, r), RangeError);
  for (const t of [-1, Infinity, 1e30]) assert.throws(() => billiardAt(start, t, 0.5), RangeError);
  assert.throws(() => billiardSensitivity(start, start, 1, 0.5), RangeError);
  assert.throws(() => billiardSensitivity(start, nearby, 0, 0.5), RangeError);
});
