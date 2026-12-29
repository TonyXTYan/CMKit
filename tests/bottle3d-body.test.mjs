import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloor, floorHeight, impulse, inverseMass, rotate, shell } from '../js/bottle3d-body.js';
import { shape } from '../js/bottle3d-shape.js';

const near = (x, y, tol = 1e-12) => assert.ok(Math.abs(x - y) <= tol, `${x} differs from ${y}`);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = ([x, y, z], [u, v, w]) => [y*w - z*v, z*u - x*w, x*v - y*u];
const kinetic = b => (b.mass * dot(b.v, b.v) + dot(b.L, b.w)) / 2;
const axis = b => [b.R[1], b.R[4], b.R[7]];
const tilt = angle => [Math.cos(angle / 2), 0, 0, Math.sin(angle / 2)];
const body = (q, v = [0, 0, 0], w = [0, 0, 0]) => shell([0, 0, 0], v, q, w, 0.025);

test('a torque-free axis precesses about the fixed angular momentum', () => {
  const b = body(tilt(0), [0, 0, 0], [2, -3, 4]);
  const L = [2 * b.T, -3 * b.A, 4 * b.T], energy = kinetic(b);
  const norm = Math.hypot(...L), n = L.map(l => l / norm), dt = 0.007;
  // Rodrigues rotation of the initial symmetry axis [0, 1, 0] at |L|/T.
  const tangent = cross(n, [0, 1, 0]);
  for (let i = 1; i <= 300; i++) {
    rotate(b, dt);
    const angle = i * dt * norm / b.T, c = Math.cos(angle), s = Math.sin(angle);
    axis(b).forEach((x, k) => near(x, (k === 1 ? c : 0) + s*tangent[k] + (1-c)*n[k]*n[1]));
    near(Math.hypot(...b.q), 1);
    near(dot(axis(b), b.w), -3);
    near(kinetic(b), energy);
    b.L.forEach((x, k) => near(x, L[k]));
  }
});

test('pure axial spin turns the local x direction towards negative z', () => {
  const b = body(tilt(0), [0, 0, 0], [0, 2, 0]);
  rotate(b, Math.PI / 4);
  near(b.R[6], -1);
  near(b.R[4], 1);
});

test('the effective inverse mass predicts the contact speed change per unit impulse', () => {
  const b = body([1, 2, 3, 4], [0, -1, 0], [3, -4, 1]);
  const r = [0.01, -0.09, 0.02], n = [2/3, 1/3, -2/3];
  const speed = () => dot(n, b.v) + dot(n, cross(b.w, r));
  const before = speed(), j = 0.01;
  const change = j * inverseMass(b, ...cross(r, n));
  impulse(b, ...r, ...n.map(x => x * j));
  near(speed() - before, change);
});

test('floor clearance bounds the sampled surface to within the angular discretisation error', () => {
  near(floorHeight(body(tilt(0)).R), -shape.profile[0][0]);
  near(floorHeight(body(tilt(Math.PI)).R), shape.profile.at(-1)[0]);
  near(floorHeight(body(tilt(Math.PI/2)).R), shape.diameter / 2);
  const samples = 512;
  // The nearest sample is at most π / samples radians from the lowest point on each ring.
  const bound = shape.diameter / 2 * (1 - Math.cos(Math.PI / samples));
  for (const q of [[3, 1, -2, 4], [1, 1, 2, -3], [9, 1, 2, 1]]) {
    const { R } = body(q);
    let low = Infinity;
    for (const [y, r] of shape.profile) {
      for (let i = 0; i < samples; i++) {
        const a = 2 * Math.PI * i / samples;
        low = Math.min(low, R[3]*r*Math.cos(a) + R[4]*y + R[5]*r*Math.sin(a));
      }
    }
    const gap = floorHeight(R) + low;
    assert.ok(gap >= -1e-14 && gap <= bound + 1e-14);
  }
});

test('a centred normal drop onto either end rebounds without a torque', () => {
  for (const q of [[1, 0, 0, 0], [0, 0, 0, 1]]) {
    for (const e of [0, 0.2, 1]) {
      const b = body(q, [0, -2, 0]);
      createFloor(b, 0)(floorHeight(b.R), e);
      near(b.v[1], 2 * e);
      near(Math.hypot(...b.w), 0);
    }
  }
});

test('repeated gravity kicks and floor reactions leave either balanced end at rest', () => {
  for (const angle of [0, Math.PI]) {
    const b = body(tilt(angle)), floor = createFloor(b, 0.5), dt = 1 / 1800;
    for (let i = 0; i < 3600; i++) {
      rotate(b, dt);
      b.v[1] -= 9.81 * dt;
      floor(floorHeight(b.R), 0);
    }
    near(Math.hypot(...b.v), 0);
    near(Math.hypot(...b.w), 0);
    near(b.R[4], Math.cos(angle));
  }
});

test('oblique impacts with friction do not increase shell kinetic energy', () => {
  for (const e of [0, 0.2, 1]) {
    for (const angle of [0.3, Math.PI / 2, 2.32]) {
      for (const v of [[0, -1, 0], [0.5, -1, -0.4]]) {
        const b = body(tilt(angle), v, [0, 0, 10]);
        const before = kinetic(b);
        createFloor(b, 0.5)(floorHeight(b.R), e);
        assert.ok(kinetic(b) <= before + 1e-12, `energy gain for e=${e}, angle=${angle}`);
      }
    }
  }
});

test('strong sliding friction does not drive the cap through the floor', () => {
  const angle = 2.3, mu = 2;
  const b = body(tilt(angle), [2, -1, 0], [0, 0, 10]);
  const [u, r] = shape.profile.at(-1);
  // At this inclination the local point (−r, u, 0) is the lowest cap point.
  const x = -r*Math.cos(angle) - u*Math.sin(angle);
  const height = r*Math.sin(angle) - u*Math.cos(angle);
  near(floorHeight(b.R), height);
  const before = kinetic(b);
  createFloor(b, mu)(height, 0);
  assert.ok(b.v[1] + b.w[2]*x >= -1e-12);
  assert.ok(Math.hypot(b.v[0] - 2, b.v[2]) <= mu * (b.v[1] + 1) + 1e-12);
  assert.ok(kinetic(b) <= before + 1e-12);
});
