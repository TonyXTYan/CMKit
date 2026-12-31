// Moving things by hand while the time stands still, what goes along with what, and going back in time. The places and masses are checked against the plain geometry
// and mechanics of small machines, and the rest must hold in every scene.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planarWorld, pointOf } from '../js/planar.js';
import { endsOf, freeze, gripOf, shifted, thaw, together, turnedAbout } from '../labs/mechanics-sandbox/move.js';
import { sceneOf, scenes, starting } from '../labs/mechanics-sandbox/scenes.js';
import { tape } from '../labs/mechanics-sandbox/tape.js';

const { abs, cos, hypot, max, PI, sin } = Math;
const near = (a, b, off = 1e-9, words = '') => assert.ok(abs(a - b) <= off, `${words} ${a} is not ${b}`);
const built = scene => { const p = starting(scene); return planarWorld(scene.build(p, scene.first?.(p) ?? 1)); };
const places = w => w.bodies.map(b => [b.x, b.y, b.a]);
const apart = (a, b) => max(0, ...a.map((it, i) => hypot(it[0] - b[i][0], it[1] - b[i][1]) + abs(it[2] - b[i][2])));
const open = b => b.parts.some(part => part.kind === 'half');

test('a pinned bar turns until the grip is as near to the pointer as its circle lets it', () => {
  for (const [x, y] of [[1.2, 0.4], [-0.3, -2], [0.1, 0.05], [-1, 1.5]]) {
    const w = planarWorld({ bodies: [{ name: 'bar', shape: { box: [0.1, 1] }, at: [0, -0.5] }], joints: [{ kind: 'pin', a: {}, b: { body: 'bar' }, at: [0, 0] }] });
    const left = w.pull(w.bodies[0], [0, -0.3], [x, y], 60), [gx, gy] = pointOf(w.bodies[0], [0, -0.3]), d = hypot(x, y);
    near(gx, 0.8 * x / d, 1e-3); near(gy, 0.8 * y / d, 1e-3); near(left, abs(d - 0.8), 1e-6);
    assert.ok(w.settle() < 1e-10);
  }
});

test('two bars reach every place of their ring, and stop at its rim', () => {
  const make = () => planarWorld({ bodies: [{ name: 'a', shape: { box: [0.1, 1] }, at: [0, -0.5] }, { name: 'b', shape: { box: [0.1, 1] }, at: [0.4, -1.5] }],
    joints: [{ kind: 'pin', a: {}, b: { body: 'a' }, at: [0, 0] }, { kind: 'rod', a: { body: 'a', at: [0, -0.5] }, b: { body: 'b', at: [0, 0.5] }, length: 0.4 }] });
  for (let i = 0; i < 12; i++) {
    const w = make(), to = [1.5 * cos(i * PI / 6), 1.5 * sin(i * PI / 6)];
    let left;
    for (let k = 0; k < 10; k++) left = w.pull(w.bodies[1], [0, 0], to);
    assert.ok(left < 1e-6, `${left} at ${to}`);
    assert.ok(w.settle() < 1e-9);
  }
  const w = make();
  let left;
  for (let k = 0; k < 40; k++) left = w.pull(w.bodies[1], [0, 0], [3, 0]);
  near(left, 3 - 1.9, 1e-3); // 1 m of bar, 0.4 m of rod and half of the other bar
});

test('something free is only shifted, and a rope holds it at its length', () => {
  const w = planarWorld({ bodies: [{ shape: { box: [1, 0.2] }, at: [0, 0], angle: 0.3 }] });
  assert.ok(w.pull(w.bodies[0], [0.4, 0], [2, 1]) < 1e-9);
  assert.equal(w.bodies[0].a, 0.3);
  const tied = planarWorld({ bodies: [{ shape: { disc: 0.1 }, at: [0, -1] }] });
  tied.addJoint({ kind: 'rope', through: [{ at: [0, 0] }, { body: tied.bodies[0], at: [0, 0] }] });
  near(tied.pull(tied.bodies[0], [0, 0], [0.3, 0.4]), 0, 1e-9, 'slack'); // nearer than its length it goes slack
  for (let k = 0; k < 10; k++) tied.pull(tied.bodies[0], [0, 0], [3, 4]);
  near(tied.bodies[0].x, 0.6, 1e-3); near(tied.bodies[0].y, 0.8, 1e-3);
});

