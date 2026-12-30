import assert from 'node:assert/strict';
import test from 'node:test';
import { indexAt, refract, traceRay } from '../js/light-rays.js';
import { planarWorld } from '../js/planar.js';

const { asin, atan2, cos, PI, sin, sqrt } = Math, near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} differs from ${b}`);
const way = piece => atan2(piece.y1 - piece.y0, piece.x1 - piece.x0);
const glass = n => () => ({ n });

test('one surface follows Snell and Fresnel', () => {
  const { beyond, reflected } = refract(1, 1.5, cos(0.7));
  near(1.5 * sqrt(1 - beyond ** 2), sin(0.7));
  near(refract(1, 1.5, 1).reflected, 0.04); // ((n − 1)/(n + 1))² head on
  assert.ok(reflected > 0.04);
  // At Brewster's angle only one of the two polarisations comes back.
  const at = Math.atan(1.5), inside = cos(at), out = refract(1, 1.5, inside), s = (inside - 1.5 * out.beyond) / (inside + 1.5 * out.beyond);
  near(out.reflected, s * s / 2);
});

test('past the critical angle all of the light turns back', () => {
  const critical = asin(1 / 1.5);
  assert.equal(refract(1.5, 1, cos(critical + 1e-6)).beyond, null);
  assert.ok(refract(1.5, 1, cos(critical - 1e-6)).beyond > 0);
});

test('the Abbe number comes back out of the index', () => {
  near((1.62 - 1) / (indexAt(1.62, 36, 486.1) - indexAt(1.62, 36, 656.3)), 36, 1e-9);
  assert.equal(indexAt(1.5, Infinity, 400), 1.5);
});

test('a flat slab shifts a ray and leaves its direction', () => {
  const { bodies } = planarWorld({ bodies: [{ shape: { box: [6, 1] }, at: [0, 0], fixed: true }] });
  const pieces = traceRay({ x: -1, y: 2, angle: -PI / 3 }, bodies, glass(1.5));
  const inside = pieces.find(it => Math.abs(it.y0 - 0.5) < 1e-12 && Math.abs(it.y1 + 0.5) < 1e-12);
  near(sin(PI / 2 + way(inside)) * 1.5, sin(PI / 6));
  near(way(pieces.find(it => Math.abs(it.y0 + 0.5) < 1e-12 && it.y1 < -1)), -PI / 3);
});

test('a prism turns light least when it goes through symmetrically', () => {
  const n = 1.52, half = PI / 6, least = 2 * asin(n * sin(half)) - 2 * half, r = 1 / sqrt(3);
  const { bodies } = planarWorld({ bodies: [{ shape: { polygon: [[-0.5, -r / 2], [0.5, -r / 2], [0, r]] }, at: [0, 0], fixed: true }] });
  const turn = angle => {
    // Aim at the middle of the left face.
    const x = -0.25, y = r / 4, last = traceRay({ x: x - 3 * cos(angle), y: y - 3 * sin(angle), angle }, bodies, glass(n)).filter(it => it.x0 > 0 && it.x1 > 5).sort((a, b) => b.power - a.power)[0];
    return angle - way(last);
  };
  near(turn(least / 2), least, 1e-10);
  for (const off of [-0.05, 0.05]) assert.ok(turn(least / 2 + off) > least);
});

test('no light is made or lost at the surfaces', () => {
  const { bodies } = planarWorld({ bodies: [{ shape: { disc: 1 }, at: [0, 0], fixed: true }] });
  const pieces = traceRay({ x: -3, y: 0.4, angle: 0 }, bodies, glass(1.5), { faintest: 1e-9, most: 4000, range: 50 });
  near(pieces.filter(it => Math.hypot(it.x1, it.y1) > 10).reduce((sum, it) => sum + it.power, 0), 1, 1e-7);
});
