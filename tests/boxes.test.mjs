import assert from 'node:assert/strict';
import test from 'node:test';
import { boxContact, sweepBox } from '@tonyxtyan/cmkit/collisions';

const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const square = { min: [0, 0], max: [2, 2] };
const box = { min: [0, 0, 0], max: [2, 4, 6] };

test('inside a solid box the nearest exit clears the whole radius', () => {
  const ball = { x: [1, 2, 3], r: 0.25, v: [-1, 0, 0] };
  const hit = { point: [0, 2, 3], normal: [-1, 0, 0], depth: 1.25 };
  assert.deepEqual(boxContact(ball, box), hit);
  assert.deepEqual(sweepBox(ball, box, 0), { ...hit, time: 0 });
  assert.deepEqual(boxContact({ ...ball, x: [1, 2, 5.75] }, box),
    { point: [1, 2, 6], normal: [0, 0, 1], depth: 0.5 });
});

test('corner contact uses Euclidean distance to the vertex', () => {
  assert.equal(boxContact({ x: [-0.9, -0.9], r: 1 }, square), null);
  const hit = boxContact({ x: [5, 6], r: 6 }, square);
  assert.deepEqual(hit.point, [2, 2]);
  near(hit.normal[0], 3 / 5);
  near(hit.normal[1], 4 / 5);
  near(hit.depth, 1);
});

test('high speed face impacts on either side of every axis include the endpoint', () => {
  for (const obstacle of [square, box]) {
    const centre = obstacle.max.map(x => x / 2);
    for (let i = 0; i < centre.length; i++) {
      for (const sign of [-1, 1]) {
        const point = [...centre];
        point[i] = sign < 0 ? 0 : obstacle.max[i];
        const ball = { x: [...point], r: 0.5, v: centre.map(() => 0) };
        ball.x[i] += sign * 1000.5;
        ball.v[i] = -sign * 1e6;
        const normal = centre.map((_, j) => j === i ? sign : 0);
        const hit = sweepBox(ball, obstacle, 1);
        assert.deepEqual(hit.point, point);
        hit.normal.forEach((x, j) => near(x, normal[j]));
        near(hit.time, 0.001);
        assert.deepEqual(sweepBox(ball, obstacle, 0.001), hit);
        assert.equal(sweepBox(ball, obstacle, 0.00099), null);
      }
    }
  }
});

test('a sphere can clip a 3D edge without ever passing over the face', () => {
  const ball = { x: [-4, -10, 2], r: 5, v: [0, 2, 0] };
  const hit = sweepBox(ball, box, 10);
  // At y = -3, (4, 3) makes a right triangle of hypotenuse 5.
  near(hit.time, 3.5);
  assert.deepEqual(hit.point, [0, 0, 2]);
  near(hit.normal[0], -4 / 5);
  near(hit.normal[1], -3 / 5);
  near(hit.depth, 0);
});

test('rounded corners permit a near miss inside the expanded slabs', () => {
  const ball = { x: [-2, -0.9, -0.9], r: 1, v: [2, 0, 0] };
  assert.equal(sweepBox(ball, box, 5), null);
  // Squared distance to the origin is 3(2 - t)² before reaching any face.
  const hit = sweepBox({ ...ball, x: [-2, -2, -2], v: [1, 1, 1] }, box, 5);
  near(hit.time, 2 - 1 / Math.sqrt(3));
  assert.deepEqual(hit.point, [0, 0, 0]);
  hit.normal.forEach(x => near(x, -1 / Math.sqrt(3)));
});

test('solid boxes require ordered, matching finite bounds and a valid time interval', () => {
  const ball = { x: [0, 0], r: 1, v: [0, 1] };
  for (const bad of [box, { ...square, max: [2, 0] }, { ...square, min: [Infinity, 0] }])
    assert.throws(() => boxContact(ball, bad), RangeError);
  assert.throws(() => sweepBox(ball, square, -1), RangeError);
});
