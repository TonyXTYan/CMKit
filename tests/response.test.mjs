import assert from 'node:assert/strict';
import test from 'node:test';
import { kineticEnergy } from '../js/particles.js';
import { resolveContact } from '../js/response.js';

const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

const contact = { normal: [1, 0], depth: 0.6 };
const a = { m: 2, x: [1, 0], v: [-2, 4], r: 0.8 };
const b = { m: 1, x: [0, 0], v: [1, 1], r: 0.8 };

test('elastic impact reverses normal motion in the centre-of-mass frame', () => {
  const before = structuredClone([a, b]);
  const { a: p, b: q } = resolveContact(a, b, contact);
  // Normal centre-of-mass velocity is -1. Tangential velocities are unchanged.
  assert.deepEqual(p.v, [0, 4]);
  assert.deepEqual(q.v, [-3, 1]);
  near(kineticEnergy([p, q]), kineticEnergy([a, b]));
  near(p.x[0] - q.x[0], a.r + b.r);
  near(p.m * p.x[0] + q.m * q.x[0], a.m * a.x[0] + b.m * b.x[0]);
  assert.equal(p.r, a.r);
  assert.deepEqual([a, b], before);
});

test('a sticking collision preserves momentum in both directions', () => {
  const { a: p, b: q } = resolveContact(a, b, contact, { restitution: 0, friction: 2 });
  // Both velocities become the centre-of-mass velocity since slip equals approach speed.
  assert.deepEqual(p.v, [-1, 3]);
  assert.deepEqual(q.v, [-1, 3]);
});

test('oblique frictional impact preserves momentum and obeys restitution in 3D', () => {
  const p = { m: 7, x: [2, -2, 1], v: [-2, 3, 1] };
  const q = { m: 3, x: [0, 0, 0], v: [1, 2, -1] };
  const hit = { normal: [2 / 3, -2 / 3, 1 / 3], depth: 0 };
  const result = resolveContact(p, q, hit, { restitution: 0.25, friction: 0.2 });
  const u = result.a.v;
  const v = result.b.v;
  for (let i = 0; i < 3; i++) near(p.m * u[i] + q.m * v[i], p.m * p.v[i] + q.m * q.v[i]);
  // Incoming relative velocity (-3, 1, 2) has normal component -2 and squared length 14.
  // Normal change is 2.5, so the friction cap reduces the slip speed by 0.5.
  const [x, y, z] = u.map((speed, i) => speed - v[i]);
  near((2 * x - 2 * y + z) / 3, 0.5);
  near(x * x + y * y + z * z, 0.5 ** 2 + (Math.sqrt(10) - 0.5) ** 2);
});

test('sliding at a fixed wall limits the tangent impulse without changing its direction', () => {
  const body = { m: 5, x: [1, 0, 0], v: [-2, 3, 4] };
  const hit = { normal: [1, 0, 0], depth: 0 };
  const result = resolveContact(body, null, hit, { restitution: 0.5, friction: 0.5 });
  // Normal speed rises by 3, so the slip speed falls by 1.5 from 5 to 3.5.
  [1, 2.1, 2.8].forEach((expected, i) => near(result.a.v[i], expected));
  assert.deepEqual(result.a.x, body.x);
  assert.equal(result.b, null);
});

test('a diagonal wall reflects only the normal component', () => {
  const hit = { normal: [0.6, 0.8], depth: 0.5 };
  const { a: p } = resolveContact({ ...a, v: [-3, 1] }, null, hit);
  // Dot product -1, hence v' = v + 2n.
  near(p.v[0], -1.8);
  near(p.v[1], 2.6);
  near(p.x[0], 1.3);
  near(p.x[1], 0.4);
});

test('separating and grazing contacts correct overlap without applying impulses', () => {
  for (const speed of [0, 2]) {
    const body = { ...a, v: [speed, 4] };
    const { a: p } = resolveContact(body, null, contact, { friction: 1 });
    assert.deepEqual(p.v, body.v);
    assert.notEqual(p.v, body.v);
    assert.deepEqual(p.x, [1.6, 0]);
  }
});

test('equal masses exchange normal velocities even if their sum would overflow', () => {
  const result = resolveContact({ ...a, m: 1e308 }, { ...b, m: 1e308 }, contact);
  assert.deepEqual(result.a.v, [1, 4]);
  assert.deepEqual(result.b.v, [-2, 1]);
});

test('invalid bodies, contacts, coefficients and unrepresentable quantities are refused', () => {
  for (const bad of [{ m: 0 }, { m: Infinity }, { x: [0, 0, 0] }, { v: [NaN, 0] }, { x: [, 1] }]) {
    assert.throws(() => resolveContact(a, { ...b, ...bad }, contact), RangeError);
  }
  for (const bad of [{ normal: [2, 0] }, { normal: [0, 0] }, { normal: [1, 0, 0] }, { depth: -1 }, { depth: NaN }]) {
    assert.throws(() => resolveContact(a, b, { ...contact, ...bad }), RangeError);
  }
  for (const bad of [{ restitution: -1 }, { restitution: 1.1 }, { restitution: NaN },
    { friction: -1 }, { friction: Infinity }, null]) {
    assert.throws(() => resolveContact(a, b, contact, bad), RangeError);
  }
  assert.throws(() => resolveContact({ ...a, m: 1e-200 }, { ...b, m: 1e200 }, contact), RangeError);
  assert.throws(() => resolveContact({ ...a, x: [1e308, 0] }, null, { ...contact, depth: 1e308 }), RangeError);
});
