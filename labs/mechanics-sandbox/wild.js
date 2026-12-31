// Scenes to play with. They ask nothing and are drawn from the same parts as the problems.
import { cellDrives, everything } from './everything.js';
import { floor, show as number, wall } from './practice.js';
const { cos, PI, sin, sqrt } = Math;

/** A chain of `n` sticks from `at`, hanging or held out at an angle. */
function links(n, length, { at = [0, 0], angle = 0, thick = 0.07, mass = length, from = null, first = 0, colour = 0, bend = 0, layer = 'chain', ...more } = {}) {
  const bodies = [], joints = [];
  let [x, y] = at;
  for (let i = 0; i < n; i++) {
    const a = angle + bend * i, dx = length * sin(a), dy = -length * cos(a);
    bodies.push({ shape: { box: [thick, length + thick * 0.8] }, at: [x + dx / 2, y + dy / 2], angle: a, mass, colour: (colour + i) % 8, layer, ...more });
    joints.push({ kind: 'pin', a: i ? { body: first + i - 1 } : from ?? {}, b: { body: first + i }, at: [x, y] });
    x += dx;
    y += dy;
  }
  return { bodies, joints, first, end: [x, y] };
}
const bob = (chain, r, more = {}) => {
  // A round head on the last stick, held where the stick ends.
  const last = chain.first + chain.bodies.length - 1;
  return { ...chain, bodies: [...chain.bodies, { shape: { disc: r }, at: chain.end, mass: 1, face: 'cat', trail: true, trailLength: 420, layer: 'chain', ...more }], joints: [...chain.joints, { kind: 'weld', a: { body: last }, b: { body: last + 1 }, at: chain.end, hidden: true }] };
};
const duck = (x, y, size = 1, more = {}) => ({ shape: [{ polygon: [[-0.42, 0.1], [-0.3, -0.12], [-0.1, -0.2], [0.18, -0.2], [0.34, -0.08], [0.4, 0.12], [0.1, 0.16]].map(q => q.map(v => v * size)) }, { disc: 0.17 * size, at: [0.3 * size, 0.28 * size] }], at: [x, y], density: 260, face: 'duck', colour: '#ffd23f', friction: 0.3, bounce: 0.2, ...more });
/** A soft body: a grid of little weights with springs along, up and across. */
function jelly(nx, ny, cell, { at, k = 900, damping = 1.2, mass = 0.06, first = 0, colour = 2, face = false }) {
  const bodies = [], springs = [], id = (i, j) => first + j * nx + i;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) bodies.push({ shape: { disc: cell * 0.5 }, at: [at[0] + i * cell, at[1] + j * cell], mass, colour, friction: 0.5, bounce: 0.1, upright: true, plain: true, soft: 1.55, layer: 'jelly' + first, ...(face && i === nx >> 1 && j === ny - 1 ? { face: 'cat' } : {}) });
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (i + a >= 0 && i + a < nx && j + b < ny) springs.push({ a: { body: id(i, j) }, b: { body: id(i + a, j + b) }, k, damping, thin: true, hidden: true });
  return { bodies, springs };
}

