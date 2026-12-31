// The sandbox as a file. What comes back has to be what was saved, to the last digit, and it has to go on the same way. A file can come from anyone, so whatever isn't
// right in one has to be found before anything is opened.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { FORMAT, LARGEST, read, sound, VERSION, write } from '../labs/mechanics-sandbox/file.js';
import { freeze, thaw } from '../labs/mechanics-sandbox/move.js';
import { sceneOf, scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const state = w => w.bodies.map(b => [b.x, b.y, b.a, b.vx, b.vy, b.w]);
const onward = (w, scene, p, steps) => { for (let i = 0; i < steps; i++) { w.step(w.dt); scene.each?.(w, p); } return w; };
const saved = (id, steps = 40, numbers = {}) => {
  const scene = sceneOf(id), p = { ...starting(scene), ...numbers }, w = onward(planarWorld(scene.build(p, scene.first?.(p) ?? 1)), scene, p, steps);
  return { scene, numbers: p, guess: null, edited: false, world: freeze(w) };
};

for (const scene of scenes) test(`${scene.name}: goes on from a file as it does from an undo`, () => {
  const it = saved(scene.id, scene.id === 'raindrop' ? 200 : 60), back = read(write(it));
  assert.equal(back.scene, scene);
  assert.deepEqual(back.numbers, it.numbers);
  assert.deepEqual(back.world, JSON.parse(JSON.stringify(it.world)), 'every digit');
  const a = onward(thaw(it.world, planarWorld), scene, it.numbers, 25), b = onward(thaw(back.world, planarWorld), scene, it.numbers, 25);
  assert.deepEqual(state(b), state(a));
  assert.equal(b.time, a.time);
});

test('the numbers and the guess can be read by eye, and a number can be changed by hand', () => {
  const [key, [, , low, high]] = Object.entries(sceneOf('pendulum').sliders)[0], text = write({ ...saved('pendulum', 5, { [key]: high }), guess: 2.5, edited: true }), it = JSON.parse(text);
  assert.deepEqual([it.format, it.version, it.scene, it.numbers[key], it.guess, it.edited], [FORMAT, VERSION, 'pendulum', high, 2.5, true]);
  assert.match(text, new RegExp(`^  "numbers": \\{\\n    "${key}": ${high}`, 'm'));
  assert.equal(read(text.replace(`"${key}": ${high}`, `"${key}": ${low}`)).numbers[key], low);
});

test('everything that can be built by hand comes back', () => {
  const scene = sceneOf('empty') ?? scenes[0], p = starting(scene), w = planarWorld(scene.build(p, 1)), colours = ['#cfeaf5', 'hsl(24 85% 65%)', 3];
  const [a, b, c] = colours.map((colour, i) => w.addBody({ shape: i ? { box: [0.3, 0.2] } : { disc: 0.2 }, at: [i, 6], density: 600, friction: 0.4, bounce: 0.3, colour, ...(i === 1 ? { face: 'cat' } : i === 2 ? { glass: 1.52, abbe: 45 } : {}) }));
  w.addBody({ shape: { polygon: [[3, 6], [3.5, 6], [3.3, 6.4]] }, at: [0, 0], density: 900 });
  w.addSpring({ a: { body: a }, b: { body: b }, k: 40, damping: 1 });
  w.addJoint({ kind: 'rod', a: { body: b, at: [0, 0] }, b: { body: c, at: [0, 0] } });
  w.addJoint({ kind: 'rope', through: [{ at: [2, 9] }, { body: c, at: [0, 0] }] });
  w.addJoint({ kind: 'pin', a: {}, b: { body: a }, at: [0, 6] });
  w.addMotor({ body: a, speed: 4, torque: 10 });
  w.addPool({ x: [20, 22], bottom: 0, level: 1 });
  w.lamps.push({ at: [0, 2], angle: 0.3 });
  onward(w, scene, p, 20);
  const back = thaw(read(write({ scene, numbers: p, edited: true, world: freeze(w) })).world, planarWorld);
  for (const key of ['bodies', 'joints', 'springs', 'motors', 'pools', 'lamps']) assert.equal(back[key].length, w[key].length, key);
  assert.deepEqual(state(back), state(thaw(freeze(w), planarWorld)));
});

test('a file that isn’t right is refused, with words that say why', () => {
  const good = JSON.parse(write({ ...saved('everything', 60), guess: 1 })), other = JSON.parse(write(saved('pendulum')));
  const says = (words, change, base = good) => { const it = structuredClone(base); const next = change(it) ?? it; assert.throws(() => read(typeof next === 'string' ? next : JSON.stringify(next)), error => { assert.match(error.message, words); return true; }, change.toString()); };
  for (const text of ['', 'hello', '[]', 'null', '7', '{}', '"cmkit-sandbox"', '{"format":"joule-box","version":1}']) says(/isn’t a file from the sandbox/, () => text);
  for (const version of [0, 2, '1', null]) says(/another version/, it => { it.version = version; });
  for (const scene of ['nowhere', '__proto__', 'constructor', 7, null]) says(/scene that isn’t here/, it => { it.scene = scene; });
  says(/too large/, () => ' '.repeat(LARGEST + 1));
  const damage = [
    it => { delete it.world; }, it => { delete it.numbers; }, it => { it.more = 1; }, it => { it.edited = 'yes'; }, it => { it.guess = 'a'; }, it => { it.guess = 1e99; }, it => { it.world.time = -1; },
    it => { it.world.all = null; }, it => { it.world.all.bodies = {}; }, it => { it.world.all.bodies.pop(); }, it => { it.world.forces.pop(); }, it => { it.world.forces[0] = [0, 0]; },
    it => { it.world.all.dt = 0; }, it => { it.world.all.dt = 1e-9; }, it => { it.world.all.dt = 1; }, it => { it.world.all.gravity = null; }, it => { it.world.all.attraction = 5; },
    it => { it.world.all.bodies[0].name = it.world.all.bodies[1].name; }, it => { it.world.all.bodies[0].name = 5; }, it => { it.world.all.bodies.find(b => b.mass).mass = 0; },
    it => { it.world.all.bodies.find(b => b.mass).mass = -3; }, it => { it.world.all.bodies.find(b => b.v).v[0] = '1'; }, it => { it.world.all.bodies.find(b => b.v).v = [1, 2, 3]; },
    it => { it.world.all.bodies[0].at = [null, 0]; }, it => { it.world.all.bodies[0].shape = { disc: -1 }; }, it => { it.world.all.bodies[0].shape = { blob: 1 }; }, it => { it.world.all.bodies[0].shape = {}; },
    it => { it.world.all.bodies[0].shape = []; }, it => { it.world.all.bodies[0].shape = { polygon: [[0, 0], [1, 1]] }; }, it => { it.world.all.bodies[0].shape = { polygon: [[0, 0], [1, 1], [2, 2]] }; },
    it => { it.world.all.bodies[0].shape = { polygon: Array.from({ length: 600 }, (_, i) => [Math.cos(i / 100), Math.sin(i / 100)]) }; }, it => { it.world.all.bodies[0].colour = 'url(#a)'; }, it => { it.world.all.bodies[0].colour = 1.5; },
    it => { it.world.all.bodies[0].label = 'a'.repeat(500); }, it => { it.world.all.bodies[0].label = {}; }, it => { it.world.all.bodies[0].teeth = 1e9; }, it => { it.world.all.bodies[0].trail = true; it.world.all.bodies[0].trailLength = 1e12; },
    it => { it.world.all.bodies[0].face = '<img>'; }, it => { it.world.all.bodies[0].unknown = 1; }, it => { it.world.all.bodies = Array(4000).fill(it.world.all.bodies[0]); },
    it => { it.world.all.joints[0].kind = 'glue'; }, it => { it.world.all.joints[0].b.body = 'nobody'; }, it => { it.world.all.joints.push({ kind: 'rope' }); }, it => { it.world.all.joints.find(j => j.kind === 'pin').a.at[0] += 1; }, it => { it.world.all.joints.find(j => j.kind === 'rope').slack = -1; }, it => { it.world.all.joints.find(j => j.most !== undefined).most = -1000; }, it => { it.world.all.springs[0].k = null; },
    it => { it.world.all.springs[0].a = 3; }, it => { it.world.all.motors[0].body = 'nobody'; }, it => { it.world.all.pools[0].x = [1, 0]; }, it => { it.world.all.lamps = [{ at: [0, 0] }]; }, it => { it.world.all.lamps = 4; }, it => { it.world.all.lamps[0].body = 'nobody'; },
    it => { it.world.seen = 'a'; }, it => { it.world.pushed = 1; }, it => { it.world.way = 3; }, it => { it.world.way = [[0]]; }, it => JSON.stringify(it).replace('"world":{', '"world":{"__proto__":{"a":1},'),
  ];
  for (const change of damage) says(/^This file is damaged, so it can’t be opened\.$/, change);
  const key = Object.keys(other.numbers)[0];
  says(/damaged/, it => JSON.stringify(it).replace('"numbers":{', '"numbers":{"__proto__":{"a":1},'), other);
  for (const value of [1e9, -1e9, null, '1']) says(/damaged/, it => { it.numbers[key] = value; }, other);
  read(JSON.stringify(good)); // and it was good before
  assert.equal({}.a, undefined);
});

test('what a scene has drawn on its way comes back too', () => {
  const scene = sceneOf('thrown'), p = starting(scene), w = planarWorld(scene.build(p, 1));
  for (let i = 0; i < 40 && !(w.way?.length > 5); i++) { onward(w, scene, p, 60); scene.marks(p, w); }
  assert.ok(w.way.length > 5);
  assert.deepEqual(read(write({ scene, numbers: p, world: freeze(w) })).world.way, w.way);
});

test('a shape with no area is refused, and is not taken for a body that nothing holds', () => {
  for (const polygon of [[[0, 0], [1, 1], [2, 2]], [[0, 0], [1, 0], [0, 0], [1, 0]], [[0, 0], [1e-8, 0], [0, 1e-8]]]) assert.throws(() => planarWorld({ bodies: [{ shape: { polygon } }] }), RangeError);
  // A small one far from its origin has one, whichever way round and with a dent or not.
  for (const polygon of [[[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], [[0, 0], [0.2, 0], [0.2, 0.2], [0.1, 0.05], [0, 0.2]]]) for (const order of [polygon, [...polygon].reverse()]) {
    const [here, far] = [0, 1e7].map(d => planarWorld({ bodies: [{ shape: { polygon: order.map(([x, y]) => [x + d, y + d]) }, density: 1 }] }).bodies[0]);
    assert.ok(Math.abs(far.m / here.m - 1) < 1e-6, `${far.m} ${here.m}`);
  }
});

test('a world that no file could bring back isn’t saved', () => {
  const it = saved('pendulum');
  it.world.all.bodies[0].at = [NaN, 0];
  assert.throws(() => write(it), /damaged/);
});

test('what a link holds is checked in the same way', () => {
  const { world, scene, numbers } = saved('everything'), short = JSON.parse(JSON.stringify({ ...world, forces: undefined }, (key, value) => typeof value === 'number' ? Number(value.toPrecision(7)) : value));
  assert.equal(sound(short, scene, numbers), short);
  assert.ok(sound({ all: short.all, time: 0 }, scene, numbers));
  assert.throws(() => sound({ all: { ...short.all, dt: 1e-12 }, time: 0 }, scene, numbers));
});

// What the engine and the scenes ask of a description, against what a file may have: a new word needs a place in both.
test('every word that a description can have may stand in a file', () => {
  const folder = new URL('../labs/mechanics-sandbox/', import.meta.url), files = [new URL('../js/planar.js', import.meta.url), ...readdirSync(folder).filter(it => it.endsWith('.js') && it !== 'file.js').map(it => new URL(it, folder))];
  const asked = new Set(files.flatMap(it => [...readFileSync(it, 'utf8').matchAll(/\bgiven\??\.([a-zA-Z]+)/g)].map(m => m[1]))), known = readFileSync(new URL('file.js', folder), 'utf8');
  assert.ok(asked.size > 50);
  assert.deepEqual([...asked].filter(word => !new RegExp(`\\b${word}\\b[:,]`).test(known)), []);
});

test('a rope that a motor winds in against something stuck can still be saved, however far it gives way', () => {
  const scene = sceneOf('toybox'), p = starting(scene), given = scene.build(p, 0);
  given.bodies.find(b => b.layer === 'gears' && !b.teeth).layer = null; // now it is caught between the gears
  const w = planarWorld(given);
  while (w.time < 12) onward(w, scene, p, 1);
  const rope = w.joints.find(j => j.pulls), same = () => {
    const it = read(write({ scene, numbers: p, world: freeze(w) })).world;
    assert.deepEqual(state(thaw(it, planarWorld)), state(thaw(freeze(w), planarWorld)));
    return it;
  };
  assert.ok(rope.rows[0].C > 0.03, 'it has given way');
  assert.equal(same().apart, undefined);
  rope.rest -= 0.5;
  rope.measure(); // as if it had gone on for very long
  const far = same();
  assert.ok(far.apart > 0.5 && far.apart < 0.7, `${far.apart} m`);
  assert.ok(sound(JSON.parse(JSON.stringify(far, (key, value) => typeof value === 'number' ? Number(value.toPrecision(7)) : value)), scene, p)); // as a link has it
  assert.throws(() => sound({ ...far, apart: undefined }, scene, p)); // without its word for it, no file is opened with that
  rope.rest -= 20;
  rope.measure();
  assert.ok(same().apart > 20);
});