test('the first small pull moves things as little as their masses ask', () => {
  // Two masses on a rod along x, one of them pulled across it and along it. With the kinetic energy as the measure of a move, a pull f gives M⁻¹(f + λ G): along the rod both
  // go alike, across it the pulled one goes alone.
  const w = planarWorld({ bodies: [{ shape: { disc: 0.1 }, at: [0, 0], mass: 1, upright: true }, { shape: { disc: 0.1 }, at: [1, 0], mass: 3, upright: true }], joints: [] });
  w.addJoint({ kind: 'rod', a: { body: w.bodies[0], at: [0, 0] }, b: { body: w.bodies[1], at: [0, 0] } });
  w.pull(w.bodies[0], [0, 0], [1e-5, 1e-5], 1);
  near(w.bodies[1].x - 1, 1e-5, 2e-8); near(w.bodies[1].y, 0, 1e-9);
});

test('the mass that a hand feels', () => {
  const bar = planarWorld({ bodies: [{ shape: { box: [0.1, 1] }, at: [0, -0.5], mass: 2 }] });
  bar.addJoint({ kind: 'pin', a: {}, b: { body: bar.bodies[0] }, at: [0, 0] });
  const round = bar.bodies[0].inertia + 2 * 0.25; // about the pivot
  for (const d of [0.2, 0.5, 0.9]) near(bar.heft(bar.bodies[0], [0, 0.5 - d]), round / d ** 2, 1e-9 * round / d ** 2);
  const wheels = planarWorld({ bodies: [{ shape: { disc: 0.1 }, at: [0, 0], mass: 1 }, { shape: { disc: 0.4 }, at: [0.5, 0], mass: 5 }] }), [a, b] = wheels.bodies;
  for (const it of [a, b]) wheels.addJoint({ kind: 'pin', a: {}, b: { body: it }, at: [it.x, it.y] });
  wheels.addJoint({ kind: 'gear', a: { body: a }, b: { body: b }, ra: 0.1, rb: 0.4 });
  near(wheels.heft(a, [0.1, 0]), (a.inertia + b.inertia / 16) / 0.01, 1e-7); // a wheel four times as large turns a quarter as fast
  const steps = [planarWorld(wheels.describe()), planarWorld(wheels.describe())];
  steps.forEach((w, i) => { for (let k = 0; k < 100; k++) { w.step(); if (i) w.heft(w.bodies[0], [0.1, 0]); } });
  assert.deepEqual(places(steps[0]), places(steps[1])); // looking changes nothing
});

