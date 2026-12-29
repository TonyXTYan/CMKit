import assert from 'node:assert/strict';
import test from 'node:test';
import { eulerLagrange, hamiltonianField, legendreTransform, variationalStep } from '../js/mechanics.js';

const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, `${a} differs from ${b}`);
const driven = (t, [x], [u]) => ((1+t)*u*u - 3*x*x)/2;
const oscillator = (t, [x], [u]) => (u*u - x*x)/2;
const magnetic = (t, [x], [u, v]) => (u*u + v*v)/2 + x*v;

test('time derivative of momentum and applied generalised force both enter the acceleration', () => {
  // d/dt ((1+t)v) = −3q + Q.
  const z = eulerLagrange(driven, 1, [2], [3], [1]);
  near(z.mass[0][0], 2);
  near(z.rhs[0], -8);
  near(z.acceleration[0], -4);
  const dual = legendreTransform(driven, 1, [2], [6], [1]);
  near(dual.v[0], 3);
  near(dual.energy, 15);
  const f = hamiltonianField((t, [x], [p]) => p*p/(2*(1+t)) + 1.5*x*x, 1, [2], [6]);
  near(f.q[0], 3);
  near(f.p[0], -6);
});

test('a time derivative stays accurate long after the start', () => {
  const L = (t, q, [v]) => (1 + 0.2*Math.sin(t))*v*v/2;
  for (const t of [0, 100, 1000, -1000]) {
    near(eulerLagrange(L, t, [0], [1]).acceleration[0], -0.2*Math.cos(t)/(1 + 0.2*Math.sin(t)));
  }
});

test('mixed velocity-position derivatives, a pivot swap and a nonlinear kinetic term', () => {
  const z = eulerLagrange(magnetic, 0, [1, 2], [3, 4]);
  near(z.acceleration[0], 4);
  near(z.acceleration[1], -3);
  const swap = eulerLagrange((t, x, [u, v]) => u*v, 0, [0, 0], [1, 1], [2, -1]);
  near(swap.acceleration[0], -1);
  near(swap.acceleration[1], 2);
  const dual = legendreTransform((t, x, [v]) => v**4/4, 0, [0], [8], [1]);
  near(dual.v[0], 2);
  near(dual.energy, 12);
});

test('coordinate-dependent mass includes the quadratic velocity term', () => {
  // L=(1+q²)v²/2−sin q gives (1+q²)a = −q v² − cos q.
  const z = eulerLagrange((t, [x], [u]) => (1+x*x)*u*u/2 - Math.sin(x), 0, [0.7], [1.2]);
  near(z.acceleration[0], (-0.7*1.2**2 - Math.cos(0.7))/1.49);
});

test('midpoint action preserves oscillator energy and reverses the step', () => {
  const z = variationalStep(oscillator, 0, [1], [0], 0.2, [0]);
  near(z.q[0], 99/101);
  near(z.p[0], -20/101);
  const back = variationalStep(oscillator, 0.2, z.q, z.p, -0.2, z.p);
  near(back.q[0], 1);
  near(back.p[0], 0);
  let x = z;
  for (let i = 1; i < 100; i++) x = variationalStep(oscillator, i/5, x.q, x.p, 0.2, x.p);
  near(x.q[0]**2 + x.p[0]**2, 1);
});

test('the cyclic canonical momentum is unchanged on a magnetic step', () => {
  const z = variationalStep(magnetic, 0, [0, 0], [1, 0], 0.2, [1, 0]);
  near(z.q[0], 20/101);
  near(z.q[1], -2/101);
  near(z.p[0], 99/101);
  near(z.p[1], 0);
});

test('reject singular Hessians even at a matching guess, malformed inputs and invalid stages', () => {
  const flat = (t, q, [v]) => v;
  assert.throws(() => eulerLagrange(flat, 0, [0], [0]), RangeError);
  assert.throws(() => legendreTransform(flat, 0, [0], [1], [0]), RangeError);
  assert.throws(() => variationalStep(flat, 0, [0], [1], 0.1, [0]), RangeError);
  assert.throws(() => eulerLagrange(driven, 0, [1], [1], []), RangeError);
  assert.throws(() => hamiltonianField(() => Infinity, 0, [0], [1]), RangeError);
  assert.throws(() => variationalStep(driven, 1e30, [0], [0], 1, [0]), RangeError);
  assert.deepEqual(variationalStep(driven, 0, [1], [2], 0, [0]), { q: [1], p: [2] });
});
