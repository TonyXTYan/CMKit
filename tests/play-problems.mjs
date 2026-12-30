import assert from 'node:assert/strict';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { shuffled, starting } from '../labs/mechanics-sandbox/scenes.js';

// What the lab does when someone presses play: build the scene and watch it until it has an answer.
function play(scene, p) {
  if (scene.tries) return scene.measure(p)();
  const world = planarWorld(scene.build(p, scene.answer(p))), read = scene.measure(p);
  let found;
  for (let i = 0; found === undefined && i < 400000; i++) { world.step(); scene.each?.(world, p); found = read(world); }
  return found;
}
export const playProblems = scenes => scenes.forEach(scene => test(`${scene.id}: the sandbox and the formula agree wherever the sliders go`, () => {
  const start = starting(scene), cases = [start];
  for (const [key, [, , low, high]] of Object.entries(scene.sliders)) cases.push({ ...start, [key]: low }, { ...start, [key]: high });
  // Every corner too, where all of them are at an end.
  const keys = Object.entries(scene.sliders);
  for (let i = 0; i < 2 ** keys.length; i++) cases.push(Object.fromEntries(keys.map(([key, [, , low, high]], k) => [key, i >> k & 1 ? high : low])));
  // And three times what "New numbers" could give, the same ones each time.
  let seed = 7;
  for (let i = 0; i < 3; i++) cases.push({ ...start, ...shuffled(scene, () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }) });
  for (const p of cases) {
    const answer = scene.answer(p), found = play(scene, p), off = Math.abs(found - answer) / (Math.abs(answer) || 1);
    assert.ok(off <= scene.off, `${JSON.stringify(p)}: ${found} instead of ${answer}`);
  }
}));