for (const scene of scenes) test(`${scene.id}: what stands still can be moved and put back`, () => {
  const w = built(scene);
  for (let i = 0; i < 60; i++) w.step();
  const from = freeze(w), { x } = scene.view(starting(scene), 1), wide = x[1] - x[0];
  const things = [...w.bodies.filter(b => b.still && !open(b) && !b.ghost && !b.given.unseen), ...endsOf(w, from.all).filter(it => !['slide', 'gas'].includes(it.kind))].slice(0, 6);
  for (const it of things) {
    const group = together(w, it, from.all);
    if (group.stuck) { assert.match(group.stuck, /water|moves by itself/); continue; }
    const by = [0.05 * wide, 0.03 * wide], there = thaw(from, planarWorld, shifted(from.all, group, by));
    assert.ok(there.settle() < 1e-6, `${it.kind ?? 'body'} tears a joint`);
    for (const i of group.bodies) { near(there.bodies[i].x - w.bodies[i].x, by[0], 1e-6 * wide); near(there.bodies[i].y - w.bodies[i].y, group.flat ? 0 : by[1], 1e-6 * wide); }
    const back = thaw(from, planarWorld, shifted(from.all, group, [0, 0]));
    assert.ok(apart(places(back), places(w)) < 1e-6 * wide);
    if (!group.stiff && it.still) {
      const round = thaw(from, planarWorld, turnedAbout(from.all, group, [it.x, it.y], 0.2)), i = w.bodies.indexOf(it);
      near(round.bodies[i].x, it.x, 1e-9 * wide); near(round.bodies[i].a, it.a + 0.2, 1e-12);
    }
    for (let i = 0; i < 40; i++) { there.step(); scene.each?.(there, starting(scene)); }
    assert.ok(there.bodies.every(b => [b.x, b.y, b.a].every(Number.isFinite)) && !there.lost);
  }
});

test('a pendulum hangs on its pivot, a block stands on its ramp, a gearbox keeps its axles, and a tank its water', () => {
  const group = (id, pick) => { const w = built(sceneOf(id)); w.step(); const it = pick(w); return [together(w, it), w]; };
  const [pivot, triple] = group('triple', w => endsOf(w)[0]);
  assert.equal(pivot.bodies.size, triple.bodies.length);
  const [ramp] = group('ramp', w => w.bodies[0]);
  assert.deepEqual([...ramp.bodies].sort(), [0, 2]);
  assert.equal(group('reduction', w => endsOf(w)[0])[0].ends.length, 12);
  const [tank] = group('reaction', w => w.bodies.findLast(b => b.still && !b.ghost && !open(b)));
  assert.equal(tank.pools.length, 1);
  assert.ok(tank.flat); // its floor is the ground
  assert.match(group('toybox', w => w.bodies.find(b => b.still && !open(b)))[0].stuck, /water/);
});

test('a hand is strong enough for what hangs on it, and never so strong that it rings', () => {
  for (const scene of scenes) {
    const w = built(scene);
    for (const b of w.bodies.filter(it => !it.still).slice(0, 10)) {
      const { body, at, m } = gripOf(w, b, [0, 0]), [x, y] = pointOf(body, at);
      assert.ok(m >= b.m && Number.isFinite(m), scene.id);
      assert.ok(hypot(x - b.x, y - b.y) < 1e-9 * (1 + hypot(x, y)));
      assert.ok(28 * m * w.dt <= 0.5 * body.m + 1e-9 || m === body.m, scene.id);
    }
  }
});

test('going back in time gives what was there, in every scene', () => {
  for (const scene of scenes.filter((_, i) => i % 3 === 0 || ['truss', 'raindrop', 'driven', 'everything'].includes(scenes[i].id))) {
    const p = starting(scene), w = built(scene), film = tape(planarWorld), step = it => { it.step(it.dt); scene.each?.(it, p); }, seen = new Map();
    while (w.time < 0.9) { film.note(w); step(w); seen.set(w.time.toFixed(6), places(w)); }
    film.note(w, true);
    for (const time of [0.1, 0.4, 0.62, 0.9]) {
      const then = film.at(time, step, Infinity), was = seen.get(then.time.toFixed(6));
      near(then.time, time, w.dt, scene.id);
      assert.ok(was && was.length === then.bodies.length, scene.id);
      assert.ok(apart(places(then), was) < 1e-4, `${scene.id} at ${time}: ${apart(places(then), was)}`);
    }
    assert.ok(film.marks <= 6);
  }
});

