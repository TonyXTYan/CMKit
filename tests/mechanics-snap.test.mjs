import assert from 'node:assert/strict';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { cellAt, cornerOf, gripAt, nudgeOnto, outlineOn, radiusOf, sizeIn, stepAt, toGrid, turned, turnedTo } from '../labs/mechanics-sandbox/snap.js';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test('places to snap to are 12 to 48 pixels apart at every zoom, and lines of the grid are among them', () => {
  for (let scale = 2; scale <= 4000; scale *= 1.01) {
    const step = stepAt(scale), ratio = cellAt(scale) / step;
    assert.ok(step * scale >= 12 - 1e-9 && step * scale < 48, `${scale}: ${step * scale}`);
    near(ratio, Math.round(ratio), 1e-9);
  }
});

test('snapped places are clean numbers, and none is further off than half a step', () => {
  assert.deepEqual(toGrid([0.31, -0.29], 0.1), [0.3, -0.3]);
  assert.ok(Object.is(toGrid([-0.01, 0], 0.1)[0], 0)); // not −0
  for (let i = 0; i < 500; i++) {
    const at = [Math.sin(i) * 7, Math.cos(3 * i) * 7], to = toGrid(at, 0.02);
    for (const k of [0, 1]) { assert.ok(Math.abs(at[k] - to[k]) <= 0.01 + 1e-12); assert.ok(String(to[k]).length <= 6); }
  }
});

test('balls are whole steps wide, and boxes at least one step', () => {
  near(radiusOf([0, 0], [0.26, 0], 0.1), 0.25);
  near(radiusOf([0, 0], [0, 0], 0.1), 0.05);
  assert.deepEqual(cornerOf([1, 1], [1.42, 0.88], 0.1), [1.4, 0.9]);
  assert.deepEqual(cornerOf([1, 1], [1.01, 0.99], 0.1), [1.1, 0.9]);
});

test('light turns in steps of 15 degrees', () => {
  near(turned(0.8), Math.PI / 4);
  const [x, y] = turnedTo([1, 1], [3, 1.1]);
  near(y, 1);
  near(x, 1 + Math.hypot(2, 0.1));
  assert.equal(sizeIn('light', [0, 0], turnedTo([0, 0], [1, 1.05]), 0.1), '45°');
});

test('ropes and pins take the middle first, then the grid on the thing, and never slip off it', () => {
  const body = { centre: [0.53, 0.5], on: (x, y) => Math.hypot(x - 0.53, y - 0.5) < 0.2 };
  assert.deepEqual(gripAt([0.55, 0.52], 0.1, 0.05, body.centre, body.on), body.centre);
  assert.deepEqual(gripAt([0.62, 0.58], 0.1, 0.05, body.centre, body.on), [0.6, 0.6]);
  assert.deepEqual(gripAt([0.7, 0.4], 0.3, 0.05, body.centre, body.on), [0.7, 0.4]); // the nearest place, [0.6, 0.3], isn't on it
  assert.deepEqual(gripAt([2.04, 1.96], 0.1, 0.05), [2, 2]);
  assert.deepEqual(gripAt([0.06, 0], 0.1, 0.1, [0, 0], x => x > 0.05 && x < 0.25), [0.1, 0]); // the middle of one thing, but not on the other that is pinned to it
});

test('an outline drawn by hand comes out with its corners on the grid', () => {
  assert.deepEqual(outlineOn([[0.02, 0.01], [0.51, 0.03], [0.98, -0.02], [1.01, 0.99], [0.03, 1.02], [-0.01, 0.98]], 0.1), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.deepEqual(outlineOn([[0, 0], [0.01, 0.02], [0.02, 0]], 0.1), []); // too small
  assert.deepEqual(outlineOn([[0, 0], [1, 0], [2, 0]], 0.1), []); // only a line
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { polygon: outlineOn([[0.01, 0], [1.03, 0.02], [0.98, 0.51], [0.52, 0.48], [0.49, 1.02], [0, 0.97]], 0.1) }, at: [0, 0], density: 1 }] });
  near(world.bodies[0].m, 0.75); // an L
});

test('a disc is moved by its middle and a box by its corner', () => {
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { disc: 0.13 }, at: [1.04, 1.97], mass: 1 }, { shape: { box: [0.3, 0.5] }, at: [3.02, 1.01], mass: 1 }] });
  for (const b of world.bodies) { const [dx, dy] = nudgeOnto(b, 0.1); b.x += dx; b.y += dy; }
  world.settle();
  const [disc, box] = world.bodies;
  near(disc.x, 1); near(disc.y, 2);
  near(box.x0, 2.9); near(box.y0, 0.8); near(box.x1, 3.2); near(box.y1, 1.3);
});