/** A throwing machine. `payload(at, first)` makes what lies in the sling. */
function trebuchet(p, payload) {
  const bodies = [floor(0), wall(-9, 1)], joints = [], pivot = [-4, 2.4], a = 0.62, long = 3.4, short = 0.95;
  const tip = [pivot[0] - long * cos(a), pivot[1] - long * sin(a)], butt = [pivot[0] + short * cos(a), pivot[1] + short * sin(a)], mid = [(tip[0] + butt[0]) / 2, (tip[1] + butt[1]) / 2];
  for (const way of [-1, 1]) bodies.push({ shape: { polygon: [[0.9 * way, 0], [0.7 * way, 0], [-0.08 * way, 2.4], [0.08 * way, 2.4]] }, at: [-4, 0], fixed: true, ghost: true, colour: 7 });
  const arm = bodies.length, size = 0.028 * sqrt(p.weight) + 0.25;
  bodies.push({ shape: { box: [long + short, 0.12] }, at: mid, angle: a, mass: 8, colour: 0, layer: 'machine' }, { shape: { box: [size, size] }, at: [butt[0], butt[1] - 0.25 - size / 2], mass: p.weight, colour: 4, layer: 'machine', ghost: true });
  joints.push({ kind: 'pin', a: {}, b: { body: arm }, at: pivot }, { kind: 'pin', a: { body: arm }, b: { body: arm + 1 }, at: [butt[0], butt[1] - 0.05] });
  const load = payload([tip[0] + 2.3, 0.23], bodies.length);
  joints.push({ kind: 'rope', through: [{ body: arm, at: [-(long + short) / 2, 0] }, { body: bodies.length, at: load.joints.length ? [-0.55, 0] : [0, 0] }], sling: true });
  bodies.push(...load.bodies);
  joints.push(...load.joints);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) bodies.push({ shape: { box: [0.7, 0.7] }, at: [13 + j * 0.71, 0.35 + 0.7 * i], density: 40, colour: 2 + (i + j) % 5, friction: 0.6, bounce: 0.1 });
  bodies.push(wall(17.2, -1, { bounce: 0.2 }));
  return { bodies, joints };
}
// The sling opens when its load flies at the chosen angle.
function letFly(world, p) {
  const sling = world.joints.find(j => j.given.sling), load = sling?.places[1].body;
  if (load && load.vx > 3 && Math.atan2(load.vy, load.vx) < p.opens * PI / 180) world.remove(sling);
}
const dropped = world => world.bodies.filter(b => b.given.dropped).length;
function chainReaction() {
  const bodies = [], joints = [], springs = [], put = it => bodies.push(it) - 1, shelf = (x0, y0, x1, y1) => { const L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0); return put({ shape: { box: [L, 0.1] }, at: [(x0 + x1) / 2 + 0.05 * sin(a), (y0 + y1) / 2 - 0.05 * cos(a)], angle: a, fixed: true }); };
  put(floor(0));
  // 1. A cat swings down and hits a ball,
  const cat = put({ shape: { disc: 0.2 }, at: [-5.98, 6.2], mass: 3, face: 'cat', bounce: 0.6 });
  joints.push({ kind: 'rod', a: { at: [-5, 6] }, b: { body: cat }, length: 1 });
  // 2. which rolls down a slope into a row of dominoes.
  shelf(-5, 4.77, -3.9, 4.77);
  shelf(-3.9, 4.77, -2.3, 4.2);
  shelf(-2.3, 4.2, 0.75, 4.2);
  put({ shape: { disc: 0.18 }, at: [-4.7, 4.95], mass: 4, colour: 1, bounce: 0.5, friction: 0.4 });
  for (let i = 0; i < 7; i++) put({ shape: { box: [0.08, 0.55] }, at: [-1.55 + 0.28 * i, 4.476], density: 60, colour: 2 + i % 5, friction: 0.4, bounce: 0.05 });
  // 3. The last one pushes a weight off the shelf. Its rope turns a drum and the gears,
  const drum = put({ shape: { disc: 0.3 }, at: [1.22, 5.6], teeth: 0, mass: 1.5, colour: 4, layer: 'gears' });
  const small = put({ shape: { disc: 0.2 }, at: [1.22, 5.6], teeth: 10, mass: 0.5, colour: 0, layer: 'gears', depth: 2 });
  const wide = put({ shape: { disc: 0.5 }, at: [1.92, 5.6], teeth: 25, mass: 2, colour: 1, layer: 'gears', mesh: PI + PI / 25 });
  joints.push({ kind: 'pin', a: {}, b: { body: drum }, at: [1.22, 5.6] }, { kind: 'weld', a: { body: drum }, b: { body: small }, at: [1.22, 5.6], hidden: true }, { kind: 'pin', a: {}, b: { body: wide }, at: [1.92, 5.6] }, { kind: 'gear', a: { body: small }, b: { body: wide }, ra: 0.2, rb: 0.5 });
  const third = put({ shape: { disc: 0.3 }, at: [2.72, 5.6], teeth: 15, mass: 1, colour: 2, layer: 'gears', mesh: PI / 15 });
  const spool = put({ shape: { disc: 0.14 }, at: [2.72, 5.6], mass: 0.4, colour: 4, layer: 'gears', depth: 2, plain: true });
  joints.push({ kind: 'pin', a: {}, b: { body: third }, at: [2.72, 5.6] }, { kind: 'gear', a: { body: wide }, b: { body: third }, ra: 0.5, rb: 0.3 }, { kind: 'weld', a: { body: third }, b: { body: spool }, at: [2.72, 5.6], hidden: true });
  const weight = put({ shape: { disc: 0.21 }, at: [0.62, 4.411], mass: 30, colour: 7, friction: 0.1, bounce: 0.05 });
  joints.push({ kind: 'rope', through: [{ body: weight }, { body: drum, r: 0.3, turn: -1, grip: true }], slack: 0.05 });
  // 4. which lift the gate in front of a lamp.
  const gate = put({ shape: { box: [0.12, 0.9] }, at: [2.86, 3.3], mass: 1.5, colour: 3, layer: 'gears' });
  put({ shape: { box: [0.4, 0.08] }, at: [2.86, 2.81], fixed: true });
  joints.push({ kind: 'slide', a: { at: [2.86, 3.3] }, b: { body: gate }, axis: [0, 1] }, { kind: 'rope', through: [{ body: gate, at: [0, 0.45] }, { body: spool, r: 0.14, turn: 1, grip: true }] });
  put({ shape: { polygon: [[-0.5, -0.4], [0.5, -0.4], [0, 0.46]] }, at: [4, 3.35], fixed: true, ghost: true, glass: 1.62, abbe: 20, colour: 1 });
  // 5. The weight lands on one arm of a crank, and the other arm kicks a duck
  const crank = put({ shape: [{ polygon: [[-1.65, -0.05], [0.05, -0.05], [0.05, 0.05], [-1.65, 0.05]] }, { polygon: [[-0.05, -0.8], [0.05, -0.8], [0.05, -0.05], [-0.05, -0.05]] }], at: [2.35, 2.05], mass: 3, colour: 0, friction: 0.4, bounce: 0, layer: 'crank' });
  joints.push({ kind: 'pin', a: {}, b: { body: crank }, at: [2.35, 2.05] });
  springs.push({ a: { at: [1.5, 2.75] }, b: { body: crank, at: [-0.85, 0.05] }, k: 150, rest: 0.5, damping: 6 });
  put(duck(2.76, 1.31, 0.75, { density: 220, friction: 0.05 }));
  // 6. off its ledge and into the pool.
  put({ shape: { box: [0.95, 1.15] }, at: [2.9, 0.575], fixed: true, friction: 0.4 });
  put({ shape: { box: [0.12, 1.15] }, at: [7, 0.575], fixed: true, friction: 0.4 });
  put({ shape: { disc: 0.2 }, at: [6.4, 1.1], density: 300, face: 'cat', colour: 4 });
  return { bodies, joints, springs, pools: [{ x: [3.375, 6.94], bottom: 0, level: 0.85 }], lamps: [{ at: [2.05, 2.98], angle: 0.2 }] };
}

