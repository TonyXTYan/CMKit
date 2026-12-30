import assert from 'node:assert/strict';
import test from 'node:test';
import { holds, planarWorld } from '../js/planar.js';

const g = 9.81, near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} differs from ${b}`);
const ball = (at, more = {}) => ({ shape: { disc: 0.1 }, at, mass: 1, ...more });
const floor = { shape: { box: [20, 1] }, at: [0, -0.5], fixed: true };
const play = (world, seconds) => { while (world.time < seconds - 1e-9) world.step(); return world; };

test('free fall has no error beyond rounding', () => {
  const [b] = play(planarWorld({ bodies: [ball([0, 0], { v: [3, 4], spin: 2 })] }), 1).bodies;
  near(b.x, 3);
  near(b.y, 4 - g / 2);
  near(b.a, 2);
});

test('a block slides and a ball rolls down a slope as Newton says', () => {
  const tilt = 0.4, down = [-Math.cos(tilt), -Math.sin(tilt)], up = [-Math.sin(tilt), Math.cos(tilt)];
  const slope = { shape: { box: [40, 1] }, at: [-0.5 * up[0], -0.5 * up[1]], angle: tilt, fixed: true, friction: 0.2 };
  const fall = (shape, high) => {
    const world = planarWorld({ bodies: [slope, { shape, at: [high * up[0], high * up[1]], angle: tilt, mass: 2, friction: 0.2, bounce: 0 }] }), b = world.bodies[1];
    play(world, 1);
    return b.vx * down[0] + b.vy * down[1];
  };
  near(fall({ box: [0.4, 0.4] }, 0.2), g * (Math.sin(tilt) - 0.2 * Math.cos(tilt)), 1e-6);
  near(fall({ disc: 0.2 }, 0.2), g * Math.sin(tilt) / 1.5, 1e-6);
});

test('two weights over a heavy wheel', () => {
  const world = planarWorld({
    bodies: [{ shape: { disc: 0.3 }, at: [0, 0], mass: 4 }, ball([-0.3, -3], { mass: 3 }), ball([0.3, -3], { mass: 1 })],
    joints: [{ kind: 'pin', b: { body: 0 }, a: {}, at: [0, 0] }, { kind: 'rope', through: [{ body: 1 }, { body: 0, r: 0.3, turn: -1, grip: true }, { body: 2 }] }],
  });
  play(world, 0.5);
  near(world.bodies[1].vy, -0.5 * g * 2 / (3 + 1 + 4 / 2), 1e-6);
});

test('a swinging bob keeps its energy and its length', () => {
  const world = planarWorld({ bodies: [ball([1, 0], { inertia: 1e-9 })], joints: [{ kind: 'rod', a: { at: [0, 0] }, b: { body: 0 } }] }), [b] = world.bodies;
  play(world, 5);
  near(Math.hypot(b.x, b.y), 1, 1e-11);
  near(0.5 * (b.vx ** 2 + b.vy ** 2) + g * b.y, 0, 1e-4);
});

test('an elastic blow keeps momentum, angular momentum and energy', () => {
  const world = planarWorld({ gravity: 0, bodies: [
    { shape: { box: [0.6, 0.3] }, at: [-1, 0.1], angle: 0.4, v: [3, 0], spin: 1, mass: 2, friction: 0, bounce: 1 },
    { shape: { polygon: [[-0.3, -0.2], [0.4, -0.1], [0, 0.4]] }, at: [0.4, 0], v: [-1, 0], mass: 1, friction: 0, bounce: 1 }] });
  const sum = () => { const [a, b] = world.bodies, turn = q => q.m * (q.x * q.vy - q.y * q.vx) + q.inertia * q.w; return [2 * a.vx + b.vx, 2 * a.vy + b.vy, turn(a) + turn(b), world.energy().total]; };
  const before = sum();
  play(world, 1);
  assert.ok(world.impacts > 0);
  sum().forEach((x, i) => near(x, before[i], 1e-9));
});

test('a joint feels what leans on the things it holds', () => {
  const world = planarWorld({ bodies: [ball([0, -1]), ball([0, -0.8])], joints: [{ kind: 'rod', a: { at: [0, 0] }, b: { body: 0 } }, { kind: 'slide', a: { at: [0, 0] }, b: { body: 1 }, axis: [0, 1] }] });
  play(world, 0.1);
  near(Math.abs(world.joints[0].force), 2 * g, 1e-6);
});

test('a rope pulls and never pushes', () => {
  // Hit from below, a hanging ball flies up, and the rope stops it at its full length when it comes back down.
  const world = planarWorld({ bodies: [ball([0, -1], { bounce: 1 }), ball([0, -1.5], { v: [0, 6], bounce: 1 })], joints: [{ kind: 'rope', through: [{ at: [0, 0] }, { body: 0 }] }] });
  play(world, 0.15);
  const [hit, came] = world.bodies;
  // They swap speeds after 0.3 m, and only the ball that is on its way feels gravity: v² = 36 − 2g·0.3.
  const fast = Math.sqrt(36 - 0.6 * g), then = (6 - fast) / g;
  near(hit.vy, fast - g * (0.15 - then), 1e-2);
  near(came.vy, -g * (0.15 - then), 1e-2);
  play(world, 3);
  assert.ok(Math.hypot(hit.x, hit.y) < 1 + 1e-6);
});

test('a bar breaks when it is pulled past its limit, and only then', () => {
  const hang = breaks => { const world = planarWorld({ bodies: [ball([0, -1], { mass: 10 })], joints: [{ kind: 'rod', a: { at: [0, 0] }, b: { body: 0 }, breaks }] }); play(world, 0.5); return world.joints.length; };
  assert.equal(hang(10 * g + 0.1), 1);
  assert.equal(hang(10 * g - 0.1), 0);
});

test('a pin and a weld break under a load from any side', () => {
  for (const kind of ['pin', 'weld']) for (const gravity of [9.81, 0]) {
    const pulled = breaks => { const world = planarWorld({ gravity, bodies: [ball([0, 0], { mass: 10 }), ball([5, 0], { fixed: true })], joints: [{ kind, a: {}, b: { body: 0 }, at: [0, 0], breaks }], springs: gravity ? [] : [{ a: { body: 1 }, b: { body: 0 }, k: 98.1, rest: 4 }] }); play(world, 0.5); return world.joints.length; };
    assert.equal(pulled(98), 0);
    assert.equal(pulled(98.2), 1);
  }
});

test('a body that is removed takes along what was fixed to it', () => {
  const world = planarWorld({ bodies: [ball([0, 0]), ball([1, 0]), ball([2, 0]), ball([3, 0])], joints: [{ kind: 'rod', a: { body: 0 }, b: { body: 1 } }, { kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'rope', through: [{ body: 0 }, { body: 2 }] }, { kind: 'rod', a: { body: 2 }, b: { body: 3 } }],
    springs: [{ a: { body: 0 }, b: { body: 2 }, k: 5 }], motors: [{ body: 0, speed: 1, torque: 1 }], gases: [{ a: { body: 1 }, b: { body: 0 }, axis: [-1, 0], area: 0.1 }], lamps: [{ at: [0, 0], angle: 0, body: 0 }, { at: [5, 5], angle: 0 }] });
  world.remove(world.bodies[0]);
  assert.deepEqual([world.bodies, world.joints, world.springs, world.motors, world.gases, world.lamps].map(it => it.length), [3, 1, 0, 0, 0, 1]);
  play(planarWorld(world.describe()), 0.05);
  play(world, 0.05);
});

test('every joint knows how it changes when its bodies move', () => {
  // The rows of J against differences of C, with nothing in line with anything.
  const joints = [{ kind: 'pin' }, { kind: 'weld' }, { kind: 'rod', length: 1 }, { kind: 'slide', axis: [0.6, 0.8] }, { kind: 'gear', ra: 0.2, rb: 0.5 }, { kind: 'gear', ra: 0.2, rb: 0.9, inside: true }, { kind: 'belt', ra: 0.2, rb: 0.5 }, { kind: 'belt', ra: 0.2, rb: 0.5, crossed: true }, { kind: 'press', axisA: [0.6, 0.8], areaA: 0.1, axisB: [0, 1], areaB: 0.4 },
    { kind: 'rope', through: [{ body: 0, at: [0.1, 0.05] }, { at: [0.5, 1], r: 0.2, turn: 1 }, { body: 1, at: [0, 0.1] }] }];
  for (const given of joints) {
    const world = planarWorld({ gravity: 0, bodies: [ball([0, 0.1], { angle: 0.3 }), ball([0.7, 0.4], { angle: -0.4 })], joints: [{ a: { body: 0, at: [0.05, 0.02] }, b: { body: 1, at: [-0.03, 0.06] }, ...given }] });
    const all = () => { for (const b of world.bodies) { b.cos = Math.cos(b.a); b.sin = Math.sin(b.a); } for (const j of world.joints) j.measure(); };
    all();
    for (const joint of world.joints) for (const row of joint.rows) row.bodies.forEach((body, k) => ['x', 'y', 'a'].forEach((key, i) => {
      if (!body.im) return;
      all();
      const claimed = row.J[3 * k + i], was = body[key], step = 1e-5, at = to => { body[key] = to; all(); return row.C; };
      const found = (at(was + step) - at(was - step)) / (2 * step);
      at(was);
      near(found, claimed, 1e-6);
    }));
  }
});

test('a slide with ends knows how far along it is, and stops there', () => {
  const world = planarWorld({ gravity: 0, bodies: [ball([0, 0.1], { angle: 0.3 }), ball([0.7, 0.4], { angle: -0.4 })], joints: [{ kind: 'slide', a: { body: 0, at: [0.05, 0.02] }, b: { body: 1, at: [-0.03, 0.06] }, axis: [0.6, 0.8], turns: true, least: -5, most: 5 }] });
  const [{ along }] = world.joints, all = () => { for (const b of world.bodies) { b.cos = Math.cos(b.a); b.sin = Math.sin(b.a); } world.joints[0].measure(); };
  all();
  const claimed = along.J.slice();
  along.bodies.forEach((body, k) => ['x', 'y', 'a'].forEach((key, i) => {
    const was = body[key], at = to => { body[key] = to; all(); return along.C; };
    near((at(was + 1e-5) - at(was - 1e-5)) / 2e-5, claimed[3 * k + i], 1e-6);
    at(was);
  }));
  // Resting on the lower end, thrown at the upper one, and put beyond it by hand.
  const rail = { gravity: g, bodies: [{ shape: { box: [0.2, 0.2] }, at: [0, 0], mass: 2, bounce: 0 }], joints: [{ kind: 'slide', a: {}, b: { body: 0 }, axis: [0, 1], least: -0.5, most: 0.8 }] };
  const low = play(planarWorld(rail), 2);
  near(low.bodies[0].y, -0.5, 1e-4);
  near(low.contacts.find(c => c.end).force, 2 * g, 1e-3);
  const thrown = planarWorld({ ...rail, bodies: [{ ...rail.bodies[0], v: [0, 30] }] });
  while (thrown.time < 1) { thrown.step(); assert.ok(thrown.bodies[0].y < 0.8 + 1e-6); }
  low.bodies[0].y = 3;
  low.settle();
  near(low.bodies[0].y, 0.8, 1e-6);
});

test('a chain under a great pull gets shorter steps, and does not blow up', () => {
  // Eight light sticks between the ceiling and half a tonne. With whole steps of 5 ms their shaking grows without end.
  const n = 8, L = 0.4, lean = i => 0.05 * (i % 2 ? 1 : -1), bodies = [], joints = [];
  let at = [0, 0];
  for (let i = 0; i < n; i++) {
    const next = [at[0] + L * Math.sin(lean(i)), at[1] - L * Math.cos(lean(i))];
    bodies.push({ shape: { box: [0.05, L] }, at: [(at[0] + next[0]) / 2, (at[1] + next[1]) / 2], angle: lean(i), mass: 0.5, layer: 'chain' });
    joints.push({ kind: 'pin', a: i ? { body: i - 1 } : {}, b: { body: i }, at });
    at = next;
  }
  bodies.push({ shape: { disc: 0.3 }, at, mass: 500, layer: 'chain' });
  joints.push({ kind: 'pin', a: { body: n - 1 }, b: { body: n }, at });
  const world = planarWorld({ bodies, joints, dt: 0.005 }), before = world.energy().total;
  let most = 0, least = world.dt;
  while (world.time < 3) { world.step(); most = Math.max(most, world.energy().total - before); least = Math.min(least, world.lastStep); }
  assert.ok(least < 0.0025, `${least} s`);
  assert.ok(most < 0.01 * 500 * g * n * L, `${most} J`);
  assert.equal(world.lost, 0);
});

test('what falls into an attracting ball comes out no faster', () => {
  const world = planarWorld({ gravity: 0, attraction: { G: 1, core: 0.16 }, bodies: [{ shape: { disc: 0.16 }, mass: 1, fixed: true, ghost: true }, { shape: { disc: 0.01 }, at: [1, 0.001], mass: 1e-6, ghost: true }] });
  const before = world.energy().total;
  let far = 0;
  while (world.time < 6) { world.step(); near(world.energy().total / before, 1, 1e-3); far = Math.max(far, Math.abs(world.bodies[1].x)); }
  assert.ok(far < 1.001);
});

test('drag follows the step that is asked for', () => {
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { disc: 0.1 }, at: [0, 0], v: [1, 0], mass: 1, syrup: 1000 }] });
  for (let i = 0; i < 100; i++) world.step(1e-5);
  near(world.bodies[0].vx, Math.exp(-1), 2e-3);
});

test('a rocket that has burnt out can be described and built again', () => {
  const world = planarWorld({ gravity: 0, bodies: [ball([0, 0], { mass: 2, burns: { rate: 1, speed: 10, fuel: 0.1 } })] });
  world.run(0.2);
  assert.equal(world.bodies[0].burns.fuel, 0);
  const again = planarWorld(world.describe()), { vy } = again.bodies[0];
  again.run(0.1);
  assert.equal(again.bodies[0].vy, vy);
});

test('water slows something light and fast, and never throws it back', () => {
  const world = planarWorld({ dt: 0.002, bodies: [{ shape: { box: [0.12, 1] }, at: [0, 0], v: [40, 0], mass: 0.5 }], pools: [{ x: [-50, 50], bottom: -5, level: 3 }] }), [b] = world.bodies;
  let was = 40;
  while (world.time < 0.5) { world.step(); assert.ok(Math.abs(b.vx) <= was + 1e-9 && b.vx > -0.5, `${b.vx} m/s`); was = Math.abs(b.vx); }
});

test('a circular track that is turned is felt where it stands', () => {
  const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
  for (const [from, sweep] of [[0, Math.PI / 2], [Math.PI / 2, -Math.PI / 2], [3, 1], [1, -2.5]]) for (const angle of [0, Math.PI / 2, -2, 7]) {
    const on = angle + from + sweep / 2, off = on + Math.PI, touches = way => {
      const world = planarWorld({ gravity: 0, bodies: [{ shape: { arc: { at: [0, 0], r: 2, from, sweep } }, at: [0, 0], angle, fixed: true }, { shape: { disc: 0.15 }, at: polar(1.85, way), mass: 1 }] });
      assert.equal(holds(world.bodies[0], ...polar(2, way), 0.01), way === on);
      return world.contacts.length;
    };
    assert.equal(touches(on), 1);
    assert.equal(touches(off), 0);
  }
});

test('a planet gear rolls round the sun with the carrier', () => {
  // Sun of 0.2 m held still, a planet of 0.1 m on an arm: the planet turns (0.2 + 0.1)/0.1 times as fast as the arm.
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { box: [0.3, 0.02] }, at: [0.15, 0], mass: 1, layer: 'g', spin: 2, v: [0, 0.3] }, { shape: { disc: 0.1 }, at: [0.3, 0], mass: 1, layer: 'g', spin: 6, v: [0, 0.6] }, { shape: { disc: 0.2 }, at: [0, 0], fixed: true, layer: 'g' }],
    joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'pin', a: { body: 0 }, b: { body: 1 }, at: [0.3, 0] }, { kind: 'gear', a: { body: 2 }, b: { body: 1 }, ra: 0.2, rb: 0.1 }] });
  const [arm, planet] = world.bodies, before = world.energy().total;
  play(world, 1);
  near(planet.w, 3 * arm.w, 1e-9);
  near(arm.w, 2, 1e-9);
  near(world.energy().total, before, 1e-9);
});

test('a drop that grows keeps the shape of a disc', () => {
  const world = planarWorld({ bodies: [ball([0, 0], { mass: 0.01, sweeps: 50 })] }), [b] = world.bodies, k = b.inertia / b.m / b.parts[0].r ** 2;
  play(world, 0.5);
  assert.ok(b.m > 0.011);
  near(b.inertia / b.m / b.parts[0].r ** 2, k, 1e-12);
});

test('gears turn against each other in the ratio of their radii', () => {
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { disc: 0.2 }, at: [0, 0], mass: 1, spin: 6 }, { shape: { disc: 0.6 }, at: [0.8, 0], mass: 1, layer: 1 }].map(b => ({ ...b, layer: 'g' })), joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'pin', a: {}, b: { body: 1 }, at: [0.8, 0] }, { kind: 'gear', a: { body: 0 }, b: { body: 1 }, ra: 0.2, rb: 0.6 }] });
  play(world, 0.2);
  near(world.bodies[0].w * 0.2 + world.bodies[1].w * 0.6, 0, 1e-12);
});

test('a floating box displaces its own mass, and lifts the water by as much', () => {
  const side = x => ({ shape: { box: [0.4, 3] }, at: [x, 1.5], fixed: true });
  const world = planarWorld({ bodies: [floor, side(-2.2), side(2.2), { shape: { box: [1, 0.5] }, at: [0, 2.2], density: 400, bounce: 0 }], pools: [{ x: [-2, 2], bottom: 0, level: 1.5 }] });
  play(world, 20);
  const [pool] = world.pools, b = world.bodies[3];
  near((pool.level - (b.y - 0.25)) / 0.5, 0.4, 1e-6);
  near(pool.level, 1.5 + 0.4 * 0.5 / 4, 1e-6);
});

test('ten boxes stay stacked', () => {
  const world = planarWorld({ bodies: [floor, ...Array.from({ length: 10 }, (_, i) => ({ shape: { box: [0.4, 0.4] }, at: [0, 0.2 + 0.4 * i], mass: 1, friction: 0.5, bounce: 0 }))] });
  play(world, 2);
  world.bodies.slice(1).forEach((b, i) => { near(b.x, 0, 1e-3); near(b.y, 0.2 + 0.4 * i, 1e-3); });
});

test('a described world plays on as the first one does', () => {
  const world = planarWorld({ bodies: [floor, ball([0, 2], { v: [1, 0], bounce: 0.6 }), ball([1, 1])], springs: [{ a: { body: 1 }, b: { body: 2 }, k: 20 }] });
  const twin = planarWorld(JSON.parse(JSON.stringify(world.describe())));
  play(world, 1);
  play(twin, 1);
  world.bodies.forEach((b, i) => { assert.equal(b.x, twin.bodies[i].x); assert.equal(b.y, twin.bodies[i].y); });
});

test('nonsense is refused', () => {
  assert.throws(() => planarWorld({ bodies: [ball([0, NaN])] }), RangeError);
  assert.throws(() => planarWorld({ bodies: [{ shape: { box: [0, 1] }, at: [0, 0] }] }), RangeError);
  assert.throws(() => planarWorld({ bodies: [ball([0, 0], { mass: -1 })] }), RangeError);
});

test('a rocket gets all the push of its gas, wherever in a step the gas runs out', () => {
  for (const [fuel, rate] of [[0.01, 1000], [0.01, 2.5], [0.01, 1.2], [0.01, 0.8]]) { // in 0.001, 0.4, 0.83 and 1.25 steps
    const world = planarWorld({ gravity: 0, bodies: [{ shape: { disc: 0.1 }, mass: 1, x: 0, y: 0, burns: { fuel, rate, speed: 10 } }] }), should = 10 * Math.log(1 / (1 - fuel));
    for (let i = 0; i < 5; i++) world.step(0.01);
    assert.ok(Math.abs(world.bodies[0].vy / should - 1) < 2e-5, `${rate} kg/s gives ${world.bodies[0].vy} m/s, not ${should}`);
  }
});
