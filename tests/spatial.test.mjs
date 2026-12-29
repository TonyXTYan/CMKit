import assert from 'node:assert/strict';
import test from 'node:test';
import { gravity, spring } from '../js/forces.js';
import { pairForces, nbodyVerlet } from '../js/nbody.js';
import { barnesHutForces, cutoffPairs, gravityHermiteStep } from '../js/spatial.js';

const diff = (x, y) => x.map((v, i) => v - y[i]);
const norm = x => Math.hypot(...x);
const m = [1, 2, 3, 4], q = [[0, 0], [1, 0], [10, 0], [11, 0]];
const direct = x => pairForces(x, null, (i, j, dr) => gravity(dr, 1, m[i], m[j], 1).force);

test('direct limit and fully opened tree agree with softened pair forces', () => {
  assert.deepEqual(barnesHutForces(m, q, 1, 1, 0), direct(q));
  const opened = barnesHutForces(m, q, 1, 1, 0.01);
  assert.ok(norm(diff(opened.flat(), direct(q).flat())) < 1e-13);
  // Even at a wide angle the root and containing child must open.
  const f = barnesHutForces(m, q, 1, 0, 100);
  assert.ok(Math.abs(f[0][0] - (2 + 7/(74/7)**2)) < 1e-13);
  assert.deepEqual(barnesHutForces([1], [[2, 3, 1]], 1), [[0, 0, 0]]);
  assert.deepEqual(barnesHutForces([1, 1], [[0], [0]], 1, 1), [[0], [0]]);
  const v = q.map(() => [0, 0]);
  const step = force => nbodyVerlet(m, q, v, 0.1, force);
  assert.deepEqual(step(x => barnesHutForces(m, x, 1, 1, 0)), step(direct));
});

test('three-dimensional tree error at a finite opening angle against all pairs', () => {
  const x = Array.from({ length: 96 }, (_, i) => [i%7, (i*13)%11, Math.sin(i)]);
  const mass = x.map((_, i) => 1 + i%3);
  const reference = pairForces(x, null, (i, j, dr) => gravity(dr, 1, mass[i], mass[j], 0.2).force).flat();
  const result = barnesHutForces(mass, x, 1, 0.2, 0.2).flat();
  const error = norm(diff(result, reference))/norm(reference);
  assert.ok(error > 0 && error < 0.01);
});

test('cutoff grid matches all pairs, including ties, coincidence and negative coordinates', () => {
  for (const d of [1, 2, 3]) {
    const points = Array.from({ length: 40 }, (_, i) => [i%13-6, (i*3)%9-4, i%2].slice(0,d));
    const edges = cutoffPairs(points, 1);
    const expected = [];
    points.forEach((x, j) => points.forEach((y, i) => {
      if (i < j && norm(diff(x,y)) <= 1) expected.push([i,j]);
    }));
    expected.sort(([i,j],[a,b]) => i-a || j-b);
    assert.deepEqual(edges, expected);
    const law = (i, j, dr) => spring(dr, 1).force;
    assert.deepEqual(pairForces(points, null, law, edges),
      pairForces(points, null, (i,j,dr) => norm(dr) <= 1 ? law(i,j,dr) : dr.map(() => 0)));
  }
});

test('fourth-order Hermite convergence on a two-body circle and its softened counterpart', () => {
  for (const eps of [0, 0.5]) {
    // At separation one and total mass one, omega² = (1 + eps²)^(-3/2).
    const w = (1+eps**2)**(-0.75);
    function error(n) {
      let z = { q: [[0.5, 0], [-0.5, 0]], v: [[0, w/2], [0, -w/2]] };
      for (let i = 0; i < n; i++) z = gravityHermiteStep([0.5, 0.5], z.q, z.v, 1/n, 1, eps);
      return norm(diff(z.q[0], [Math.cos(w)/2, Math.sin(w)/2]));
    }
    const fine = error(40);
    assert.ok(fine < 1.5e-9);
    assert.ok(Math.abs(error(20)/fine - 16) < 1);
  }
});

test('invalid grids, singular pairs and inconsistent masses are refused', () => {
  assert.throws(() => cutoffPairs(q, 0), RangeError);
  assert.throws(() => cutoffPairs([[NaN]], 1), RangeError);
  assert.throws(() => barnesHutForces([1], q, 1), RangeError);
  assert.throws(() => barnesHutForces(m, q, 1, 0, -1), RangeError);
  assert.throws(() => barnesHutForces([1, 1], [[0], [0]], 1), RangeError);
  assert.throws(() => gravityHermiteStep([1, 1], [[0],[0]], [[0],[0]], 0.1, 1), RangeError);
});