export const wild = [
  {
    id: 'toybox', name: 'Toy box', group: 'Wild', words: 'Grab anything and throw it. Then add things of your own with the tools in the panel.',
    build: () => {
      const bodies = [floor(0), wall(-4.6, 1), wall(5.4, -1)], joints = [], springs = [];
      const add = part => { bodies.push(...part.bodies); joints.push(...part.joints ?? []); springs.push(...part.springs ?? []); };
      add(bob(links(3, 0.62, { at: [-3.1, 3.6], angle: 2.2, bend: 0.3, first: bodies.length }), 0.2));
      // A basin with ducks
      const basin = { fixed: true, friction: 0.4 };
      bodies.push({ shape: { box: [0.18, 1.3] }, at: [1.7, 0.65], ...basin });
      bodies.push(duck(2.6, 1.5), duck(3.6, 1.6, 0.8), { shape: { disc: 0.24 }, at: [4.5, 2.4], density: 500, face: 'cat', bounce: 0.4, friction: 0.4 });
      add(jelly(5, 4, 0.2, { at: [-1.5, 1.2], first: bodies.length, face: true }));
      const wheel = bodies.length;
      bodies.push({ shape: { disc: 0.36 }, at: [0.5, 3.1], teeth: 18, colour: 1, mass: 2, layer: 'gears' }, { shape: { disc: 0.6 }, at: [1.46, 3.1], teeth: 30, colour: 4, mass: 4, layer: 'gears', mesh: PI + PI / 30 });
      joints.push({ kind: 'pin', a: {}, b: { body: wheel }, at: [0.5, 3.1] }, { kind: 'pin', a: {}, b: { body: wheel + 1 }, at: [1.46, 3.1] }, { kind: 'gear', a: { body: wheel }, b: { body: wheel + 1 }, ra: 0.36, rb: 0.6 });
      const ball = bodies.length; // it swings in front of the gears, for between them it would jam both
      bodies.push({ shape: { disc: 0.2 }, at: [2.03, 1.95], mass: 1, colour: 3, bounce: 0.6, layer: 'gears' }, { shape: { box: [0.5, 0.5] }, at: [0.3, 0.25], density: 500, colour: 0, friction: 0.5 }, { shape: { box: [0.5, 0.5] }, at: [0.35, 0.75], density: 500, colour: 5, friction: 0.5 }, { shape: { box: [0.5, 0.5] }, at: [0.3, 1.25], density: 500, colour: 7, friction: 0.5 });
      joints.push({ kind: 'rope', through: [{ body: wheel + 1, at: [0.57, 0] }, { body: ball }] });
      return { bodies, joints, springs, motors: [{ body: wheel, speed: -2.4, torque: 60 }], pools: [{ x: [1.79, 5.4], bottom: 0, level: 0.95 }] };
    },
    view: () => ({ x: [-4.7, 5.5], y: [-0.35, 4.4] }),
  },
  {
    id: 'everything', name: 'Everything moves everything', group: 'Wild', words: 'No beginning and no end. Light on a cell sets the speed of the motor, and what the motor moves ends up moving the lamp, the lens and the cell. Heavy things attract each other a little, and the box stands on a turntable. Light doesn’t push on anything here: it only acts through the cell. Pick a part, or none, and nudge it to see who feels it.',
    build: () => everything(), each: cellDrives, nudge: true, view: () => ({ x: [-6.7, 6.7], y: [-0.25, 8.6] }),
  },
  {
    id: 'triple', name: 'Triple pendulum', group: 'Wild', words: 'Three sticks, and no formula for where they go. Restart it, nudge it by a hair, and see how soon it does something else.',
    build: () => bob(links(3, 0.8, { angle: 2.4, bend: 0.12 }), 0.15), view: () => ({ x: [-3.6, 3.6], y: [-2.8, 2.8] }),
  },
  {
    id: 'twenty', name: 'Twenty links', group: 'Wild', words: 'Twenty sticks held out straight and let go. Watch the end crack like a whip.',
    build: () => ({ ...bob(links(20, 0.16, { angle: PI / 2 + 0.25, thick: 0.035 }), 0.08, { mass: 0.1 }), dt: 0.0005 }), view: () => ({ x: [-4.4, 4.4], y: [-3.7, 2.2] }),
  },
  {
    id: 'fan', name: 'Forty that disagree', group: 'Wild', words: 'Forty double pendulums start a thousandth of a degree apart. They swing as one for a while, and then they don’t.',
    build: () => { const bodies = [], joints = []; for (let i = 0; i < 40; i++) { const one = links(2, 1, { angle: 2.1 + i * PI / 180 / 1000, thick: 0.03, first: bodies.length, plain: true }); one.bodies.forEach(b => { b.colour = `hsl(${i * 8} 85% 65%)`; }); one.bodies[1].trail = [0, -0.5]; one.bodies[1].trailLength = 40; bodies.push(...one.bodies); joints.push(...one.joints.map(j => ({ ...j, hidden: i > 0 }))); } return { bodies, joints }; },
    view: () => ({ x: [-3, 3], y: [-2.4, 2.4] }),
  },
  {
    id: 'trebuchet', name: 'Trebuchet', group: 'Wild', words: 'A falling weight throws a cat at a tower. Change the weight and the moment when the sling lets go.',
    sliders: { weight: ['Weight', 'kg', 60, 600, 1, 126], opens: ['The sling opens at', '°', 10, 80, 1, 40] },
    build: p => trebuchet(p, (at, first) => ({ bodies: [{ shape: { disc: 0.22 }, at, mass: 6, face: 'cat', trail: true, trailLength: 1200, friction: 0.5, bounce: 0.3, layer: 'machine', colour: 3 }], joints: [], first })),
    each: letFly, view: () => ({ x: [-8.6, 17.5], y: [-1, 13] }),
  },
  {
    id: 'thrown', name: 'Double pendulum, thrown', group: 'Wild', words: 'The same machine throws a double pendulum. Its centre of mass flies along a clean parabola, while the rest does what it likes.',
    sliders: { weight: ['Weight', 'kg', 100, 600, 5, 170], opens: ['The sling opens at', '°', 10, 80, 1, 45] },
    build: p => trebuchet(p, (at, first) => {
      const stick = (x, more) => ({ shape: { box: [1.1, 0.1] }, at: [x, at[1]], mass: 2, friction: 0.4, bounce: 0.3, layer: 'machine', ...more }), head = (x, colour) => ({ shape: { disc: 0.17 }, at: [x, at[1]], mass: 1.5, face: 'cat', colour, trail: true, trailLength: 1200, friction: 0.5, bounce: 0.4, layer: 'machine' });
      return { bodies: [stick(at[0] + 0.55, { colour: 0 }), stick(at[0] - 0.55, { colour: 1 }), head(at[0] + 1.1, 3), head(at[0] - 1.1, 2)], joints: [{ kind: 'pin', a: { body: first }, b: { body: first + 1 }, at }, { kind: 'weld', a: { body: first }, b: { body: first + 2 }, at: [at[0] + 1.1, at[1]], hidden: true }, { kind: 'weld', a: { body: first + 1 }, b: { body: first + 3 }, at: [at[0] - 1.1, at[1]], hidden: true }] };
    }),
    each: letFly, view: () => ({ x: [-8.6, 17.5], y: [-1, 13] }),
    marks: (p, w) => {
      const parts = w.bodies.filter(b => b.given.layer === 'machine').slice(2), m = parts.reduce((sum, b) => sum + b.m, 0);
      if (!m) return [];
      const at = [parts.reduce((sum, b) => sum + b.m * b.x, 0) / m, parts.reduce((sum, b) => sum + b.m * b.y, 0) / m], flying = !w.joints.some(j => j.given.sling);
      w.way ??= [];
      if (flying && at[1] > 0.4) w.way.push(at);
      return [{ kind: 'path', points: w.way }, { kind: 'dot', x: at[0], y: at[1] }];
    },
  },
  {
    id: 'slinky', name: 'Falling slinky', group: 'Wild', words: 'It hangs still and is let go. The bottom waits in the air until the news arrives from the top.',
    build: () => {
      const n = 26, k = 75, m = 0.05, r = 0.0125, shut = 0.027, bodies = [], springs = [];
      let y = 3.6;
      for (let i = 0; i < n; i++) {
        bodies.push({ shape: { box: [0.62, 2 * r] }, at: [0, y], mass: m, colour: `hsl(${200 + 6 * i} 85% 66%)`, upright: true, bounce: 0, friction: 0.2, ...(i ? {} : { name: 'top' }) });
        if (i) springs.push({ a: { body: i - 1 }, b: { body: i }, k, rest: shut, damping: 0.02, hidden: true });
        y -= shut + (n - 1 - i) * m * 9.81 / k; // each turn carries the weight of those below it
      }
      bodies.push({ shape: { disc: 0.16 }, at: [0.95, y], fixed: true, ghost: true, face: 'cat', colour: 0 }, floor(-0.9), { shape: { box: [0.9, 0.12] }, at: [0, 3.72], fixed: true, ghost: true, colour: 7 });
      return { bodies, springs, joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 3.62] }], dt: 0.0005 };
    },
    pace: 0.35, each: world => { if (world.time > 0.35 && world.joints.length) world.remove(world.joints[0]); },
    marks: (p, w) => w.bodies.length > 26 ? [{ kind: 'ray', x: -0.6, y: w.bodies[26].y, to: [0.75, w.bodies[26].y] }] : [],
    view: () => ({ x: [-2.6, 2.6], y: [-1.1, 4] }),
  },
  {
    id: 'dominoes', name: 'Dominoes that grow', group: 'Wild', words: 'Each one is 1.35 times as tall as the one before it. A push from a finger ends with one as big as a door.',
    build: () => {
      const bodies = [floor(0)];
      let h = 0.07, x = -2.3;
      for (let i = 0; i < 12; i++) { bodies.push({ shape: { box: [0.14 * h, h] }, at: [x, h / 2], density: 600, colour: i % 7, friction: 0.35, bounce: 0.05 }); x += 0.52 * h * 1.18; h *= 1.35; }
      bodies.push({ shape: { disc: 0.04 }, at: [-2.42, 0.04], v: [0.7, 0], density: 900, face: 'cat', colour: 3, friction: 0.3 }, wall(-2.9, 1), wall(5.3, -1));
      return { bodies };
    },
    pace: 0.6, view: () => ({ x: [-3, 5.4], y: [-0.4, 3] }),
  },
  {
    id: 'reaction', name: 'Chain reaction', group: 'Wild', words: 'One cat lets go, and nearly everything in the box has its turn. Move a piece and see whether it still works.',
    build: chainReaction, view: () => ({ x: [-6.6, 7.2], y: [-0.5, 7] }),
  },
  {
    id: 'bridge', name: 'How much can it take?', group: 'Wild', words: 'Red bars are stretched and blue ones squeezed. A bar breaks at 5 kN. A cat more each second and a half.',
    build: () => {
      const knots = [...[0, 1, 2, 3, 4, 5].map(i => [i * 1.1, 0]), ...[0.5, 1.5, 2.5, 3.5, 4.5].map(i => [i * 1.1, 0.95])], bodies = knots.map(([x, y]) => ({ shape: { disc: 0.06 }, at: [x, y], mass: 4, colour: 7, plain: true, upright: true, friction: 0.8, layer: 'bridge' }));
      const bars = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [9, 10], [0, 6], [6, 1], [1, 7], [7, 2], [2, 8], [8, 3], [3, 9], [9, 4], [4, 10], [10, 5]];
      const first = bodies.length;
      for (let i = 0; i < 5; i++) bodies.push({ shape: { box: [1.1, 0.1] }, at: [1.1 * i + 0.55, 0], mass: 10, colour: 0, friction: 0.9, layer: 'bridge' });
      bodies.push({ shape: { box: [2.2, 3] }, at: [-1.2, -1.5], fixed: true }, { shape: { box: [2.2, 3] }, at: [6.7, -1.5], fixed: true }, floor(-3));
      return { bodies, joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'slide', a: {}, b: { body: 5 }, axis: [1, 0] }, ...bars.map(([a, b]) => ({ kind: 'rod', a: { body: a }, b: { body: b }, breaks: 5000 })), ...[0, 1, 2, 3, 4].map(i => ({ kind: 'pin', a: { body: i }, b: { body: first + i }, at: [1.1 * i, 0], hidden: true })), ...[0, 1, 2, 3, 4].map(i => ({ kind: 'slide', a: { body: first + i }, b: { body: i + 1 }, axis: [1, 0], turns: true }))] };
    },
    each: world => {
      // Counted from the world itself, so that it goes on rightly after something was changed or undone.
      const cats = dropped(world);
      if (world.time > (world.next ?? 0.8) && cats < 24) {
        const x = 2.75 + 1.3 * sin(2.4 * cats);
        world.next = world.time + 1.5;
        world.addBody({ shape: { disc: 0.24 }, at: [x, 2.6], mass: 90, face: 'cat', colour: cats, dropped: true, friction: 0.9, bounce: 0.05, upright: true });
      }
    },
    marks: (p, w) => { const n = dropped(w); return n ? [{ kind: 'words', x: 2.75, y: 3.1, words: `${n} ${n > 1 ? 'cats' : 'cat'}, ${90 * n} kg` }] : []; },
    view: () => ({ x: [-1.4, 6.9], y: [-2.3, 3.4] }),
  },
  {
    id: 'wrecker', name: 'Wrecking ball', group: 'Wild', words: 'Half a tonne of cat against a tower of blocks. Drag the ball back and let go again.',
    build: () => {
      const bodies = [floor(0)], joints = [], n = 9, L = 0.4, a = -1.25, top = [-0.4, 4.6];
      for (let i = 0; i < n; i++) { bodies.push({ shape: { box: [0.06, L] }, at: [top[0] + (i + 0.5) * L * sin(a), top[1] - (i + 0.5) * L * cos(a)], angle: a, mass: 12, syrup: 12, colour: 7, layer: 'crane' }); joints.push({ kind: 'pin', a: i ? { body: i } : {}, b: { body: i + 1 }, at: [top[0] + i * L * sin(a), top[1] - i * L * cos(a)] }); }
      bodies.push({ shape: { disc: 0.42 }, at: [top[0] + n * L * sin(a), top[1] - n * L * cos(a)], mass: 500, face: 'cat', colour: 4, layer: 'crane', bounce: 0.2 });
      joints.push({ kind: 'weld', a: { body: n }, b: { body: n + 1 }, at: [top[0] + n * L * sin(a), top[1] - n * L * cos(a)], hidden: true });
      for (let j = 0; j < 8; j++) for (let i = 0; i < 3; i++) bodies.push({ shape: { box: [0.42, 0.42] }, at: [0.75 + 0.43 * i, 0.21 + 0.42 * j], density: 250, colour: (i + j) % 7, friction: 0.6, bounce: 0.1 });
      return { bodies, joints, dt: 0.002 };
    },
    view: () => ({ x: [-4.8, 5], y: [-0.4, 5] }),
  },
  {
    id: 'reduction', name: 'The gear that never turns', group: 'Wild', words: 'Each pair of wheels makes it five times slower. The motor races, and the last wheel is set in concrete. How long until that matters?',
    build: () => {
      const bodies = [], joints = [], pairs = 11, small = 0.13, big = 0.65;
      let x = 0, y = 0;
      const wheel = (r, teeth, colour, more) => bodies.push({ shape: { disc: r }, at: [x, y], teeth, colour, mass: 20 * r * r, layer: 'gears', ...more }) - 1;
      let last = wheel(small, 8, 0);
      joints.push({ kind: 'pin', a: {}, b: { body: last }, at: [x, y] });
      for (let i = 0; i < pairs; i++) {
        const row = Math.floor(i / 6), way = row % 2 ? -1 : 1, down = i === 5;
        const a = down ? -PI / 2 : way > 0 ? (i % 2 ? -0.5 : 0.5) : PI - (i % 2 ? -0.5 : 0.5);
        x += (small + big) * cos(a);
        y += (small + big) * sin(a);
        const wide = wheel(big, 40, 1 + i % 5, { depth: 1 + (i % 2) * 0.1, mesh: a + PI + PI / 40 });
        joints.push({ kind: 'pin', a: {}, b: { body: wide }, at: [x, y] }, { kind: 'gear', a: { body: last }, b: { body: wide }, ra: small, rb: big });
        if (i < pairs - 1) { last = wheel(small, 8, 0, { depth: 2 }); joints.push({ kind: 'weld', a: { body: wide }, b: { body: last }, at: [x, y], hidden: true }); }
      }
      bodies.push({ shape: { box: [1.5, 0.75] }, at: [x, y - 0.4], fixed: true, ghost: true, depth: 3, label: 'concrete', colour: 7 });
      return { gravity: 0, bodies, joints, motors: [{ body: 0, speed: 25, torque: 20 }] };
    },
    marks: (p, w) => w.bodies.length > 20 ? [{ kind: 'words', x: 1.7, y: 1.45, words: `One turn of the last wheel takes ${number(5 ** 11 * 2 * PI / 25 / 3.156e7)} years` }] : [],
    view: () => ({ x: [-1.2, 4.6], y: [-1.7, 1.75] }),
  },
  {
    id: 'jelly', name: 'Jelly', group: 'Wild', words: 'A hundred little weights and a few hundred springs. Squash it, throw it, pull it apart.',
    build: () => { const parts = jelly(10, 8, 0.2, { at: [-0.9, 1.4], first: 3, k: 1500, damping: 1.5, face: true }); return { bodies: [floor(), wall(-3.4, 1), wall(3.4, -1), ...parts.bodies, { shape: { box: [0.6, 0.6] }, at: [0, 4], density: 120, colour: 0, friction: 0.5 }], springs: parts.springs }; },
    view: () => ({ x: [-3.5, 3.5], y: [-0.3, 4.6] }),
  },
  {
    id: 'rainbow', dim: true, name: 'Light and glass', group: 'Wild', words: 'White light through a prism, a lens and a ball. Drag them about. Everything that is made of glass bends light, and so does water.',
    build: () => ({ gravity: 0, bodies: [{ shape: { polygon: [[-0.9, -0.6], [0.9, -0.6], [0, 0.96]] }, at: [-1.4, 0], glass: 1.62, abbe: 22, syrup: 20, density: 30, colour: 1 }, { shape: { disc: 0.6 }, at: [1.6, -1.1], glass: 1.5, abbe: 40, syrup: 20, density: 30, colour: 4 }, { shape: { box: [0.2, 1.8] }, at: [3.6, 0.3], angle: 0.5, mirror: true, syrup: 20, density: 30, colour: 7 }], lamps: [{ at: [-4.2, -0.45], angle: 0.24 }, { at: [-4.2, 1.7], angle: -0.12, nanometres: 532 }] }),
    view: () => ({ x: [-4.8, 4.8], y: [-2.7, 2.7] }),
  },
];
export { bob, duck, jelly, links };
