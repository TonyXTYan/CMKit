import assert from 'node:assert/strict';
import test from 'node:test';
import { nbodyTotals, nbodyDerivative, nbodyRK4, nbodyVerlet, pairForces } from '../js/nbody.js';

const q = [[0, 0], [2, 0], [0, 3]], v = [[1, 2], [4, -1], [-1, 3]];
const pair = (i, j, dr, dv) => dr.map((x, k) => x + dv[k]);
const elastic = (i, j, dr) => dr;
const near = (a, b, tol = 1e-13) => assert.ok(Math.abs(a - b) < tol, `${a} differs from ${b}`);

test('direct pairs visit i < j once each with relative positions and velocities', () => {
  const visited = [];
  const f = pairForces(q, v, (i, j, dr, dv) => {
    visited.push([i, j]);
    return pair(i, j, dr, dv);
  });
  assert.deepEqual(visited, [[0, 1], [0, 2], [1, 2]]);
  // In each component Σ_j (q_j+v_j − q_i−v_i) = Σ_j (q_j+v_j) − 3(q_i+v_i).
  assert.deepEqual(f, [[3, 1], [-12, 10], [9, -11]]);
  assert.deepEqual(nbodyDerivative([1, 2, 3], q, v, 0, () => f),
    { q: v, v: [[3, 1], [-6, 5], [3, -11 / 3]] });
});

test('sparse pairs preserve orientation, empty edges and isolated bodies contribute zero', () => {
  const f = pairForces(q, null, (i, j, dr, dv) => {
    assert.equal(j, 0);
    assert.equal(dv, null);
    return dr;
  }, [[1, 0], [2, 0]]);
  assert.deepEqual(f, [[2, 3], [-2, 0], [0, -3]]);
  assert.deepEqual(pairForces(q, null, elastic, []), [[0, 0], [0, 0], [0, 0]]);
  assert.deepEqual(pairForces([[1, 2, 3, 4]], null, elastic), [[0, 0, 0, 0]]);
});

test('a time-dependent drag law reproduces q(t) = t² at all stage times for v = 2t', () => {
  const times = [], buffer = [[0]];
  // m = 2 and F = 2(2 + 2t − v) give q″ = 2 along this path.
  const force = (t, x, u) => {
    times.push(t);
    buffer[0][0] = 2 * (2 + 2*t - u[0][0]);
    x[0][0] = u[0][0] = 100; // callback workspaces cannot overwrite the integrator state
    return buffer;
  };
  const x = [[1]], u = [[2]];
  const result = nbodyRK4([2], x, u, 1, 0.5, force);
  near(result.q[0][0], 2.25);
  near(result.v[0][0], 3);
  assert.deepEqual(times, [1, 1.25, 1.25, 1.5]);
  assert.deepEqual([x, u], [[[1]], [[2]]]);
});

test('RK4 and velocity Verlet converge at their expected orders on the unit oscillator', () => {
  const spring = x => [[-x[0][0]]];
  const rk = (n, y) => nbodyRK4([1], y.q, y.v, 0, 1/n, (t, x) => spring(x));
  const vv = (n, y) => nbodyVerlet([1], y.q, y.v, 1/n, spring);
  function error(step, n) {
    let state = { q: [[1]], v: [[0]] };
    for (let i = 0; i < n; i++) state = step(n, state);
    return Math.hypot(state.q[0][0] - Math.cos(1), state.v[0][0] + Math.sin(1));
  }
  near(error(rk, 16) / error(rk, 32), 16, 0.05);
  near(error(vv, 16) / error(vv, 32), 4, 0.05);
  const { q: x, v: u } = nbodyVerlet([1], [[1]], [[0]], 0.1, spring);
  near(x[0][0], 0.995);
  near(u[0][0], -0.09975);
  const back = nbodyVerlet([1], x, u, -0.1, spring);
  near(back.q[0][0], 1);
  near(back.v[0][0], 0);
});

test('zero steps return independent copies without force evaluations', () => {
  const m = [1, 2, 3], fail = () => assert.fail('unexpected force call');
  for (const z of [nbodyRK4(m, q, v, 1, 0, fail), nbodyVerlet(m, q, v, 0, fail)]) {
    assert.deepEqual(z, { q, v });
    assert.notEqual(z.q[0], q[0]);
    assert.notEqual(z.v[0], v[0]);
  }
  assert.throws(() => nbodyRK4(m, q, v, 1e30, 1, fail), RangeError);
});

test('invalid edges, shapes, masses, callback outputs and numerical overflow are refused', () => {
  for (const edges of [[[0, 1], [1, 0]], [[1, 1]], [[-1, 0]], [[0, 3]], [[0, 1.5]]]) {
    assert.throws(() => pairForces(q, v, pair, edges), RangeError);
  }
  assert.throws(() => pairForces(q, v, () => [1]), RangeError);
  assert.throws(() => pairForces(q, v, () => [1e308, 0]), RangeError);
  assert.throws(() => pairForces(q, [[0]], pair), RangeError);
  assert.throws(() => nbodyVerlet([], [], [], 0, elastic), RangeError);
  assert.throws(() => nbodyVerlet([0], [[1]], [[0]], 0, elastic), RangeError);
  assert.throws(() => nbodyRK4([1], [[1]], [[0]], 0, 1, () => [[Infinity]]), RangeError);
  assert.throws(() => nbodyDerivative([1], [[1]], [[0]], 0, () => [[1, 2]]), RangeError);
  assert.throws(() => nbodyDerivative([1], [[1]], [[0]], NaN, () => [[0]]), RangeError);
});

test('centre and momenta for unequal masses in three dimensions', () => {
  // Individual momenta (4, −2, 6) and (−3, 12, 6) give r × p = (−20, −34, 23) in total.
  const z = nbodyTotals([2, 3], [[1, 2, -1], [3, -1, 2]], [[2, -1, 3], [-1, 4, 2]]);
  near(z.kinetic, 45.5);
  z.centre.forEach((x, i) => near(x, [2.2, 0.2, 0.8][i]));
  assert.deepEqual(z.momentum, [1, 10, 12]);
  assert.deepEqual(z.angular, [[0, 23, 34], [-23, 0, -20], [-34, 20, 0]]);
  assert.deepEqual(nbodyTotals([2], [[1]], [[4]]).angular, [[0]]);
});
