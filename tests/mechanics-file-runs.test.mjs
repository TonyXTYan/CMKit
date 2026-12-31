// Whatever a scene comes to by itself can be saved and opened again: each one runs for 30 seconds, and ten times on the way a file has to bring back the same world, which
// goes on the same way. The scenes are shared out among the processors, because they take two minutes together.
import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import test from 'node:test';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { planarWorld } from '../js/planar.js';
import { read, write } from '../labs/mechanics-sandbox/file.js';
import { freeze, thaw } from '../labs/mechanics-sandbox/move.js';
import { sceneOf, scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const state = w => w.bodies.map(b => [b.x, b.y, b.a, b.vx, b.vy, b.w]);
/** What went wrong with a scene, and when. */
function run(id) {
  const scene = sceneOf(id), numbers = starting(scene), world = planarWorld(scene.build(numbers, scene.first?.(numbers) ?? 0)), wrong = [];
  for (let time = 3; time <= 30; time += 3) {
    while (world.time < time) { world.step(); scene.each?.(world, numbers); }
    const now = freeze(world);
    try {
      const [a, b] = [now, read(write({ scene, numbers, world: now })).world].map(it => thaw(it, planarWorld));
      assert.deepEqual(state(b), state(a));
      for (let i = 0; i < 20; i++) for (const w of [a, b]) { w.step(); scene.each?.(w, numbers); }
      assert.deepEqual(state(b), state(a));
    } catch (error) { wrong.push(`${time} s: ${error.message.slice(0, 200)}`); }
  }
  return wrong;
}

if (isMainThread) {
  const waiting = new Map(scenes.map(({ id }) => { let done; const it = new Promise(then => { done = then; }); return [id, { it, done }]; }));
  const first = ['everything', 'jelly', 'chain', 'fan', 'bridge'], ids = [...first, ...scenes.map(s => s.id).filter(id => !first.includes(id))]; // the slowest ones first
  for (let i = 0; i < Math.min(4, availableParallelism()); i++) {
    const worker = new Worker(new URL(import.meta.url)), next = () => { const id = ids.shift(); if (id) worker.postMessage(id); else worker.terminate(); };
    worker.on('message', ({ id, wrong }) => { waiting.get(id).done(wrong); next(); });
    worker.on('error', error => { throw error; });
    next();
  }
  for (const { id, name } of scenes) test(`${name}: can be saved and opened at any time in 30 seconds`, async () => { assert.deepEqual(await waiting.get(id).it, []); });
  test('the gears of the toy box keep turning', () => {
    const scene = sceneOf('toybox'), world = planarWorld(scene.build(starting(scene), 0)), gear = world.bodies.filter(b => b.given.teeth)[1];
    for (let time = 5; time <= 60; time += 5) {
      while (world.time < time) world.step();
      assert.ok(Math.abs(gear.w) > 0.5, `${gear.w} rad/s after ${time} s`);
    }
  });
} else parentPort.on('message', id => parentPort.postMessage({ id, wrong: run(id) }));
