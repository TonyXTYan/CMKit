import assert from 'node:assert/strict';
import test from 'node:test';
import { shake, rattle } from '../js/constraints.js';
import { nbodyVerlet } from '../js/nbody.js';

const q = [[-0.5, 0], [0.5, 0]], v = [[0, -0.5], [0, 0.5]];
const m = [1, 1], bonds = [[0, 1, 1]];
const zero = () => [[0, 0], [0, 0]];
const near = (a, b, tol = 1e-11) => assert.ok(Math.abs(a - b) < tol, `${a} differs from ${b}`);

test('SHAKE preserves the trial centre for unequal masses and resolves coupled bonds', () => {
  const trial = [[0], [1.3]];
  const x = shake([1, 2], [[0], [1]], trial, bonds);
  near(x[0][0], 0.2);
  near(x[1][0], 1.2);
  assert.deepEqual(trial, [[0], [1.3]]);
  const y = shake([1, 1, 1], [[0], [1], [2]], [[0], [1], [3]], [[0, 1, 1], [1, 2, 1]]);
  y.forEach(([a], i) => near(a, i + 1/3));
});

test('the free dimer rotates by arcsin(h) per step and reverses', () => {
  const z = rattle(m, q, v, 0.2, zero, bonds);
  near(z.q[1][0], Math.sqrt(0.96)/2);
  near(z.q[1][1], 0.1);
  near(z.v[1][0], -0.1);
  near(z.v[1][1], Math.sqrt(0.96)/2);
  const back = rattle(m, z.q, z.v, -0.2, zero, bonds);
  for (const i of [0, 1]) for (const k of [0, 1]) {
    near(back.q[i][k], q[i][k]);
    near(back.v[i][k], v[i][k]);
  }
});

test('a translating chain preserves coupled lengths, tangencies and total applied impulse', () => {
  const edges = [[0, 1, 1], [1, 2, 1]], masses = [1, 2, 3];
  const gravity = () => [[0, -1], [0, -2], [0, -3]];
  let z = { q: [[0, 0], [1, 0], [1, 1]], v: [[0, 0], [0, 1], [-1, 1]] };
  for (let s = 0; s < 50; s++) {
    z = rattle(masses, z.q, z.v, 0.01, gravity, edges);
    for (const [i, j] of edges) {
      const [x, y] = z.q[i].map((a, k) => a - z.q[j][k]);
      near(x*x + y*y, 1);
      near(x*(z.v[i][0] - z.v[j][0]) + y*(z.v[i][1] - z.v[j][1]), 0);
    }
  }
  near(z.v.reduce((s, row, i) => s + masses[i]*row[1], 0), 5 - 6*0.5);
});

test('without bonds the result agrees with velocity Verlet, with no mutation', () => {
  const force = x => x.map(row => row.map(y => -y));
  assert.deepEqual(rattle(m, q, v, 0.1, force, []), nbodyVerlet(m, q, v, 0.1, force));
  assert.deepEqual(rattle(m, q, v, 0, () => assert.fail(), bonds), { q, v });
});

test('invalid bonds, non-tangent starts, large rotations and malformed loads fail', () => {
  for (const bad of [[[0, 1, 2]], [[0, 0, 1]], [[0, 2, 1]], [...bonds, [1, 0, 1]]]) {
    assert.throws(() => shake(m, q, q, bad), RangeError);
  }
  assert.throws(() => rattle(m, q, q, 0.1, zero, bonds), RangeError);
  assert.throws(() => rattle(m, q, v, 2, zero, bonds), RangeError);
  assert.throws(() => rattle(m, q, v, 0.1, () => [[0]], bonds), RangeError);
  assert.throws(() => shake(m, q, q.slice().reverse(), bonds), RangeError);
});
