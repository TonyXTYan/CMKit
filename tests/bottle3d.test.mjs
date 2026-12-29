import test from 'node:test';
import assert from 'node:assert/strict';
import { createBottleFlip3D } from '@tonyxtyan/cmkit/bottle3d';
import { createBottleFlip3D as fromRoot } from '@tonyxtyan/cmkit';
import { shape } from '../js/bottle3d-shape.js';

const near = (a, b, tol = 1e-10) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)),
  `${a} differs from ${b}`);

function contained(state) {
  const { body, particles: p, profile, spacing } = state;
  const [w, x, y, z] = body.orientation;
  near(Math.hypot(w, x, y, z), 1);
  // The longitudinal coordinate is the projection on the rotated local y
  // axis. The other two coordinates enter only via distance to that axis.
  const a = 2*(x*y - z*w), b = 1 - 2*(x*x + z*z), c = 2*(y*z + x*w);
  const [cx, cy, cz] = body.position;
  for (const [h, r] of profile) assert.ok(cy + h*b - r*Math.hypot(a, c) >= -1e-12);
  for (let i = 0; i < p.x.length; i++) {
    const u = p.x[i]-cx, v = p.y[i]-cy, t = p.z[i]-cz;
    const h = u*a + v*b + t*c;
    const r = Math.hypot(u - h*a, v - h*b, t - h*c);
    assert.ok(h >= profile[0][0] + spacing/2 - 1e-12 && h <= profile.at(-1)[0] - spacing/2 + 1e-12);
    const j = profile.findIndex(([height]) => height >= h);
    const [lo, r0] = profile[j-1], [hi, r1] = profile[j];
    assert.ok(r + spacing/2 <= r0 + (r1-r0)*(h-lo)/(hi-lo) + 1e-12);
    assert.ok(Number.isFinite(Math.hypot(p.vx[i], p.vy[i], p.vz[i])));
  }
}

for (const method of ['sph', 'pbf']) {
  test(`${method} conserves the three momentum and three angular momentum components in flight`, () => {
    const v = [1.2, 2.5, -0.3];
    const sim = createBottleFlip3D({ method, columns: 6, velocity: v, omega: [7, -5, 19],
      orientation: [0.8, 0, 0.6, 0] });
    const start = sim.snapshot();
    near(start.totals.mass, 0.025 + 0.35 * 0.5);
    for (let i = 1; i <= 23; i++) {
      sim.step();
      const state = sim.snapshot();
      const { time, totals, firstImpact } = state;
      assert.equal(firstImpact, null);
      contained(state);
      for (let j = 0; j < 3; j++) {
        const g = j === 1 ? -9.81 : 0;
        near(totals.centre[j], start.totals.centre[j] + time*(v[j] + time*g/2));
        near(totals.momentum[j], totals.mass * (v[j] + time*g));
        near(totals.angularMomentum[j], start.totals.angularMomentum[j]);
      }
    }
    // The shape is axisymmetric, so a dry shell would preserve the axial
    // projection of its spin and its magnitude. Here water slows its tumble.
    assert.ok(Math.hypot(...sim.snapshot().body.omega) < 0.8 * Math.hypot(...start.body.omega));
  });

  test(`${method} contains water throughout a throw and records the first ground reaction`, () => {
    const sim = createBottleFlip3D({ columns: 6, method });
    let hit;
    for (let i = 0; i < 72; i++) {
      sim.step();
      const state = sim.snapshot();
      contained(state);
      if (state.contact && !hit) {
        hit = state.firstImpact;
        assert.ok(hit.time <= state.time && hit.time >= state.time - 1/60);
        assert.ok(hit.velocity[1] < 0);
      }
      if (hit) assert.deepEqual(state.firstImpact, hit);
    }
    assert.ok(hit);
    const copy = sim.snapshot();
    copy.firstImpact.orientation.fill(0);
    assert.deepEqual(sim.snapshot().firstImpact, hit);
  });
}

test('dry, vertical release hits the floor at the free-fall time to one substep', () => {
  const sim = fromRoot({ fill: 0, omega: [0, 0, 0], velocity: [0, 0, 0] });
  sim.step(24);
  const { firstImpact, particles, spacing } = sim.snapshot();
  assert.equal(particles.x.length, 0);
  const t = Math.sqrt(2*(0.6+shape.profile[0][0])/9.81);
  assert.ok(firstImpact.time >= t && firstImpact.time - t < 0.35*spacing);
  near(firstImpact.velocity[1], -9.81 * firstImpact.time);
  firstImpact.omega.forEach(x => near(x, 0));
});

test('independent snapshots, deterministic replay and full bottle mass', () => {
  const a = createBottleFlip3D({ columns: 5, fill: 1 }), b = fromRoot({ columns: 5, fill: 1 });
  const copy = a.snapshot();
  near(copy.totals.mass, 0.525);
  copy.body.orientation.fill(NaN);
  copy.particles.x.fill(NaN);
  copy.profile[0][0] = NaN;
  a.step(3);
  b.step(0);
  b.step();
  b.step(2);
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test('refuse invalid geometry, launch state and solver controls', () => {
  for (const options of [null, { columns: 12 }, { columns: 6.5 }, { fill: -0.1 }, { fill: 1.1 },
    { fill: Number.MIN_VALUE }, { orientation: [1, 2, 3, 4] }, { position: [0, 0, 0] },
    { velocity: [1, 0] }, { omega: [0, , 1] }, { gravity: NaN }, { floor: 0 },
    { method: 'unknown' }, { friction: -1 }, { emptyMass: 0 }, { refinement: 0 }]) {
    assert.throws(() => createBottleFlip3D(options), RangeError);
  }
  const sim = createBottleFlip3D();
  for (const frames of [-1, 1.5, Infinity]) assert.throws(() => sim.step(frames), RangeError);
});
