// Scenes to play with. They ask nothing and are drawn from the same parts as the problems.
import { floor, wall } from './practice.js';
const { cos, max, PI, sin, sqrt } = Math;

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

export const wild = [
  {
    id: 'toybox', name: 'Toy box', group: 'Wild', words: 'Grab anything and throw it. Then add things of your own with the tools under the picture.',
    build: () => {
      const bodies = [floor(0), wall(-4.6, 1), wall(5.4, -1)], joints = [], springs = [];
      const add = part => { bodies.push(...part.bodies); joints.push(...part.joints ?? []); springs.push(...part.springs ?? []); };
      add(bob(links(3, 0.62, { at: [-3.1, 3.6], angle: 2.2, bend: 0.3, first: bodies.length }), 0.2));
      // A basin with ducks
      const basin = { fixed: true, friction: 0.4 };
      bodies.push({ shape: { box: [0.18, 1.3] }, at: [1.7, 0.65], ...basin });
      const pool = bodies.length;
      bodies.push(duck(2.6, 1.5), duck(3.6, 1.6, 0.8), { shape: { disc: 0.24 }, at: [4.5, 2.4], density: 500, face: 'cat', bounce: 0.4, friction: 0.4 });
      void pool;
      add(jelly(5, 4, 0.2, { at: [-1.5, 1.2], first: bodies.length, face: true }));
      const wheel = bodies.length;
      bodies.push({ shape: { disc: 0.36 }, at: [0.5, 3.1], teeth: 18, colour: 1, mass: 2, layer: 'gears' }, { shape: { disc: 0.6 }, at: [1.46, 3.1], teeth: 30, colour: 4, mass: 4, layer: 'gears', mesh: PI + PI / 30 });
      joints.push({ kind: 'pin', a: {}, b: { body: wheel }, at: [0.5, 3.1] }, { kind: 'pin', a: {}, b: { body: wheel + 1 }, at: [1.46, 3.1] }, { kind: 'gear', a: { body: wheel }, b: { body: wheel + 1 }, ra: 0.36, rb: 0.6 });
      const ball = bodies.length;
      bodies.push({ shape: { disc: 0.2 }, at: [2.03, 1.95], mass: 1, colour: 3, bounce: 0.6 }, { shape: { box: [0.5, 0.5] }, at: [0.3, 0.25], density: 500, colour: 0, friction: 0.5 }, { shape: { box: [0.5, 0.5] }, at: [0.35, 0.75], density: 500, colour: 5, friction: 0.5 }, { shape: { box: [0.5, 0.5] }, at: [0.3, 1.25], density: 500, colour: 7, friction: 0.5 });
      joints.push({ kind: 'rope', through: [{ body: wheel + 1, at: [0.57, 0] }, { body: ball }] });
      return { bodies, joints, springs, motors: [{ body: wheel, speed: -2.4, torque: 60 }], pools: [{ x: [1.79, 5.4], bottom: 0, level: 0.95 }] };
    },
    view: () => ({ x: [-4.7, 5.5], y: [-0.35, 4.4] }),
  },
  {
    id: 'triple', name: 'Triple pendulum', group: 'Wild', words: 'Three sticks, and no formula for where they go. Restart it, nudge it by a hair, and see how soon it does something else.',
    build: () => bob(links(3, 0.8, { angle: 2.4, bend: 0.12 }), 0.15), view: () => ({ x: [-3.6, 3.6], y: [-2.8, 2.8] }),
  },
  {
    id: 'twenty', name: 'Twenty links', group: 'Wild', words: 'Twenty sticks held out straight and let go. Watch the end crack like a whip.',
    build: () => bob(links(20, 0.16, { angle: PI / 2 + 0.25, thick: 0.035 }), 0.08, { mass: 0.1 }), view: () => ({ x: [-4.4, 4.4], y: [-3.7, 2.2] }),
  },
  {
    id: 'fan', name: 'Forty that disagree', group: 'Wild', words: 'Forty double pendulums start a thousandth of a degree apart. They swing as one for a while, and then they don’t.',
    build: () => { const bodies = [], joints = []; for (let i = 0; i < 40; i++) { const one = links(2, 1, { angle: 2.1 + i * PI / 180 / 1000, thick: 0.03, first: bodies.length, plain: true }); one.bodies.forEach(b => { b.colour = `hsl(${i * 8} 85% 65%)`; }); one.bodies[1].trail = [0, -0.5]; one.bodies[1].trailLength = 40; bodies.push(...one.bodies); joints.push(...one.joints.map(j => ({ ...j, hidden: i > 0 }))); } return { bodies, joints }; },
    view: () => ({ x: [-3, 3], y: [-2.4, 2.4] }),
  },
  {
    id: 'trebuchet', name: 'Trebuchet', group: 'Wild', words: 'A falling weight throws a cat. Move the weight, change its mass, and try to hit the tower.',
    build: () => {
      const bodies = [floor(0), wall(-9, 1)], joints = [], pivot = [-4, 2.4], a = 0.62, long = 3.4, short = 0.95;
      const tip = [pivot[0] - long * cos(a), pivot[1] - long * sin(a)], butt = [pivot[0] + short * cos(a), pivot[1] + short * sin(a)];
      bodies.push({ shape: { polygon: [[-0.9, 0], [-0.7, 0], [0.08, 2.4], [-0.08, 2.4]] }, at: [-4, 0], fixed: true, ghost: true, colour: 7 }, { shape: { polygon: [[0.9, 0], [0.7, 0], [-0.08, 2.4], [0.08, 2.4]] }, at: [-4, 0], fixed: true, ghost: true, colour: 7 });
      const arm = bodies.length, mid = [(tip[0] + butt[0]) / 2, (tip[1] + butt[1]) / 2];
      bodies.push({ shape: { box: [long + short, 0.12] }, at: mid, angle: a, mass: 8, colour: 0, layer: 'treb' }, { shape: { box: [0.9, 0.9] }, at: [butt[0], butt[1] - 0.75], mass: 700, colour: 4, layer: 'treb', ghost: true }, { shape: { disc: 0.2 }, at: [tip[0] + 2.3, 0.21], mass: 6, face: 'cat', trail: true, trailLength: 900, friction: 0.4, bounce: 0.3, layer: 'treb', colour: 3 });
      joints.push({ kind: 'pin', a: {}, b: { body: arm }, at: pivot }, { kind: 'pin', a: { body: arm }, b: { body: arm + 1 }, at: [butt[0], butt[1] - 0.05] }, { kind: 'rope', through: [{ body: arm, at: [-(long + short) / 2, 0] }, { body: arm + 2 }] });
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) bodies.push({ shape: { box: [0.55, 0.55] }, at: [17 + j * 0.56, 0.275 + 0.55 * i], density: 150, colour: 2 + j, friction: 0.6, bounce: 0.1 });
      return { bodies, joints };
    },
    // The sling opens once it points far enough forward.
    each: world => { const rope = world.joints.find(j => j.kind === 'rope'), arm = world.bodies[4], cat = world.bodies[6]; if (!rope || !arm || !cat) return; if (cat.vx > 4 && cat.vy > 0 && Math.atan2(cat.vy, cat.vx) < 0.75) world.remove(rope); },
    view: () => ({ x: [-9.4, 20], y: [-1, 13] }),
  },
  {
    id: 'jelly', name: 'Jelly', group: 'Wild', words: 'A hundred little weights and a few hundred springs. Squash it, throw it, pull it apart.',
    build: () => { const parts = jelly(10, 8, 0.2, { at: [-0.9, 1.4], first: 3, k: 1500, damping: 1.5, face: true }); return { bodies: [floor(), wall(-3.4, 1), wall(3.4, -1), ...parts.bodies, { shape: { box: [0.6, 0.6] }, at: [0, 4], density: 120, colour: 0, friction: 0.5 }], springs: parts.springs }; },
    view: () => ({ x: [-3.5, 3.5], y: [-0.3, 4.6] }),
  },
  {
    id: 'rainbow', name: 'Light and glass', group: 'Wild', words: 'White light through a prism, a lens and a ball. Drag them about. Everything that is made of glass bends light, and so does water.',
    build: () => ({ gravity: 0, bodies: [{ shape: { polygon: [[-0.9, -0.6], [0.9, -0.6], [0, 0.96]] }, at: [-1.4, 0], glass: 1.62, abbe: 22, syrup: 20, density: 30, colour: 1 }, { shape: { disc: 0.6 }, at: [1.6, -1.1], glass: 1.5, abbe: 40, syrup: 20, density: 30, colour: 4 }, { shape: { box: [0.2, 1.8] }, at: [3.6, 0.3], angle: 0.5, mirror: true, syrup: 20, density: 30, colour: 7 }], lamps: [{ at: [-4.2, -0.45], angle: 0.24 }, { at: [-4.2, 1.7], angle: -0.12, nanometres: 532 }] }),
    view: () => ({ x: [-4.8, 4.8], y: [-2.7, 2.7] }),
  },
];
export { bob, duck, jelly, links };
void max; void sqrt;
