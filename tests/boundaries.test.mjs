import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceInBox, billiardAt } from '../js/cmkit.js';

const box = { min: [0, -2], max: [10, 8] };
const a = { x: [3, 5], v: [3, 1], r: 1, m: 2 };

test('a corner hit at the end of the step reverses both components exactly once', () => {
  const b = advanceInBox(a, box, 2);
  assert.deepEqual(b, { ...a, x: [9, 7], v: [-3, -1] });
  assert.deepEqual(advanceInBox(b, box, 0), b);
  assert.deepEqual(advanceInBox({ ...b, v: a.v }, box, 0), b);
  assert.deepEqual(a, { x: [3, 5], v: [3, 1], r: 1, m: 2 });
});

test('a million elastic round trips leave only 11 and 17 units of travel', () => {
  // Each round trip is 2(10 - 2r) = 16. Then x goes 3 → 9 → 4 and y goes 5 → −1 → 7 → 4.
  const b = advanceInBox({ ...a, v: [16000011, -16000017] }, box, 1);
  assert.deepEqual(b.x, [4, 4]);
  assert.deepEqual(b.v, [-16000011, -16000017]);
});

test('the centre of a disc in a larger square follows the empty billiard table', () => {
  // Insetting by the radius gives exactly the point table [−1, 1]².
  const square = { min: [-1.25, -1.25], max: [1.25, 1.25] };
  const disc = { x: [0.3, -0.2], v: [-1.3, 0.7], r: 0.25 };
  for (const dt of [0.1, 1, 5.7, 30]) {
    const { x, v } = advanceInBox(disc, square, dt);
    const reference = billiardAt([...disc.x, ...disc.v], dt, 0);
    [...x, ...v].forEach((value, i) => assert.ok(Math.abs(value - reference[i]) < 1e-12));
  }
});

test('restitution affects the normal speed and the time to the next wall', () => {
  const start = { ...a, x: [5, 3], v: [4, 0.25] };
  // At t = 1, x = 9 and vx becomes −2. At t = 5, x = 1 and vx becomes +1.
  const b = advanceInBox(start, box, 7, { restitution: 0.5 });
  assert.deepEqual(b, { ...a, x: [3, 4.75], v: [1, 0.25] });
  const stopped = advanceInBox(start, box, 7, { restitution: 0 });
  assert.deepEqual(stopped, { ...a, x: [9, 4.75], v: [0, 0.25] });
});

test('absorption includes initial and final contact, even when moving away or crossing in one step', () => {
  const absorb = { mode: 'absorb' };
  assert.deepEqual(advanceInBox(a, box, 1, absorb), { ...a, x: [6, 6] });
  for (const dt of [2, 100]) assert.equal(advanceInBox(a, box, dt, absorb), null);
  for (const x of [0, 1]) {
    assert.equal(advanceInBox({ ...a, x: [x, 5] }, box, 1, absorb), null);
  }
});

test('periodic centres wrap in both directions with the upper endpoint excluded', () => {
  const periodic = { mode: 'periodic' };
  const start = { ...a, v: [-24, 23] };
  // The unrestricted centre (−21, 28) differs from (9, −2) by whole box widths.
  assert.deepEqual(advanceInBox(start, box, 1, periodic), { ...start, x: [9, -2] });
  assert.deepEqual(advanceInBox({ ...a, x: [10, -3] }, box, 0, periodic).x, [0, 7]);
});

test('reflecting, periodic and open axes act independently in three dimensions', () => {
  const cube = { min: [0, 0, 0], max: [10, 10, 10] };
  const ball = { x: [5, 5, 5], v: [7, 7, 7], r: 1 };
  const mode = ['reflect', 'periodic', 'open'];
  assert.deepEqual(advanceInBox(ball, cube, 1, { mode }), { ...ball, x: [6, 2, 12], v: [-7, 7, 7] });
  assert.equal(advanceInBox(ball, cube, 1, { mode: ['absorb', 'open', 'open'] }), null);
});

test('bad modes, invalid intervals and impossible states are refused', () => {
  for (const options of ['open', null, []]) {
    assert.throws(() => advanceInBox(a, box, 3, options), RangeError);
  }
  for (const mode of ['bounce', ['open'], ['open', ,], ['absorb', 'invalid']]) {
    assert.throws(() => advanceInBox(a, box, 3, { mode }), RangeError);
  }
  for (const restitution of [-1, 2, NaN]) {
    assert.throws(() => advanceInBox(a, box, 1, { restitution }), RangeError);
  }
  assert.throws(() => advanceInBox(a, box, -1), RangeError);
  assert.throws(() => advanceInBox(a, { ...box, min: [0, 8] }, 1), RangeError);
  assert.throws(() => advanceInBox({ ...a, r: 5 }, box, 1), RangeError);
  assert.throws(() => advanceInBox({ ...a, x: [0, 5] }, box, 1), RangeError);
  assert.throws(() => advanceInBox(a, box, 1e6, { restitution: 0.999999 }), /reduce dt/);
  assert.throws(() => advanceInBox(a, box, 1e308, { mode: 'open' }), RangeError);
});

test('decimal round-off at the end of a step still counts as a wall hit', () => {
  const container = { min: [0, 0], max: [0.9, 1] };
  const ball = { x: [0.1, 0.5], v: [0.7, 0], r: 0.1 };
  // The centre reaches 0.9 - 0.1 = 0.8 at t = 1.
  const end = advanceInBox(ball, container, 1);
  assert.deepEqual(end.x, [0.8, 0.5]);
  assert.deepEqual(end.v, [-0.7, 0]);
  assert.equal(advanceInBox(ball, container, 1, { mode: 'absorb' }), null);
});

test('a decimal centre exactly one radius above the lower wall can reflect at time zero', () => {
  const container = { min: [0.1, 0], max: [2, 2] };
  const ball = { x: [0.3, 1], v: [-1, 0], r: 0.2 };
  assert.deepEqual(advanceInBox(ball, container, 0).v, [1, 0]);
  assert.equal(advanceInBox(ball, container, 0, { mode: 'absorb' }), null);
});
