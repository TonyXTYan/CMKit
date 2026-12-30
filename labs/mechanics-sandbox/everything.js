// One machine without a beginning or an end. Everything hangs on a frame that hangs on springs, and the parts are joined in a ring:
//
//   light cell → motor → gears → belt → crank → trapped air → see-saw → press → tray of jelly → frame
//   see-saw → rope over a wheel → weight in the water → raft → elastic cord → frame
//   see-saw → chain with a rocket cat, glass ball and light cell; the lamp rides on the press
//
// Heavy things also attract each other, and the whole box stands on a turntable.
import { floor, wall } from './practice.js';
import { lightOn } from './shine.js';

const { hypot, abs, min } = Math;
const called = { driver: 'motor wheel', gear: 'big gear', crank: 'crank wheel', pump: 'upper piston', float: 'lower piston', seesaw: 'see-saw', wide: 'wide piston', narrow: 'narrow piston', bouncer: 'cat on the jelly', lens: 'glass ball', cell: 'light cell', 'ball 1': 'pink cat', 'ball 2': 'green cat', 'link 1': 'top of the chain', 'link 2': 'middle of the chain', 'link 3': 'end of the chain' };

/** The scene as plain data. With `driven` false nothing puts energy in: no motor, no rocket and no mist. */
export function everything({ driven = true, pull = 0.008 } = {}) {
  const bodies = [], joints = [], springs = [], machine = { layer: 'machine', friction: 0.4 };
  // A name is lost when a world is described again, and `part` stays.
  const put = (name, body) => { bodies.push({ name, part: called[name] ?? name, ...body }); return { body: name }; };
  const on = (name, at) => ({ body: name, at });
  const pin = (a, b, at, more = {}) => joints.push({ kind: 'pin', a, b, at, ...more });
  bodies.push(floor(0), wall(-6.6, 1), wall(6.6, -1), { shape: { half: [0, -1] }, at: [0, 8.5], fixed: true });

  // The frame, on four springs. Everything below hangs on it.
  const post = (x, low, w = 0.12) => ({ box: [w, 7 - low], at: [x, (7 + low) / 2 - 7] });
  put('frame', { shape: [{ box: [10.4, 0.22] }, post(-4.7, 6.1), post(-3.8, 6.1), post(-1.6, 6.1), post(3.2, 6.1), post(0.4, 2.8), post(-1.88, 3.3, 0.07), post(-1.32, 3.3, 0.07)], at: [0, 7], mass: 60, colour: 7, ghost: true, depth: 0.5 });
  const frame = { body: 'frame' };
  for (const way of [-1, 1]) springs.push(
    { a: { at: [4.8 * way, 8.5] }, b: on('frame', [4.8 * way, 0.1]), k: 2600, rest: 0.98, damping: 8 },
    { a: { at: [6.6 * way, 7] }, b: on('frame', [5.2 * way, 0]), k: 500, damping: 10 });

  // Motor, gears and belt. The motor pushes back on the frame.
  const wheel = (name, x, r, teeth, mass, more = {}) => { put(name, { shape: { disc: r }, at: [x, 6.2], mass, ...(teeth ? { teeth } : {}), ...machine, ...more }); pin(frame, { body: name }, [x, 6.2]); };
  wheel('driver', -4.7, 0.25, 10, 1, { colour: 0, inertia: 0.4 });
  wheel('gear', -3.8, 0.65, 26, 4, { colour: 4, mesh: Math.PI / 26 });
  wheel('crank', -1.6, 0.4, 0, 3, { colour: 1 });
  joints.push({ kind: 'gear', a: { body: 'driver' }, b: { body: 'gear' }, ra: 0.25, rb: 0.65 }, { kind: 'belt', a: { body: 'gear' }, b: { body: 'crank' }, ra: 0.3, rb: 0.4 });

  // The crank pumps air at the upper piston, and the air pushes the lower one.
  const piston = { shape: { box: [0.46, 0.12] }, mass: 1.5, colour: 5, ...machine };
  put('pump', { ...piston, at: [-1.6, 4.75] });
  put('float', { ...piston, at: [-1.6, 3.85] });
  joints.push({ kind: 'slide', a: on('frame', [-1.6, -7]), b: { body: 'pump' }, axis: [0, 1], least: 4.4, most: 5.45 }, { kind: 'slide', a: on('frame', [-1.6, -7]), b: { body: 'float' }, axis: [0, 1], least: 3.36, most: 4.2 },
    { kind: 'rod', a: on('crank', [0, -0.27]), b: { body: 'pump' } });
  const gases = [{ a: { body: 'float' }, b: { body: 'pump' }, axis: [0, 1], area: 0.03, wide: 0.48 }];

  // The see-saw, with two balls that roll on it.
  put('seesaw', { shape: [{ box: [4.6, 0.12] }, { box: [0.08, 0.9], at: [-2.26, 0.5] }, { box: [0.08, 0.9], at: [2.26, 0.5] }], at: [0.4, 2.9], mass: 8, colour: 0, ...machine });
  pin(frame, { body: 'seesaw' }, [0.4, 2.9]);
  joints.push({ kind: 'rod', a: { body: 'float' }, b: on('seesaw', [-2, 0]) });
  for (const [i, x] of [-0.7, 1.4].entries()) put(`ball ${i + 1}`, { shape: { disc: 0.17 }, at: [x, 3.14], mass: 2, friction: 0.6, bounce: 0.1, face: 'cat', colour: 3 + 3 * i });

  // The press stands on the ground: the see-saw works the wide piston, and the narrow one carries the tray.
  const tube = (x, y, w, h) => bodies.push({ shape: { box: [w, h] }, at: [x, y], fixed: true, ghost: true, colour: 7 });
  put('wide', { shape: { box: [0.88, 0.14] }, at: [-1.7, 0.85], mass: 6, colour: 5, ...machine });
  put('narrow', { shape: { box: [0.42, 0.14] }, at: [-4.2, 0.85], mass: 2, colour: 5, ...machine });
  for (const [x, half] of [[-1.7, 0.48], [-4.2, 0.25]]) for (const way of [-1, 1]) tube(x + way * half, way * (x < -3 ? -1 : 1) < 0 ? 0.77 : 0.66, 0.07, way * (x < -3 ? -1 : 1) < 0 ? 1.06 : 1.28);
  joints.push({ kind: 'slide', a: { at: [-1.7, 0] }, b: { body: 'wide' }, axis: [0, 1], least: 0.36, most: 1.22 }, { kind: 'slide', a: { at: [-4.2, 0] }, b: { body: 'narrow' }, axis: [0, 1], least: 0.36, most: 1.22 },
    { kind: 'press', a: { body: 'narrow' }, axisA: [0, -1], areaA: 0.45, b: { body: 'wide' }, axisB: [0, -1], areaB: 0.9, floor: 0.02, wideA: 0.44, wideB: 0.9 },
    { kind: 'rod', a: { body: 'wide' }, b: on('seesaw', [-2.1, 0]) });

  // The tray hangs on two ropes and stands on the narrow piston with a spring. Jelly on it, a ball on the jelly and a lump of gum.
  put('tray', { shape: [{ box: [2.2, 0.1] }, { box: [0.08, 0.9], at: [-1.06, 0.5] }, { box: [0.08, 0.9], at: [1.06, 0.5] }], at: [-4.2, 2.5], mass: 4, colour: 2, ...machine });
  for (const way of [-1, 1]) joints.push({ kind: 'rope', through: [on('frame', [-4.2 + 1.06 * way, 0]), on('tray', [1.06 * way, 0.86])], slack: 0.05 });
  springs.push({ a: { body: 'narrow' }, b: { body: 'tray' }, k: 500, damping: 4 }, { a: on('tray', [1.1, 0]), b: on('seesaw', [-2.3, 0]), k: 250, damping: 2 });
  const cell = 0.3, jelly = (i, j) => `jelly ${i}${j}`;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) put(jelly(i, j), { shape: { disc: cell / 2 }, at: [-4.65 + i * cell, 2.7 + j * cell], mass: 0.15, colour: 6, friction: 0.6, bounce: 0.1, upright: true, plain: true, soft: 1.55, layer: 'jelly', ...(i === 2 && j === 1 ? { face: 'cat' } : {}) });
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (i + a >= 0 && i + a < 4 && j + b < 3) springs.push({ a: { body: jelly(i, j) }, b: { body: jelly(i + a, j + b) }, k: 700, damping: 1.5, thin: true, hidden: true });
  put('bouncer', { shape: { disc: 0.2 }, at: [-4.5, 4.4], mass: 1, bounce: 0.8, friction: 0.5, face: 'cat', colour: 1 });
  put('gum', { shape: { disc: 0.11 }, at: [-3.7, 4.2], mass: 0.4, sticky: true, colour: '#ff6fb5', friction: 0.8 });

  // A chain from the see-saw, with a cat in a rocket at its end.
  let last = 'seesaw';
  for (let i = 0; i < 3; i++) {
    put(`link ${i + 1}`, { shape: { box: [0.08, 0.5] }, at: [1.5, 2.69 - 0.42 * i], mass: 0.6, colour: i, ...machine });
    pin({ body: last }, { body: `link ${i + 1}` }, [1.5, 2.9 - 0.42 * i]);
    last = `link ${i + 1}`;
  }
  put('rocket cat', { shape: { disc: 0.17 }, at: [1.5, 1.64], mass: 1.6, face: 'cat', colour: 0, trail: true, trailLength: 260, ...(driven ? { burns: { rate: 0.01, speed: 5000, fuel: 0.9, way: [1, 0] } } : {}) });
  joints.push({ kind: 'weld', a: { body: last }, b: { body: 'rocket cat' }, at: [1.5, 1.64], hidden: true });

  // Light: a lamp on the wide piston, a glass ball that swings in the beam and a light cell behind it.
  put('lens', { shape: { disc: 0.24 }, at: [0.1, 1.35], mass: 1, glass: 1.52, abbe: 59, layer: 'machine' });
  joints.push({ kind: 'rope', through: [on('seesaw', [-0.3, 0]), { body: 'lens' }] });
  put('cell', { shape: [{ box: [0.05, 1.1], at: [0, 0.55] }, { box: [0.12, 1] }], at: [2.4, 1.3], mass: 1.5, colour: 4, ...machine });
  pin({ body: 'seesaw' }, { body: 'cell' }, [2.4, 2.9]);
  const lamps = [{ body: 'wide', at: [0.55, 0.5], angle: 0 }];

  // Over the wheel to a weight in the water. A raft with a duck floats there, on an elastic cord.
  wheel('pulley', 3.2, 0.42, 0, 3, { colour: 1 });
  put('weight', { shape: { box: [0.4, 0.5] }, at: [3.62, 1.5], mass: 13, colour: 3, label: '13', ...machine });
  joints.push({ kind: 'rope', through: [on('seesaw', [2.38, 0]), { body: 'pulley', r: 0.42, turn: -1, grip: true }, on('weight', [0, 0.25])], breaks: 4000 });
  tube(2.82, 0.85, 0.1, 1.7);
  Object.assign(bodies.at(-1), { ghost: false });
  const pools = [{ x: [2.87, 6.6], bottom: 0, level: 1.35 }];
  put('raft', { shape: { box: [1.3, 0.3] }, at: [5, 1.35], density: 350, colour: 2, friction: 0.7 });
  put('duck', { shape: [{ polygon: [[-0.42, 0.1], [-0.3, -0.12], [-0.1, -0.2], [0.18, -0.2], [0.34, -0.08], [0.4, 0.12], [0.1, 0.16]] }, { disc: 0.17, at: [0.3, 0.28] }], at: [4.95, 1.75], density: 60, face: 'duck', colour: '#ffd23f', friction: 0.6, bounce: 0.2 });
  springs.push({ a: on('frame', [4.1, 0]), b: on('raft', [0.55, 0.1]), k: 110, rest: 4.4, pullsOnly: true, damping: 2 }, { a: { body: 'weight' }, b: on('raft', [-0.6, 0]), k: 120, rest: 0.6, pullsOnly: true, damping: 2 });

  // A snowball that swings through falling snow and grows.
  put('snowball', { shape: { disc: 0.2 }, at: [5.6, 5.1], v: [-1, 0], mass: 1.5, colour: 7, plain: true, ...(driven ? { sweeps: 0.12 } : {}), trail: true, trailLength: 120 });
  joints.push({ kind: 'rope', through: [on('frame', [4.6, 0]), { body: 'snowball' }] });

  return { air: 0.6, whirl: 0.2, attraction: { G: pull, power: 1, core: 0.5 }, bodies, joints, springs, gases, pools, lamps,
    dt: 0.002, motors: driven ? [{ body: 'driver', on: 'frame', speed: 11, torque: 150 }] : [] };
}

/** The light cell sets the speed of the motor: from 11 radians each second in the dark to 34 in the full beam. */
export function cellDrives(world) {
  const cell = world.bodies.find(b => b.given.part === called.cell), motor = world.motors[0];
  if (!cell || !motor || world.time < (world.seen ?? 0) - 1e-9) return;
  world.seen = world.time + 0.01;
  const wish = 11 + 23 * min(1, lightOn(world, cell));
  motor.speed += 0.05 * (wish - motor.speed); // it takes a fifth of a second to follow
}

/** Two of a world as it is now. The first gets a nudge on one of its bodies, and the other shows how it would have gone without. */
export function twins(world, make, index) {
  const now = world.describe(), [nudged, still] = [make(now), make(now)];
  for (const it of [nudged, still]) Object.assign(it, { time: world.time, seen: world.seen });
  const body = nudged.bodies[index];
  body.vx += 0.3;
  body.vy += 0.2;
  body.w += 1;
  return [nudged, still];
}
/** How far apart a body and its twin are, in metres on its rim. */
export const apart = (a, b) => hypot(a.x - b.x, a.y - b.y) + hypot(a.x1 - a.x0, a.y1 - a.y0) / 2 * abs(a.a - b.a);
