import assert from 'node:assert/strict';
import test from 'node:test';
import { nbodyTotals, nbodyVerlet, resolveContact, sweepBalls, sweepSegment } from '@tonyxtyan/cmkit';

const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test('split a free Verlet drift at an oblique elastic impact and conserve the system totals', () => {
  const a = { m: 2, x: [-7, 3], v: [4, 1], r: 2 };
  const b = { m: 3, x: [0, 0], v: [1, 1], r: 3 };
  const masses = [a.m, b.m];
  const free = () => [[0, 0], [0, 0]];
  const drift = (p, q, dt) => nbodyVerlet(masses, [p.x, q.x], [p.v, q.v], dt, free);
  const before = nbodyTotals(masses, [a.x, b.x], [a.v, b.v]);
  // Relative position (-7 + 3t, 3) has length 5 when t = 1 and t = 11/3.
  // Both ends of this four-second step are clear of contact.
  const hit = sweepBalls(a, b, 4);
  near(hit.time, 1);
  const { q } = drift(a, b, hit.time);
  const out = resolveContact({ ...a, x: q[0] }, { ...b, x: q[1] }, hit);
  const end = drift(out.a, out.b, 4 - hit.time);
  const after = nbodyTotals(masses, end.q, end.v);
  near(after.kinetic, before.kinetic);
  near(after.angular[0][1], before.angular[0][1]);
  after.momentum.forEach((p, i) => near(p, before.momentum[i]));
  // Normal relative speed changes from -12/5 to +12/5.
  const [u, v] = end.v;
  near((-4 * (u[0] - v[0]) + 3 * (u[1] - v[1])) / 5, 12 / 5);
});

test('a disc crosses a thin wall in one free step but rebounds when the step is split', () => {
  const a = { m: 1, r: 0.5, x: [-3, 0], v: [10, 0] };
  const wall = { start: [0, -1], end: [0, 1] };
  const hit = sweepSegment(a, wall, 1);
  const move = (p, t) => ({ ...p, x: p.x.map((x, i) => x + t * p.v[i]) });
  const out = resolveContact(move(a, hit.time), null, hit, { restitution: 0.5 });
  // A 2.5 m gap at 10 m/s, then 0.75 s at -5 m/s.
  near(hit.time, 0.25);
  assert.deepEqual(move(out.a, 1 - hit.time).x, [-4.25, 0]);
});
