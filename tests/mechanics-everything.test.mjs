// "Everything moves everything" says three things about itself: that it holds every mechanism of the engine, that a nudge anywhere reaches
// everything, and that nothing but its motor, its rocket and its snow can make its energy grow. All three are tried here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { apart, cellDrives, everything, twins } from '../labs/mechanics-sandbox/everything.js';
import { lightOn } from '../labs/mechanics-sandbox/shine.js';

const step = world => { world.step(); cellDrives(world); };
const until = (world, end) => { while (world.time < end) step(world); return world; };

test('it holds every kind of joint and force that the engine has', () => {
  const it = everything(), engine = readFileSync(new URL('../js/planar.js', import.meta.url), 'utf8');
  // The kinds of joint are read from the engine itself, so a new one is missed here until it is in the scene.
  const kinds = new Set([...engine.slice(engine.indexOf('world.addJoint ='), engine.indexOf('world.addSpring =')).matchAll(/kind === '(\w+)'/g)].map(m => m[1]));
  assert.equal(kinds.size, 8);
  assert.deepEqual([...kinds].filter(kind => !it.joints.some(j => j.kind === kind)), []);
  for (const key of ['springs', 'pools', 'gases', 'motors', 'lamps']) assert.ok(it[key].length > 0, key);
  for (const key of ['air', 'whirl', 'attraction']) assert.ok(it[key], key);
  for (const key of ['burns', 'sweeps', 'sticky', 'glass', 'bounce', 'friction', 'teeth', 'upright']) assert.ok(it.bodies.some(b => b[key]), key);
  assert.ok(it.joints.some(j => j.breaks) && it.joints.some(j => j.least) && it.joints.some(j => j.slack) && it.joints.some(j => j.through?.some(p => p.grip)) && it.springs.some(s => s.pullsOnly) && it.springs.some(s => s.damping));
  // Two are left out: things that are shaken take no notice of what pushes back, and a turning floor is for a world seen from above.
  assert.ok(!it.turning && !it.bodies.some(b => b.moves));
});

test('a nudge to any part moves every other by more than a millimetre within three and a half seconds', () => {
  // From one moment. From others the cat that sits on the jelly, or the raft, can take five seconds or more.
  // Without the attraction, which would link every pair directly. What is left goes from part to part.
  const base = until(planarWorld(everything({ pull: 0 })), 3), free = base.bodies.map((_, i) => i).filter(i => !base.bodies[i].still);
  const some = free.filter(i => !/jelly [123]/.test(base.bodies[i].given.part)); // four of the twelve lumps of the jelly are enough
  assert.equal(some.length, free.length - 9);
  // The run without a nudge is the same for all, so it is written down once, every 20 ms.
  const now = base.describe(), again = () => Object.assign(planarWorld(now), { time: base.time, seen: base.seen }), calm = again(), line = [];
  for (let k = 0; k < 175; k++) { for (let n = 0; n < 10; n++) step(calm); line.push(calm.bodies.map(({ x, y, a }) => ({ x, y, a }))); }
  for (const index of some) {
    const [a] = twins(base, planarWorld, index), left = new Set(free);
    left.delete(index);
    for (let k = 0; left.size && k < line.length; k++) { for (let n = 0; n < 10; n++) step(a); for (const i of left) if (apart(a.bodies[i], line[k][i]) > 1e-3) left.delete(i); }
    assert.deepEqual([...left].map(i => a.bodies[i].given.part), [], `after a nudge to the ${a.bodies[index].given.part}`);
  }
  // One that is left alone once more stays the same to the last digit, so what was measured is the nudge.
  const b = again();
  for (let k = 0; k < 50; k++) for (let n = 0; n < 10; n++) step(b);
  for (const i of free) assert.equal(apart(b.bodies[i], line[49][i]), 0);
});

test('it can be nudged after its rocket has burnt out', () => {
  const plan = everything();
  plan.bodies.find(b => b.burns).burns.fuel = 0.001;
  const world = until(planarWorld(plan), 0.3), [a, b] = twins(world, planarWorld, world.bodies.findIndex(it => !it.still));
  assert.equal(world.bodies.find(it => it.burns).burns.fuel, 0);
  for (const w of [a, b]) until(w, 0.4);
  assert.ok(apart(a.bodies.find(it => it.burns), b.bodies.find(it => it.burns)) > 0);
});

test('without motor, rocket and snow its energy only goes down', () => {
  const world = planarWorld(everything({ driven: false }));
  let least = world.energy().total, rise = 0;
  const all = least;
  while (world.time < 6) { world.step(); const now = world.energy().total; rise = Math.max(rise, now - least); least = Math.min(least, now); }
  assert.ok(rise < 0.5, `${rise} J`);
  assert.ok(least < all - 50);
});

test('the light on the cell sets the speed of the motor', () => {
  const world = planarWorld(everything()), cell = world.bodies.find(b => b.given.part === 'light cell'), [motor] = world.motors;
  assert.ok(lightOn(world, cell) > 0.8);
  const [lamp] = world.lamps;
  lamp.angle = Math.PI / 2;
  assert.equal(lightOn(world, cell), 0);
  until(world, 1);
  assert.ok(Math.abs(motor.speed - 11) < 0.1);
});

test('it goes on inside its box', () => {
  const world = planarWorld(everything()), frame = world.bodies.find(b => b.given.part === 'frame');
  let low = Infinity, high = -Infinity;
  while (world.time < 25) {
    step(world);
    if (world.time > 15) { low = Math.min(low, frame.y); high = Math.max(high, frame.y); }
    for (const b of world.bodies) if (!b.still) assert.ok(Math.abs(b.x) < 6.6 && b.y > 0 && b.y < 8.5, `${b.given.part} at ${b.x}, ${b.y}`);
  }
  assert.equal(world.lost, 0);
  assert.ok(high - low > 0.1);
});
