// Optional comparison. No sibling checkout is required for npm test.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nbodyDerivative, nbodyRK4, nbodyVerlet, pairForces, spring } from '../js/cmkit.js';

if (process.argv.length !== 3) {
  console.error('Usage: node tests/compare-nbody.mjs <MathKit checkout>');
  process.exit(1);
}
const math = await import(pathToFileURL(resolve(process.argv[2], 'js/numerical-analysis/index.js')));

// Two unequal masses in one dimension, initially at rest, centre of mass zero.
// With k = 2/3, the relative coordinate obeys x″ = −k(1/m₁ + 1/m₂)x = −x.
const masses = [1, 2], initial = [-2/3, 1/3, 0, 0];
const rows = x => x.map(a => [a]);
const force = q => pairForces(q, null, (_i, _j, d) => spring(d, 2/3).force);
const flatten = ({ q, v }) => [...q.flat(), ...v.flat()];
const rhs = (t, [x, y, u, v]) =>
  flatten(nbodyDerivative(masses, [[x], [y]], [[u], [v]], t, (_t, q) => force(q)));
const exact = [-2*Math.cos(1)/3, Math.cos(1)/3, 2*Math.sin(1)/3, -Math.sin(1)/3];
const distance = (x, y) => Math.hypot(...x.map((z, i) => z - y[i]));

// The splitting methods advance canonical momenta pᵢ = mᵢvᵢ.
const drift = p => p.map((a, i) => a/masses[i]);
const kick = q => force(rows(q)).flat();
const split = step => (z, h) => {
  const p = z.slice(2).map((v, i) => v*masses[i]);
  const next = step(drift, kick, z.slice(0, 2), p, h);
  return [...next.q, ...drift(next.p)];
};
const fixed = step => (z, h, t) => step(rhs, t, z, h);
function solve(step, n) {
  let state = initial;
  for (let i = 0; i < n; i++) state = step(state, 1/n, i/n);
  return state;
}

for (const [name, order, adapt] of [
  ['eulerStep', 1, fixed], ['heunStep', 2, fixed], ['ralstonStep', 2, fixed], ['midpointStep', 2, fixed], ['rk4Step', 4, fixed],
  ['symplecticEulerKickStep', 1, split], ['symplecticEulerDriftStep', 1, split],
  ['velocityVerletStep', 2, split], ['positionVerletStep', 2, split], ['ruth3Step', 3, split],
  ['yoshida4Step', 4, split], ['yoshida6Step', 6, split],
]) {
  const step = adapt(math[name]);
  const fine = solve(step, 20);
  const error = distance(fine, exact);
  const ratio = distance(solve(step, 10), exact) / error;
  console.log(name, 'error', error, 'reduction', ratio);
  assert.ok(Math.abs(ratio / 2 ** order - 1) < 0.06);
  assert.ok(Math.abs(fine[2] + 2*fine[3]) < 1e-13);
  if (name === 'velocityVerletStep' || name === 'rk4Step') {
    const reference = solve(([x,y,u,v], h, t) => flatten(name === 'velocityVerletStep'
      ? nbodyVerlet(masses, [[x],[y]], [[u],[v]], h, force)
      : nbodyRK4(masses, [[x],[y]], [[u],[v]], t, h, (_t, q) => force(q))), 20);
    assert.ok(distance(reference, fine) < 1e-13);
  }
}

for (const method of ['dopri5', 'rkf45', 'bs']) {
  const answer = math.integrateAdaptive(rhs, 0, initial, 1, {method, atol: 1e-12, rtol: 1e-10});
  console.log(method, 'error', distance(answer.state, exact), 'rejected', answer.rejected);
  assert.equal(answer.time, 1);
  assert.ok(answer.rejected > 0 && distance(answer.state, exact) < 1e-9);
}
