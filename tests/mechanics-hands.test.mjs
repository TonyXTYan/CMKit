// Every scene of the sandbox, pulled about and thrown by a hand that nobody steers, and played with silly guesses. What must hold
// however it is played: nothing blows up, joints stay together, pistons stay in their cylinders, nothing goes through what stands
// still, and once the hand lets go the energy grows no more.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planarWorld, pointOf } from '../js/planar.js';
import { gripOf } from '../labs/mechanics-sandbox/move.js';
import { sceneOf, scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const chance = seed => () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
const speeds = w => Math.max(...w.bodies.map(b => b.still ? 0 : Math.hypot(b.vx, b.vy)));

/** Pull at one thing after another for `pulls` seconds, then watch until `end`. */
function handle(scene, seed, { pulls = 2.5, end = 3.5, each = 0.5, from = 0, look = () => {} } = {}) {
  const next = chance(seed), p = starting(scene), guess = scene.ask ? scene.answer(p) : 0, w = planarWorld(scene.build(p, guess)), { x, y } = scene.view(p, guess);
  next();
  let until = from, energy = null, rise = 0;
  while (w.time < end) {
    if (w.time < pulls) {
      if (w.time >= until) {
        const free = w.bodies.filter(b => !b.still && !b.given.unseen);
        const body = free[Math.floor(next() * free.length)];
        w.hands = [{ ...gripOf(w, body, [0, 0]), x: x[0] + (x[1] - x[0]) * next(), y: y[0] + (y[1] - y[0]) * next(), stiff: 14 }];
        until = w.time + each;
      }
    } else if (w.hands.length) { w.hands = []; w.step(); energy = w.energy().total; }
    w.step();
    scene.each?.(w, p);
    look(w);
    if (energy !== null) rise = Math.max(rise, w.energy().total - energy);
  }
  return { w, rise, tall: y[1] - y[0] };
}
function sane(w, wide = 5) {
  for (const b of w.bodies) assert.ok([b.x, b.y, b.a, b.vx, b.vy, b.w].every(Number.isFinite));
  for (const c of w.contacts) if (!c.joint) assert.ok(c.gap > -Math.max(0.02, wide / 250), `${1000 * c.gap} mm deep at ${w.time} s`);
  for (const j of w.joints) if (j.along) assert.ok(j.along.C > j.least - 1e-3 && j.along.C < j.most + 1e-3, `${j.along.C} of ${j.least} to ${j.most}`);
  for (const g of w.gases) assert.ok(g.b.y > g.a.y || g.length > 0.05);
}

for (const scene of scenes) {
  if (!planarWorld(scene.build(starting(scene), 1)).bodies.some(b => !b.still)) continue;
  test(`${scene.id}: pulled about and let go`, () => {
    const { x } = scene.view(starting(scene)), wide = x[1] - x[0]; // things may give by a 250th of the picture while they are torn at
    const { w, rise, tall } = handle(scene, 7919 + [...scene.id].reduce((sum, c) => 31 * sum + c.charCodeAt(0), 0) % 1e6, { look: world => { if (world.time % 0.05 < world.dt) sane(world, wide); } });
    assert.equal(w.lost, 0);
    // What drives, burns, gathers or is carried along may gain energy. Nothing else may, beyond a thousandth of lifting or throwing it all.
    if (w.motors.length || scene.each || w.bodies.some(b => b.moves || b.burns || b.sweeps)) return;
    const all = w.bodies.reduce((sum, b) => sum + (b.still ? 0 : b.m), 0);
    assert.ok(rise <= 0.001 * all * (9.81 * tall + speeds(w) ** 2), `gains ${rise} J`);
  });
}

test('a jammed chain with half a tonne on it does not blow up', () => {
  let fastest = 0;
  const { w } = handle(sceneOf('wrecker'), 7, { pulls: 6, end: 8, each: 1, from: 0.5, look: world => { if (world.time > 6) fastest = Math.max(fastest, speeds(world)); } });
  assert.equal(w.lost, 0);
  assert.ok(fastest < 40, `${fastest} m/s`);
});

test('the bar bridge can be broken, and its pieces fall', () => {
  const scene = sceneOf('truss'), w = planarWorld(scene.build(starting(scene)));
  w.run(0.5);
  w.hands = [{ body: w.bodies[9], at: [0, 0], x: 4, y: -2, stiff: 14 }];
  let fastest = 0;
  while (w.time < 4) { if (w.time > 1.5) w.hands = []; w.step(); scene.each(w); fastest = Math.max(fastest, speeds(w)); }
  assert.ok(w.joints.filter(j => j.kind === 'rod').length < 15);
  assert.ok(w.bodies.every(b => !b.weightless));
  assert.ok(planarWorld(w.describe()).bodies.every(b => !b.weightless)); // also after an undo, or from a link
  assert.ok(fastest < 60, `${fastest} m/s`);
});

for (const id of ['press', 'piston']) test(`${id}: whatever the guess and the sliders, the pistons stay in their cylinders`, () => {
  const scene = sceneOf(id), start = starting(scene), cases = [start];
  for (const [key, [, , low, high]] of Object.entries(scene.sliders)) cases.push({ ...start, [key]: low }, { ...start, [key]: high });
  for (const p of cases) for (const guess of scene.tries ? [0, scene.answer(p) / 5, scene.answer(p) * 5, 500] : [0]) {
    const w = planarWorld(scene.build(p, guess));
    while (w.time < 3) { w.step(); sane(w); }
    assert.equal(w.lost, 0);
  }
});

test('a loose pulley with a silly weight stops at the guide or on the floor', () => {
  const scene = sceneOf('tackle'), p = starting(scene);
  for (const guess of [0, 0.5, 40, 50]) {
    const w = planarWorld(scene.build(p, guess));
    while (w.time < 4) { w.step(); assert.ok(w.bodies[4].y < 2.2 && w.bodies[3].y < 2.6, `${guess} kg: ${w.bodies[4].y}`); }
    assert.ok(speeds(w) < 0.05);
  }
});

test('what a problem is about stays in the picture', () => {
  // These fly off for good. The lab stops the clock once they are gone.
  const leave = ['turntable', 'slingshot', 'rocket', 'raindrop', 'drag', 'superball'];
  for (const scene of scenes) {
    if (!scene.ask || leave.includes(scene.id)) continue;
    const p = starting(scene), guess = scene.answer(p), w = planarWorld(scene.build(p, guess)), { x, y } = scene.view(p, guess);
    while (w.time < 6) { w.step(); scene.each?.(w, p); }
    for (const b of w.bodies) if (!b.still && !b.given.unseen) assert.ok(b.x > x[0] && b.x < x[1] && b.y > y[0] && b.y < y[1], `${scene.id}: ${b.x}, ${b.y}`);
  }
});

test('the slinky hangs still until it is let go', () => {
  const scene = sceneOf('slinky'), w = planarWorld(scene.build({}));
  const before = w.bodies.map(b => b.y);
  while (w.time < 0.34) w.step();
  assert.ok(Math.max(...w.bodies.map((b, i) => Math.abs(b.y - before[i]))) < 1e-3);
});

test('a thing that is far lighter than what it is welded to still follows the hand', () => {
  const scene = sceneOf('drag'), w = planarWorld(scene.build(starting(scene))), sail = w.bodies[2], at = [0, 0.1], [x, y] = pointOf(sail, at);
  w.hands = [{ ...gripOf(w, sail, at), x: x + 0.3, y: y + 0.2, stiff: 14 }];
  for (let i = 0; i < 1500; i++) w.step();
  const [gx, gy] = pointOf(sail, at);
  assert.ok(Math.hypot(gx - x - 0.3, gy - y - 0.2) < 0.1, `${gx - x}, ${gy - y}`); // it sags by g/14² under the weight of the cat
});
