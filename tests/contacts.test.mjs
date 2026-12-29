import assert from 'node:assert/strict';
import test from 'node:test';
import { ballContact, planeContact, segmentContact, sweepBalls, sweepPlane, sweepSegment } from '../js/cmkit.js';

const near = (a, b) =>
  assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
function check(hit, point, normal, depth, time) {
  assert.equal(hit.point.length, point.length);
  assert.equal(hit.normal.length, normal.length);
  point.forEach((x, i) => near(hit.point[i], x));
  normal.forEach((x, i) => near(hit.normal[i], x));
  near(hit.depth, depth);
  if (time === undefined) assert.equal(hit.time, undefined);
  else near(hit.time, time);
}

test('disc contact uses the second surface and the centre separation', () => {
  const b = { x: [1, 2], r: 5 };
  // 3-4-5 triangle, hence a depth of 5 + 2 - 5.
  check(ballContact({ x: [4, 6], r: 2 }, b), [4, 6], [0.6, 0.8], 2);
  check(ballContact({ x: [1, 9], r: 2 }, b), [1, 7], [0, 1], 0);
  check(ballContact(b, b), [6, 2], [1, 0], 10);
  assert.equal(ballContact({ x: [1, 10], r: 2 }, b), null);
});

test('moving spheres have a relative speed of 4 but a contact point in the original frame', () => {
  const a = { x: [0, 1, 0], v: [0, 2, 3], r: 1 };
  const b = { x: [0, 1, 10], v: [0, 2, -1], r: 1 };
  // Initial gap 8. At t = 2 the centres have z = 6 and 8.
  check(sweepBalls(a, b, 2), [0, 5, 7], [0, 0, -1], 0, 2);
  assert.equal(sweepBalls(a, b, 1.99), null);
  assert.equal(sweepBalls(a, { ...b, v: a.v }, 100), null);
  assert.equal(sweepBalls(a, { ...b, v: [0, 2, 4] }, 100), null);
  check(sweepBalls(a, { ...b, x: [0, 1, -1] }, 0), [0, 1, 0], [0, 0, 1], 1, 0);
});

test('a fast disc can pass through, graze or narrowly miss another disc', () => {
  const a = { x: [-1e9, 3], r: 3, v: [1e9, 0] };
  const b = { x: [0, 0], r: 2, v: [0, 0] };
  // First contact at (-4, 3), a distance 5 from the origin.
  check(sweepBalls(a, b, 2), [-1.6, 1.2], [-0.8, 0.6], 0, 1 - 4e-9);
  check(sweepBalls({ ...a, x: [-1e9, 5] }, b, 2), [0, 2], [0, 1], 0, 1);
  assert.equal(sweepBalls({ ...a, x: [-1e9, 5.01] }, b, 2), null);
});

test('oblique tangencies and exact end-of-step contacts survive round-off', () => {
  const b = { x: [0, 0], v: [0, 0], r: 2.5 };
  // At t = 1 the centres are separated by (4, 3), perpendicular to (-3, 4).
  check(sweepBalls({ x: [7, -1], v: [-3, 4], r: 2.5 }, b, 2), [2, 1.5], [0.8, 0.6], 0, 1);
  const a = { x: [21, 3], v: [-18, 1], r: 5 };
  // At t = 1 the centre is (3, 4), one radius from both obstacles.
  const plane = { point: b.x, normal: [3, 4] };
  const line = { start: [8, -6], end: [-8, 6] };
  check(sweepPlane(a, plane, 1), b.x, [0.6, 0.8], 0, 1);
  check(sweepSegment(a, line, 1), b.x, [0.6, 0.8], 0, 1);
  const tangent = { x: [5, 12], v: [-12, 5], r: 13 };
  const side = { start: [24, -10], end: [-24, 10] };
  check(sweepSegment(tangent, side, 0), b.x, [5 / 13, 12 / 13], 0, 0);
});

