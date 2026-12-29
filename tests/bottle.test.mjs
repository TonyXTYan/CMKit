import test from 'node:test';
import assert from 'node:assert/strict';
import { createBottleFlip } from '@tonyxtyan/cmkit/bottle';
import { createBottleFlip as fromRoot } from '@tonyxtyan/cmkit';

const near = (a, b, tolerance = 1e-10) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} differs from ${b}`);

function contained({ width, height, spacing, body: b, particles: p }) {
  const s = Math.sin(b.angle), c = Math.cos(b.angle);
  for (let i = 0; i < p.x.length; i++) {
    const rx = p.x[i] - b.x, ry = p.y[i] - b.y;
    assert.ok(Math.abs(c * rx + s * ry) <= (width - spacing) / 2 + 1e-12);
    assert.ok(Math.abs(c * ry - s * rx) <= (height - spacing) / 2 + 1e-12);
    assert.ok(Number.isFinite(p.vx[i]) && Number.isFinite(p.vy[i]));
  }
  assert.ok(b.y >= (width * Math.abs(s) + height * Math.abs(c)) / 2 - 1e-12);
}

test('empty shell follows the ballistic solution with constant spin and perimeter inertia', () => {
  const sim = fromRoot({ fill: 0, velocity: [2, 1], omega: -12, floor: false });
  sim.step(60);
  const { time, body: b, width: w, height: h, particles, firstImpact } = sim.snapshot();
  assert.equal(time, 1);
  assert.equal(firstImpact, null);
  assert.equal(particles.x.length, 0);
  near(b.x, 2);
  near(b.y, 0.6 + 1 - 9.81 / 2);
  near(b.angle, -12);
  // Integrate the four rods about the centre via the parallel-axis theorem.
  near(b.inertia, b.mass * (w * (w*w/12 + h*h/4) + h * (h*h/12 + w*w/4)) / (w + h));
});

test('launch has the requested mass and centre velocity for different fills and inclinations', () => {
  for (const fill of [0, 0.01, 0.35, 1]) {
    const sim = createBottleFlip({ angle: -0.7, fill, capacity: 0.001, velocity: [2, 3] });
    const state = sim.snapshot();
    const { totals, body, particles } = state;
    contained(state);
    near(totals.mass, 0.025 + fill);
    near(totals.momentum[0], 2 * totals.mass);
    near(totals.momentum[1], 3 * totals.mass);
    near(totals.angularMomentum, totals.inertia * body.omega);
    near(totals.kinetic, (13 * totals.mass + totals.inertia * body.omega ** 2) / 2);
    near(particles.mass * particles.x.length, fill);
  }
});

test('water spreads and slows the shell while the combined system conserves angular momentum', () => {
  const sim = createBottleFlip({ velocity: [1.2, 2.5] });
  const initial = sim.snapshot();
  for (let i = 1; i <= 30; i++) {
    sim.step();
    const { time, totals: t, firstImpact } = sim.snapshot();
    assert.equal(firstImpact, null);
    near(t.centre[0], initial.totals.centre[0] + 1.2 * time);
    near(t.centre[1], initial.totals.centre[1] + 2.5 * time - 9.81 * time ** 2 / 2);
    near(t.momentum[0], 1.2 * t.mass);
    near(t.momentum[1], (2.5 - 9.81 * time) * t.mass);
    near(t.angularMomentum, initial.totals.angularMomentum);
  }
  const after = sim.snapshot();
  // Qualitative regression bounds, also checked with a smaller step below.
  assert.ok(after.totals.inertia > 2 * initial.totals.inertia);
  assert.ok(after.body.omega < initial.body.omega / 2);
});

test('default flip stays sealed, completes a turn and settles at two time resolutions', () => {
  const impacts = [];
  for (const refinement of [1, 2]) {
    const sim = createBottleFlip({ refinement });
    let first;
    for (let i = 0; i < 100; i++) {
      sim.step();
      const state = sim.snapshot();
      contained(state);
      if (!first && state.contact) {
        first = state.firstImpact;
        assert.ok(first.time <= state.time && first.time >= state.time - 1 / 60);
        assert.ok(first.vy < 0);
      }
      if (first) assert.deepEqual(state.firstImpact, first);
    }
    const { body, contact } = sim.snapshot();
    assert.ok(contact);
    // Within the 50 micrometre floor support band across a 66 mm base.
    assert.ok(Math.abs(body.angle - 2 * Math.PI) < 0.001);
    assert.ok(Math.abs(body.omega) < 0.01);
    impacts.push(first);
  }
  // Regression tolerances for this launch, not bounds for arbitrary throws.
  assert.ok(Math.abs(impacts[0].angle - impacts[1].angle) < 0.15);
  assert.ok(Math.abs(impacts[0].time - impacts[1].time) < 1 / 60);
});

test('a weaker throw lands on its side and a full bottle can rest under load', () => {
  const weak = createBottleFlip({ omega: 18 });
  weak.step(100);
  const side = weak.snapshot();
  contained(side);
  assert.ok(Math.abs(Math.cos(side.body.angle)) < 0.001);
  const full = createBottleFlip({ fill: 1, omega: 0, position: [0, 0.105], velocity: [0, 0] });
  full.step(60);
  const state = full.snapshot();
  contained(state);
  assert.ok(state.contact);
  assert.ok(Math.abs(state.body.x) < 0.0005); // under 0.5 mm drift in one second
  assert.ok(Math.abs(state.body.angle) < 0.001);
});

test('first floor contact agrees with the analytical drop time to one substep', () => {
  const sim = createBottleFlip({ fill: 0, omega: 0, velocity: [0, 0] });
  sim.step(30);
  const { firstImpact, height, spacing } = sim.snapshot();
  const t = Math.sqrt(2 * (0.6 - height / 2) / 9.81);
  assert.ok(firstImpact.time >= t && firstImpact.time - t <= 0.25 * spacing / 6);
  near(firstImpact.vy, -9.81 * firstImpact.time);
});

test('replay is deterministic across batched steps and snapshots cannot mutate the solver', () => {
  const a = createBottleFlip(), b = fromRoot();
  a.step(2);
  const state = a.snapshot();
  state.particles.x.fill(NaN);
  state.body.angle = 0;
  a.step(0);
  a.step(2);
  b.step(4);
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test('unsupported inputs are refused before simulation', () => {
  for (const options of [null, { fill: NaN }, { fill: -0.1 }, { fill: Number.MIN_VALUE },
    { fill: 1.1 }, { columns: 4.5 }, { columns: 25 }, { width: 0 }, { height: 0 },
    { refinement: 0 }, { emptyMass: -1 }, { capacity: 0 }, { position: [0, 0] },
    { velocity: [0, Infinity] }, { omega: NaN }, { angle: 1e20 }, { gravity: -1 },
    { restitution: 1.2 }, { friction: -1 }, { floor: 'off' }]) {
    assert.throws(() => createBottleFlip(options), RangeError);
  }
  const sim = createBottleFlip();
  for (const n of [-1, NaN, 0.5, Infinity]) assert.throws(() => sim.step(n), RangeError);
});