test('what a scene does once is not done again after going back', () => {
  for (const scene of scenes.filter(it => it.each)) {
    const p = starting(scene), w = built(scene), step = it => { it.step(it.dt); scene.each(it, p); }, end = scene.id === 'overboard' ? 5 : 1.6;
    while (w.time < end) {
      if (Math.floor(w.time / 0.5) !== Math.floor((w.time - w.dt) / 0.5) && w.time > 0.1) {
        const again = thaw(freeze(w), planarWorld), on = thaw(freeze(w), planarWorld);
        const speeds = it => it.bodies.map(b => [b.vx, b.vy]), was = speeds(w);
        step(again); step(w);
        assert.equal(again.bodies.length, w.bodies.length, scene.id);
        speeds(again).forEach((v, i) => assert.ok(hypot(v[0] - w.bodies[i].vx, v[1] - w.bodies[i].vy) < 0.01, `${scene.id} at ${w.time}: body ${i} went from ${was[i]} to ${v} and not ${[w.bodies[i].vx, w.bodies[i].vy]}`));
        assert.equal(on.time, again.time - again.lastStep);
      } else step(w);
    }
  }
});

test('the last twenty seconds are kept, a change by hand is a mark, and nothing is stepped again under a hand', () => {
  const w = planarWorld({ dt: 0.01, bodies: [{ shape: { disc: 0.1 }, at: [0, 0], v: [1, 0] }] }), film = tape(planarWorld), step = it => it.step();
  while (w.time < 30) { film.note(w); w.step(); }
  assert.ok(film.from > 9.5 && film.from <= 10.01 && film.marks < 90);
  near(film.at(20, step).bodies[0].x, 20, 0.02);
  near(film.at(3, step).time, film.from, 1e-9); // no further back than that
  assert.equal(film.short, null);
  film.at(20.2, step, 0);
  near(film.short, 20.2); // no time to step at all
  w.bodies[0].x = 100;
  film.changed();
  film.note(w);
  near(film.to, w.time);
  w.hands = [{ body: w.bodies[0], at: [0, 0], x: 100, y: 5, stiff: 14 }];
  for (let i = 0; i < 40; i++) { film.note(w); w.step(); }
  let steps = 0;
  const then = film.at(w.time - 0.17, () => { steps++; });
  assert.equal(steps, 0);
  near(then.time, w.time - 0.17, 0.03);
  film.cut(25);
  assert.ok(film.to < 25.001);
});

test('a link, which is the frozen world as text, goes on where it was and does nothing twice', () => {
  for (const [id, body] of [['overboard', 4], ['everything', 0]]) {
    const scene = sceneOf(id), p = starting(scene), w = planarWorld(scene.build(p, 1));
    while (w.time < 4.5) { w.step(); scene.each?.(w, p); }
    const text = JSON.stringify({ ...freeze(w), forces: undefined }), again = thaw(JSON.parse(text), planarWorld);
    assert.equal(again.time, w.time);
    for (let i = 0; i < 200; i++) for (const it of [w, again]) { it.step(); scene.each?.(it, p); }
    assert.ok(hypot(again.bodies[body].vx - w.bodies[body].vx, again.bodies[body].vy - w.bodies[body].vy) < 0.05, id);
  }
});

test('the last seconds come back when a file that was opened is undone', () => {
  const w = planarWorld({ dt: 0.01, bodies: [{ shape: { disc: 0.1 }, at: [0, 0], v: [1, 0] }] }), film = tape(planarWorld), step = it => it.step();
  while (w.time < 5) { film.note(w); w.step(); }
  const kept = film.out(), marks = film.marks, to = film.to;
  film.clear();
  const other = planarWorld({ dt: 0.01, bodies: [{ shape: { disc: 0.1 }, at: [50, 0], v: [0, 0] }] });
  while (other.time < 30) { film.note(other); other.step(); }
  near(film.at(28, step).bodies[0].x, 50);
  film.put(kept);
  assert.equal(film.marks, marks);
  near(film.to, to);
  near(film.at(2, step).bodies[0].x, 2, 0.02);
  film.cut(3); // and what is done to the tape later leaves alone what was taken out
  assert.equal(kept.marks.length, marks);
});