test('the plane uses signed distance along the unit normal, including behind the plane', () => {
  const plane = { point: [2, 0, 1], normal: [0, 6, 8] };
  const a = { x: [2, 6, 9], v: [1, -3, -4], r: 5 };
  // Signed distance starts at 10 and decreases by 5 each unit of time.
  check(sweepPlane(a, plane, 2), [3, 0, 1], [0, 0.6, 0.8], 0, 1);
  assert.equal(planeContact(a, plane), null);
  assert.equal(sweepPlane(a, plane, 0.5), null);
  assert.equal(sweepPlane({ ...a, v: [1, 0, 0] }, plane, 2), null);
  const behind = { ...a, x: [4, -3, -3] };
  check(planeContact(behind, plane), [4, 0, 1], [0, 0.6, 0.8], 10);
  check(sweepPlane(behind, plane, 2), [4, 0, 1], [0, 0.6, 0.8], 10, 0);
});

test('a segment is two-sided, finite and includes round ends', () => {
  const segment = { start: [-2, 0], end: [2, 0] };
  const a = { x: [0, -3], v: [0, 4], r: 1 };
  check(sweepSegment(a, segment, 2), [0, 0], [0, -1], 0, 0.5);
  check(segmentContact({ ...a, x: [0, 0.25] }, segment), [0, 0], [0, 1], 0.75);
  assert.equal(sweepSegment({ ...a, x: [4, -3] }, segment, 2), null);
  // Travels along the extension of the segment and strikes an end first.
  check(sweepSegment({ ...a, x: [5, 0], v: [-2, 0] }, segment, 2), [2, 0], [1, 0], 0, 1);
  const point = { start: [0, 0], end: [0, 0] };
  check(sweepSegment(a, point, 2), [0, 0], [0, -1], 0, 0.5);
  check(segmentContact({ ...a, x: [0, 0] }, point), [0, 0], [1, 0], 1);
});

test('a sphere hits the side of an oblique segment while moving along it', () => {
  const segment = { start: [0, 0, 0], end: [6, 8, 0] };
  const a = { x: [0, 0, 5], v: [3, 4, -4], r: 1 };
  // At t = 1 the sphere is directly above the midpoint.
  check(sweepSegment(a, segment, 2), [3, 4, 0], [0, 0, 1], 0, 1);
  assert.equal(sweepSegment(a, segment, 0.99), null);
  const onLine = segmentContact({ ...a, x: [3, 4, 0] }, segment);
  near(Math.hypot(...onLine.normal), 1);
  near(3 * onLine.normal[0] + 4 * onLine.normal[1], 0);
  near(onLine.depth, 1);
});

test('reject invalid geometry and motion even if already touching', () => {
  const a = { x: [0, 0], v: [0, 0], r: 1 };
  const plane = { point: [0, 0], normal: [1, 0] };
  const segment = { start: [0, 0], end: [1, 0] };
  for (const dt of [-1, NaN, Infinity, undefined]) {
    assert.throws(() => sweepBalls(a, a, dt), RangeError);
    assert.throws(() => sweepSegment(a, segment, dt), RangeError);
    assert.throws(() => sweepPlane(a, plane, dt), RangeError);
  }
  assert.throws(() => ballContact(a, { ...a, r: 0 }), RangeError);
  assert.throws(() => ballContact(a, { ...a, x: [0, 0, 0] }), RangeError);
  assert.throws(() => sweepBalls(a, { ...a, v: [0, Infinity] }, 1), RangeError);
  assert.throws(() => planeContact(a, { ...plane, normal: [0, 0] }), RangeError);
  assert.throws(() => sweepPlane({ ...a, v: [, 0] }, plane, 1), RangeError);
  assert.throws(() => segmentContact(a, { ...segment, end: [NaN, 0] }), RangeError);
  assert.throws(() => sweepSegment({ ...a, v: [0] }, segment, 1), RangeError);
});
