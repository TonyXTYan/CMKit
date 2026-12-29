import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gravity, coulomb, spring, lennardJones, morse, uniformForce, drag, lorentz,
} from '@tonyxtyan/cmkit/forces';
import { nbodyRK4, nbodyVerlet, pairForces, orbitStep, chainMotion } from '@tonyxtyan/cmkit';

const near = (x, y, tol = 1e-12) => assert.ok(Math.abs(x - y) < tol, `${x} differs from ${y}`);
const dot = (x, y) => x.reduce((s, a, i) => s + a*y[i], 0);

test('pair force on i is the gradient with respect to q[j] − q[i]', () => {
  const x = [1.2, -0.6, 0.7, 0.1], h = 1e-5;
  for (const law of [d => gravity(d, 2, 0.7, 2.1), d => gravity(d, 2, 0.7, 2.1, 0.4),
    d => coulomb(d, 1, 3, -0.5), d => spring(d, 2, 0.9, 0.5),
    d => lennardJones(d, 1.5, 1.1), d => morse(d, 2, 0.8, 1.6)]) {
    const { force } = law(x);
    const reverse = law(x.map(a => -a));
    force.forEach((f, i) => {
      const energy = delta => law(x.map((v, k) => i === k ? v + delta : v)).energy;
      near((energy(h) - energy(-h)) / (2*h), f, 2e-9);
      near(reverse.force[i], -f);
    });
  }
});

test('well depths, repulsion, coincidence and singularities', () => {
  const lj = lennardJones([2 ** (1/6)], 3, 1);
  near(lj.force[0], 0);
  near(lj.energy, -3);
  near(morse([2], 3, 4, 2).energy, -3);
  near(coulomb([2], 3, 2, 1).force[0], -1.5);
  near(gravity([0], 1, 2, 3, 0.5).energy, -12);
  near(gravity([0], 1, 2, 3, 0.5).force[0], 0);
  near(spring([0], 2).force[0], 0);
  for (const f of [() => gravity([0], 1, 2, 3), () => gravity([], 1, 2, 3, 0.5),
    () => coulomb([0], 1, 1, 1), () => spring([0], 2, 3), () => morse([0], 1, 2, 3),
    () => lennardJones([0], 1, 1), () => lorentz([1], 1, [1], [1]), () => drag([1], -1),
    () => uniformForce(0, [0]), () => gravity([1], 1, 2, 3, -1), () => spring([NaN], 1),
    () => morse([0.1], 1, 1000, 2), () => lennardJones([1e-60], 1, 1)]) {
    assert.throws(f, RangeError);
  }
});

test('magnetic force does no work, drag dissipates and uniform driving accelerates', () => {
  const v = [3, 4, 0], f = lorentz(v, -2, [0, 0, 0], [1, -2, 3]);
  near(dot(v, f), 0);
  near(dot(v, drag(v, 2, 1)), -175);
  // Position and velocity for x″ = t are cubic and quadratic in t.
  const drive = t => [uniformForce(2, [t])];
  const r = nbodyRK4([2], [[0]], [[0]], 0, 3, drive);
  near(r.q[0][0], 4.5);
  near(r.v[0][0], 4.5);
});

test('two independent masses reproduce the reduced two-body orbit', () => {
  const m = [1, 2], h = 0.01;
  const f = q => pairForces(q, null, (i, j, d) => gravity(d, 1/3, m[i], m[j]).force);
  let q = [[-2/3, 0], [1/3, 0]], v = [[0, -2/3], [0, 1/3]], ref = [1, 0, 0, 1];
  for (let n = 0; n < 100; n++) {
    ({ q, v } = nbodyVerlet(m, q, v, h, f));
    ref = orbitStep(ref, h, 1);
  }
  for (const [i, rows] of [q, q, v, v].entries()) {
    near(rows[1][i%2] - rows[0][i%2], ref[i]);
    near(rows[0][i%2] + 2*rows[1][i%2], 0);
  }
});

test('sparse spring network with wall forces matches independent normal modes', () => {
  const m = [2, 2, 2, 2], edges = [[0,1], [1,2], [2,3]];
  const x = [0.2, -0.4, 0.1, 0.9], u = [0.3, 0.4, -0.7, -0.6];
  const expected = chainMotion(x, u, 1, 2, 3);
  const forces = (_t, q) => {
    const f = pairForces(q, null, (_i, _j, d) => spring(d, 3).force, edges);
    for (const i of [0, 3]) f[i][0] -= 3 * q[i][0];
    return f;
  };
  let q = x.map(a => [a]), v = u.map(a => [a]);
  for (let i = 0; i < 100; i++) ({ q, v } = nbodyRK4(m, q, v, i/100, 0.01, forces));
  q.forEach(([a], i) => {
    near(a, expected.x[i], 2e-8);
    near(v[i][0], expected.v[i], 2e-8);
  });
});
