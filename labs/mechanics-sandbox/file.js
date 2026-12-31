// The sandbox as a file: the scene, its numbers, the guess, and the whole world at the moment that it was saved, to the last digit. The world goes on from a file as
// it does from a mark of the tape or an undo, for all three are what `freeze` in move.js gives.
//
// A file can come from anyone, and so can a link with something built in it. So every number has to be in its range, every name has to be one that is known here, and
// the world has to be built and to move before the page takes it. Nothing here touches the page.
import { planarWorld } from '../../js/planar.js';
import { thaw } from './move.js';
import { sceneOf, starting } from './scenes.js';

export const FORMAT = 'cmkit-sandbox', VERSION = 1, LARGEST = 2e7; // letters in a file
const DAMAGED = 'This file is damaged, so it can’t be opened.';
const wrong = words => { throw new Error(words); };

// --- what may stand in a file ---------------------------------------------------------------------------------------------
// Each of these takes a value, and stops with an error where it isn't right.
const need = yes => { if (!yes) wrong(DAMAGED); };
const from = (low, high) => it => need(typeof it === 'number' && it >= low && it <= high);
const whole = (low, high) => it => need(Number.isInteger(it) && it >= low && it <= high);
const yes = it => need(typeof it === 'boolean');
const words = it => need(typeof it === 'string' && it.length <= 80);
const one = (...all) => it => need(all.includes(it));
const or = (...all) => it => need(all.some(check => { try { check(it); return true; } catch { return false; } }));
const some = (check, least, most) => it => { need(Array.isArray(it) && it.length >= least && it.length <= most); it.forEach(check); };
/** A thing with these parts and no others. The ones in `must` can't be left out. */
const thing = (parts, ...must) => it => {
  need(it !== null && typeof it === 'object' && !Array.isArray(it));
  for (const key of Object.keys(it)) need(Object.hasOwn(parts, key));
  for (const key of must) need(Object.hasOwn(it, key));
  for (const [key, check] of Object.entries(parts)) if (Object.hasOwn(it, key)) check(it[key]);
};
const any = from(-1e12, 1e12), more = from(0, 1e12), size = from(1e-9, 1e9), long = from(1e-6, 1e6), turned = from(-1e6, 1e6), swift = from(-1e5, 1e5), place = some(from(-1e7, 1e7), 2, 2), sway = some(any, 2, 3), nothing = one(null);
const colour = it => need(Number.isInteger(it) && it >= 0 && it < 1000 || typeof it === 'string' && /^(#[0-9a-f]{6}|hsl\([\d.]{1,20}(deg)? [\d.]{1,20}% [\d.]{1,20}%\))$/i.test(it));
const shape = thing({
  disc: long, box: some(long, 2, 2), polygon: some(place, 3, 500), half: place, line: some(place, 2, 2), ends: some(yes, 2, 2), at: place, angle: turned,
  arc: thing({ at: place, r: long, from: turned, sweep: turned }, 'at', 'r', 'from', 'sweep'),
});
const body = thing({
  shape: or(shape, some(shape, 1, 200)), name: words, at: place, angle: turned, v: some(swift, 2, 2), spin: swift, fixed: yes, mass: size, density: size, inertia: from(1e-30, 1e12), since: any,
  moves: thing({ x: sway, y: sway, v: some(swift, 2, 2), spin: swift }), burns: thing({ rate: size, speed: size, fuel: more, way: place }, 'rate', 'speed', 'fuel'), sweeps: size,
  friction: or(nothing, more), bounce: or(nothing, from(0, 1)), drag: more, syrup: more, layer: or(nothing, words, any), sticky: yes, weightless: yes, upright: yes, ghost: yes, dry: yes,
  // How it looks, and what light does in it.
  colour, face: one('cat', 'duck'), look: one('ring'), label: words, part: words, plain: yes, unseen: yes, dropped: yes, dark: yes, mirror: yes, depth: any, stroke: from(0, 1000), soft: from(0, 100),
  teeth: whole(0, 1000), mesh: any, glass: from(1, 10), abbe: from(1, 1000), trail: or(yes, place), trailLength: whole(1, 10000),
}, 'shape', 'name');
const end = thing({ body: words, at: place, r: long, turn: one(1, -1), grip: yes }, 'at'), signs = { breaks: more, hidden: yes, thin: yes, bump: yes };
const joint = thing({
  kind: one('pin', 'weld', 'rod', 'rope', 'slide', 'gear', 'belt', 'press'), a: end, b: end, through: some(end, 2, 200), slack: or(any, some(any, 1, 200)), length: long, axis: place, turns: yes, least: any, most: any,
  ra: long, rb: long, inside: yes, crossed: yes, axisA: place, axisB: place, areaA: size, areaB: size, wideA: size, wideB: size, floor: any, sling: yes, ...signs,
}, 'kind');
const spring = thing({ a: end, b: end, k: any, damping: more, rest: more, pullsOnly: yes, ...signs }, 'a', 'b', 'k', 'rest');
const world = thing({
  gravity: swift, air: more, turning: swift, whirl: swift, dt: from(1e-4, 0.02), attraction: or(nothing, thing({ G: any, power: from(-10, 10), core: more }, 'G')),
  bodies: some(body, 0, 3000), joints: some(joint, 0, 5000), springs: some(spring, 0, 10000),
  gases: some(thing({ a: end, b: end, axis: place, area: size, pressure: size, outside: more, gamma: from(1, 10), wide: size }, 'a', 'b', 'axis', 'area', 'pressure'), 0, 200),
  motors: some(thing({ body: words, on: or(nothing, words), speed: any, torque: size }, 'body', 'speed', 'torque'), 0, 1000),
  lamps: some(thing({ at: place, angle: turned, body: or(nothing, words), nanometres: from(200, 2000), waits: yes }, 'at', 'angle'), 0, 100),
  pools: some(thing({ x: place, bottom: any, level: any, volume: more, density: size, drag: more }, 'x', 'bottom', 'level', 'volume'), 0, 50),
}, 'bodies');
// What `freeze` gives. The last ones are what some scenes write down for themselves.
const frozen = thing({ all: world, time: from(0, 1e9), forces: some(some(from(-1e9, 1e9), 3, 3), 0, 3000), seen: any, memo: any, next: any, way: some(place, 0, 1e5), pushed: yes, held: yes, apart: more }, 'all', 'time');

// What is joined is together, but for a rope, say, that a motor winds in against something that is stuck: it gives way a little more each second. Things that first
// have to be pulled together from a metre away or more could keep the page busy for minutes. So a world that has come further apart than this says so itself.
const APART = 0.3;
/** How far apart the two sides of a joint are, in metres or radians, where they are worst. */
const gap = all => {
  const loose = planarWorld({ ...all, joints: [], springs: [], gases: [], motors: [] });
  let worst = 0;
  for (const given of all.joints ?? []) for (const joint of loose.addJoint(given)) {
    joint.measure();
    worst = Math.max(worst, ...joint.rows.map(r => joint.pulls ? r.C : Math.abs(r.C)));
    if (joint.along) worst = Math.max(worst, (given.least ?? -Infinity) - joint.along.C, joint.along.C - (given.most ?? Infinity));
  }
  return worst;
};
/** A frozen world as it can go into a file or a link: whatever state a scene has come to, it can be opened again. A tenth more leaves room for the seven digits of a link. */
export function honest(it) {
  let apart = 0;
  try { apart = gap(it.all); } catch { /* it isn't a world, which `read` says in words */ }
  return apart > APART * 0.9 ? { ...it, apart: apart * 1.1 } : it;
}

const trial = (it, scene, numbers) => {
  need(!it.forces || it.forces.length === it.all.bodies.length);
  const names = new Set(it.all.bodies.map(b => b.name));
  need(names.size === it.all.bodies.length);
  need((it.all.lamps ?? []).every(lamp => lamp.body === undefined || lamp.body === null || names.has(lamp.body))); // nothing asks for a lamp's body before it is drawn
  try {
    need(gap(it.all) <= Math.max(APART, it.apart ?? 0));
    const made = thaw(it, planarWorld);
    const fine = () => need(made.bodies.every(b => [b.x, b.y, b.a, b.vx, b.vy, b.w].every(Number.isFinite)));
    fine();
    for (let i = 0; i < 3; i++) { made.step(made.dt); fine(); scene.each?.(made, numbers); }
  } catch { wrong(DAMAGED); }
};
/** A frozen world from somewhere else, from a link say, once it is sure that it can be built and moves. */
export function sound(it, scene, numbers) {
  frozen(it);
  trial(it, scene, numbers);
  return it;
}

// --- to a file and back ---------------------------------------------------------------------------------------------------
/** The text of a file. `it` = { scene, numbers, guess, edited, world }, where the world is frozen. It fails for a world that no file could bring back. */
export function write({ scene, numbers, guess = null, edited = false, world: it }) {
  const head = JSON.stringify({ format: FORMAT, version: VERSION, scene: scene.id, numbers, guess, edited }, null, 2);
  const text = `${head.slice(0, -2)},\n  "world": ${JSON.stringify(honest(it))}\n}\n`; // the numbers can be read by eye, and the world takes one line
  read(text);
  return text;
}
/** What is in a file, checked: { scene, numbers, guess, edited, world }. What is wrong with it is said in words for the visitor. */
export function read(text) {
  if (text.length > LARGEST) wrong('This file is too large for the sandbox.');
  let it;
  try { it = JSON.parse(text); } catch { wrong('This isn’t a file from the sandbox.'); }
  if (it === null || typeof it !== 'object' || it.format !== FORMAT) wrong('This isn’t a file from the sandbox.');
  if (it.version !== VERSION) wrong('This file is from another version of the sandbox, which this one can’t read.');
  const scene = typeof it.scene === 'string' && sceneOf(it.scene);
  if (!scene) wrong('This file is of a scene that isn’t here.');
  thing({ format: words, version: any, scene: words, numbers: thing(Object.fromEntries(Object.entries(scene.sliders ?? {}).map(([key, [, , low, high]]) => [key, from(low, high)]))), guess: or(nothing, any), edited: yes, world: frozen },
    'numbers', 'guess', 'edited', 'world')(it);
  const numbers = { ...starting(scene), ...it.numbers };
  trial(it.world, scene, numbers);
  return { scene, numbers, guess: it.guess, edited: it.edited, world: it.world };
}
