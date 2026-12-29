import assert from 'node:assert/strict';
import test from 'node:test';
import { solveFloor } from '../js/bottle-floor.js';

// SI units. A 30 g shell with mass uniform along the perimeter.
const width = 0.07, height = 0.23, mass = 0.03;
const inertia = mass * (width + height) ** 2 / 12;
const shell = (angle = 0, vx = 0, vy = 0, omega = 0) =>
  ({ x: 0, y: 0, angle, vx, vy, omega, mass, inertia });
const floor = (body, e = 0.3, mu = 0.6) => solveFloor(body, width, height, e, mu);
const energy = b => (mass * (b.vx ** 2 + b.vy ** 2) + inertia * b.omega ** 2) / 2;
const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} differs from ${b}`);

test('free flight is untouched and separating contact only corrects penetration', () => {
  const b = shell(0, 1, 2);
  b.y = 1;
  const before = { ...b };
  assert.equal(floor(b), false);
  assert.deepEqual(b, before);
  b.y = 0.1;
  assert.equal(floor(b), true);
  assert.deepEqual(b, { ...before, y: height / 2 });
});

test('both corners support a sliding face without spurious spin', () => {
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const b = shell(angle, 1, -1);
    floor(b, 0.5, 0.1);
    // Normal impulse 1.5m, so the sliding impulse is -0.15m. Its line
    // of action fits on the face since 0.1 × height/2 < width/2.
    near(b.vx, 0.85);
    near(b.vy, 0.5);
    near(b.omega, 0);
    near(b.y, Math.abs(Math.cos(angle)) > 0.5 ? height / 2 : width / 2);
  }
});

test('nearly simultaneous corners share the impact over a single drift step', () => {
  const b = shell(0.001, 0, -1);
  b.y = height / 2 - 0.0002; // Both vertices are below the floor by drift end.
  floor(b, 0.5);
  near(b.omega, 0);
  near(b.vy, 0.5);
});

test('an inclined frictionless impact gives the analytical normal impulse', () => {
  const b = shell(Math.PI / 6, 1, -2, 3);
  const arm = (height - Math.sqrt(3) * width) / 4;
  const speed = b.vy + arm * b.omega;
  // Normal impulse J changes the corner speed by J/m + arm² J/I.
  const impulse = -1.5 * speed / (1 / mass + arm ** 2 / inertia);
  floor(b, 0.5, 0);
  near(b.y, (width + Math.sqrt(3) * height) / 4);
  near(b.vx, 1);
  near(b.vy, -2 + impulse / mass);
  near(b.omega, 3 + arm * impulse / inertia);
  near(b.vy + arm * b.omega, -0.5 * speed);
});

test('sticking corner conserves angular momentum about the point of impact', () => {
  const b = shell(Math.PI / 6, 0.2, -1);
  const arm = (height - Math.sqrt(3) * width) / 4;
  const h = (width + Math.sqrt(3) * height) / 4;
  const angularMomentum = () => inertia * b.omega - mass * (arm * b.vy + h * b.vx);
  const before = angularMomentum();
  floor(b, 0, 1);
  near(b.vy + arm * b.omega, 0);
  near(b.vx + h * b.omega, 0);
  near(angularMomentum(), before);
});

test('impacts with spin and friction do not add kinetic energy', () => {
  for (const angle of [0, -0.15, 0.5, 1.2, Math.PI / 2]) {
    for (const omega of [-20, 0, 20]) {
      for (const vx of [-2, 0, 2]) {
        for (const mu of [0, 0.4, 1]) {
          const b = shell(angle, vx, -1, omega);
          const before = energy(b);
          floor(b, 1, mu);
          assert.ok(energy(b) <= before * (1 + 1e-12));
        }
      }
    }
  }
});

test('repeated gravity kicks leave the base and side at rest and a tilted drop settles', () => {
  const dt = 1 / 1800;
  for (const angle of [0, Math.PI / 2, 0.1]) {
    const b = shell(angle);
    b.y = angle === 0.1 ? 0.18 : angle === 0 ? height / 2 : width / 2;
    for (let i = 0; i < 3 * 1800; i++) {
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.omega * dt;
      floor(b, 0.25);
      if (i >= 2 * 1800 || angle !== 0.1) near(energy(b), 0);
    }
    if (angle === 0.1) assert.ok(Math.abs(Math.sin(b.angle)) * width <= 5e-5);
    else near(b.angle, angle);
  }
});
