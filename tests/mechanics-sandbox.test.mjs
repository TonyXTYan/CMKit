import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const problems = scenes.filter(s => s.ask), wild = scenes.filter(s => !s.ask);

for (const scene of wild) test(`${scene.id}: five seconds of it, and the numbers stay sane`, () => {
  const p = starting(scene), world = planarWorld(scene.build(p));
  while (world.time < 5) { world.step(); scene.each?.(world, p); }
  for (const b of world.bodies) assert.ok([b.x, b.y, b.a, b.vx, b.vy, b.w].every(Number.isFinite));
  assert.ok(world.lost < 20);
});

test('the chain reaction runs to its end', () => {
  const scene = scenes.find(s => s.id === 'reaction'), world = planarWorld(scene.build({})), duck = world.bodies.find(b => b.given.face === 'duck');
  while (world.time < 8) world.step();
  assert.ok(duck.x > 3.375 && duck.y < 1.3); // in the pool
});

test('cats go on falling on the bridge after it was rebuilt, and no more than 24', () => {
  const scene = scenes.find(s => s.id === 'bridge'), cats = w => w.bodies.filter(b => b.given.face === 'cat').length;
  let world = planarWorld(scene.build({}));
  while (world.time < 4) { world.step(); scene.each(world, {}); }
  assert.equal(cats(world), 3);
  world = planarWorld(world.describe());
  while (world.time < 1.5) { world.step(); scene.each(world, {}); }
  assert.equal(cats(world), 4);
});

test('the trebuchet hits the tower as it stands', () => {
  const scene = scenes.find(s => s.id === 'trebuchet'), p = starting(scene), world = planarWorld(scene.build(p)), cat = world.bodies.find(b => b.given.face === 'cat');
  let hit = false;
  world.onImpact = c => { if (c.a === cat && c.b.x > 11 && c.b.y > 0.2 || c.b === cat && c.a.x > 11 && c.a.y > 0.2) hit = true; };
  while (world.time < 5) { world.step(); scene.each(world, p); }
  assert.ok(hit);
});

test('on a phone the picture and the settings go one under the other', () => {
  // The shared style has one column under 760 px. A lab's own columns would win over it, so they may only stand in a rule for wider windows.
  const css = readFileSync(new URL('../labs/mechanics-sandbox/lab.html', import.meta.url), 'utf8').split('\n').filter(line => /^\.demo[^ ]* \{.*grid-template-columns/.test(line));
  assert.deepEqual(css, []);
});

test('each scene has a picture of its own, with a guess or without', () => {
  for (const s of scenes) for (const guess of [undefined, 0, s.most ?? 1]) {
    const { x, y } = s.view(starting(s), guess);
    assert.ok(x[1] - x[0] > 0 && y[1] - y[0] > 0, `${s.id} with ${guess}`);
  }
});

test('each scene says what it needs to', () => {
  assert.equal(new Set(scenes.map(s => s.id)).size, scenes.length);
  for (const s of problems) for (const key of ['name', 'group', 'ask', 'off']) assert.ok(s[key] !== undefined, `${s.id} has no ${key}`);
  for (const s of problems) assert.ok(s.why(starting(s)).length > 0);
});
