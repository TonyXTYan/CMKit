// More exam problems, in the form that practice.js describes.
import { traceRay, wayOfPiece } from '../../js/light-rays.js';
import { planarWorld } from '../../js/planar.js';
import { polygonArea } from '../../js/planar-shapes.js';
import { arrival, floor, g, show, swing, threshold, wall } from './practice.js';

const { abs, acos, acosh, asin, atan, atan2, cos, hypot, log, max, min, PI, round, sin, sqrt, tan } = Math;
const deg = PI / 180;
const it = id => more.find(one => one.id === id);
/** The tops of something that swings, [time, height], each from a parabola through three steps. */
const peaks = get => {
  const last = [], tops = [];
  return world => {
    last.push([world.time, get(world)]);
    if (last.length > 3) last.shift();
    if (last.length === 3 && last[1][1] >= last[0][1] && last[1][1] > last[2][1]) {
      const [[t0, a], [t1, b], [, c]] = last, bend = a - 2 * b + c, shift = (a - c) / 2 / bend;
      tops.push([t1 + shift * (t1 - t0), b - (a - c) * shift / 4]);
    }
    return tops;
  };
};
const glassAngle = (p, n = p.n) => asin(sin(p.angle * deg) / n) / deg;
/** What comes out of a prism when light falls on its left side: how far the light is turned, in degrees. */
function bendOf(world, incidence, apex) {
  // The left side leans by half the apex angle, so its normal points to 180° − apex/2.
  const way = -apex / 2 * deg + incidence * deg, x = -0.35 * tan(apex / 2 * deg) * 2, y = 0.1;
  const pieces = traceRay({ x: x - 3 * cos(way), y: y - 3 * sin(way), angle: way }, world.bodies, b => b.given.glass ? { n: b.given.glass } : null, { range: 40, most: 12 });
  const out = pieces.filter(q => !q.ends && q.bends === 2).sort((a, b) => b.power - a.power)[0];
  return out ? (way - wayOfPiece(out)) / deg : NaN;
}
const smallestBend = (world, apex) => {
  let best = Infinity, at = 0;
  for (let i = 5; i < 89; i += 0.5) { const bend = bendOf(world, i, apex); if (bend > 0 && bend < best) { best = bend; at = i; } }
  for (let i = at - 0.5; i <= at + 0.5; i += 0.01) { const bend = bendOf(world, i, apex); if (bend > 0 && bend < best) best = bend; }
  return best;
};

export const more = [
  // --- resonance ---
  {
    id: 'driven', name: 'A spring that is shaken', group: 'Resonance',
    sliders: { rate: ['Shakes each second', 'Hz', 0.3, 3, 0.05, 1.05], damping: ['Damping', 'N s/m', 1, 6, 0.1, 1.6], k: ['Stiffness', 'N/m', 30, 80, 1, 50] },
    ask: 'The hand moves 5 cm up and 5 cm down. How far up from the middle does the cat go, once it has settled?', unit: 'cm',
    build: p => ({ bodies: [{ shape: { box: [0.5, 0.08] }, at: [0, 0], moves: { y: [0.05, 2 * PI * p.rate, 0] }, colour: 7, ghost: true }, { shape: { disc: 0.12 }, at: [0, -1.2 - g / p.k], mass: 1, face: 'cat', upright: true, ghost: true }], springs: [{ a: { body: 0 }, b: { body: 1 }, k: p.k, damping: p.damping, rest: 1.2 }] }),
    view: p => ({ x: [-1.6, 1.6], y: [-1.95 - g / p.k, 0.25] }),
    answer: p => { const w = 2 * PI * p.rate, c = p.damping; return 5 * sqrt((p.k ** 2 + (c * w) ** 2) / ((p.k - w * w) ** 2 + (c * w) ** 2)); },
    measure: p => { let low = Infinity, high = -Infinity; const from = 12 / p.damping, to = from + max(2 / p.rate, 1.2); return w => { if (w.time < from) return undefined; const y = w.bodies[1].y; low = min(low, y); high = max(high, y); return w.time > to ? 50 * (high - low) : undefined; }; },
    why: p => { const w = 2 * PI * p.rate, w0 = sqrt(p.k); return ['With y for the cat and u for the hand, m y″ = −k (y − u) − c (y′ − u′). Try y = Re Y e^{iωt}: the free motion dies out and this part stays.', `|Y/u| = √((k² + c²ω²)/((k − mω²)² + c²ω²)) = ${show(it('driven').answer(p) / 5)}, with m = 1 kg.`, `On its own the cat would bounce at ω₀ = √(k/m) = ${show(w0 / 2 / PI)} Hz, and you shake at ${show(w / 2 / PI)} Hz. Near its own rate each push comes in time with the motion, and only the damping holds it back.`]; },
    off: 0.006,
  },
  {
    id: 'coupled', name: 'Two pendulums and a weak spring', group: 'Resonance',
    sliders: { length: ['Length', 'm', 0.5, 2, 0.1, 1], k: ['Stiffness of the spring', 'N/m', 0.6, 3, 0.1, 1.4] },
    ask: 'Only the left one swings at first. How long until all of the motion has gone over to the right one?', unit: 's',
    build: p => { const a = 9 * deg, L = p.length, bobAt = (x, t, face) => ({ shape: { disc: 0.12 }, at: [x + L * sin(t), -L * cos(t)], mass: 1, upright: true, ...face }); return { bodies: [bobAt(-0.5, -a, { face: 'cat', colour: 0 }), bobAt(0.5, 0, { face: 'cat', colour: 1 })], joints: [0, 1].map(i => ({ kind: 'rod', a: { at: [i - 0.5, 0] }, b: { body: i } })), springs: [{ a: { body: 0 }, b: { body: 1 }, k: p.k, rest: 1 }] }; },
    view: p => ({ x: [-1.5, 1.5], y: [-1.25 * p.length, 0.25] }),
    answer: p => PI / (sqrt(g / p.length + 2 * p.k) - sqrt(g / p.length)),
    measure: p => { const tops = peaks(w => abs(w.bodies[1].x - 0.5)), long = 1.35 * it('coupled').answer(p); return w => { const list = tops(w); if (w.time < long) return undefined; let at = 0; list.forEach((q, i) => { if (q[1] > list[at][1]) at = i; }); const [a, b, c] = [list[at - 1], list[at], list[at + 1]]; if (!a || !c) return w.time < 2 * long ? undefined : b?.[0] ?? NaN; const bend = a[1] - 2 * b[1] + c[1]; return b[0] + (a[1] - c[1]) / 2 / bend * (c[0] - a[0]) / 2; }; },
    why: p => { const w1 = sqrt(g / p.length), w2 = sqrt(g / p.length + 2 * p.k); return [`Two motions keep their shape. Side by side the spring does nothing: ω₁ = √(g/L) = ${show(w1)} rad/s. Against each other it is stretched twice: ω₂ = √(g/L + 2k/m) = ${show(w2)} rad/s.`, `One pendulum alone is both at once. They drift out of step, and after (ω₂ − ω₁) t = π the other pendulum has it all: t = ${show(PI / (w2 - w1))} s. Then it comes back.`]; },
    off: 0.006, gap: 'The formula is for small swings, and these start at 9°.',
  },
  {
    id: 'upright', name: 'Standing on its head', group: 'Resonance',
    sliders: { rate: ['Shakes each second', 'Hz', 22, 40, 1, 26], length: ['Length', 'm', 0.3, 0.7, 0.05, 0.5] },
    ask: 'Shaken fast by 4 cm up and down, the pendulum stays upside down and sways slowly. How long does one sway take?', unit: 's',
    build: p => ({ bodies: [{ shape: { box: [0.3, 0.06] }, at: [0, 0], moves: { y: [0.04, 2 * PI * p.rate, 0] }, colour: 7, ghost: true }, { shape: { disc: 0.07 }, at: [p.length * sin(0.1), p.length * cos(0.1)], v: [0, 0.04 * 2 * PI * p.rate], mass: 1, face: 'cat', upright: true }], joints: [{ kind: 'rod', a: { body: 0 }, b: { body: 1 } }], dt: 0.0005 }),
    view: p => ({ x: [-0.9 * p.length, 0.9 * p.length], y: [-0.2, 1.35 * p.length] }),
    answer: p => 2 * PI / sqrt((0.04 * 2 * PI * p.rate / p.length) ** 2 / 2 - g / p.length),
    measure: p => { const list = [], n = round(2000 / p.rate); let sum = 0; const cross = swing(() => sum / n); return w => { list.push(w.bodies[1].x); sum += list.at(-1); if (list.length > n) { sum -= list.shift(); return cross(w); } return undefined; }; },
    why: p => { const v = 0.04 * 2 * PI * p.rate; return ['Split the motion in a slow part θ and a fast ripple −(a/L) sin Ωt · sin θ. Averaged over one shake the ripple acts like a hill of energy m (aΩ)² sin²θ/4, which is lowest upright.', `So near the top θ″ = −((aΩ)²/2L² − g/L) θ. It stands if aΩ > √(2gL): here ${show(v)} m/s against ${show(sqrt(2 * g * p.length))} m/s.`, 'Kapitza found this in 1951. The formula is the first term for a small shake that is fast.']; },
    off: 0.025, gap: 'The formula is an average over the fast shake, so it is a few per cent off.',
  },
  // --- friction, collisions ---
  {
    id: 'ladder', name: 'A ladder slides down', group: 'Friction and rolling',
    sliders: { length: ['Length of the ladder', 'm', 2, 5, 0.1, 3], angle: ['It starts at', '°', 50, 80, 1, 70] },
    ask: 'Nothing rubs. How high is its top when it leaves the wall?', unit: 'm',
    build: p => { const a = p.angle * deg, L = p.length, t = 0.005; return { bodies: [floor(0, { friction: 0 }), wall(0, 1, { friction: 0 }), { shape: { box: [L, t] }, at: [L / 2 * cos(a) + t / 2 * sin(a), L / 2 * sin(a) + t / 2 * cos(a)], angle: -a, mass: 10, inertia: 10 * L * L / 12, friction: 0, bounce: 0, colour: 0, stroke: 6 }, wall(1.35 * L, -1, { friction: 0 })] }; },
    view: p => ({ x: [-0.4, 1.35 * p.length + 0.2], y: [-0.3, 1.02 * p.length] }),
    answer: p => 2 / 3 * p.length * sin(p.angle * deg),
    measure: () => { let off = 0, y; return w => { const wallAt = w.bodies[1], b = w.bodies[2], push = w.contacts.some(c => (c.a === wallAt || c.b === wallAt) && c.force > 1e-6); if (push || w.time < 0.05) { off = 0; y = 2 * b.y; return undefined; } return ++off > 4 ? y : undefined; }; },
    why: p => [`While both ends touch, the middle runs on a circle of radius L/2 about the corner. The energy gives θ′² = 3 (g/L)(sin α − sin θ), with I = m L²/12.`, `The wall pushes with m x″, which falls to nothing at sin θ = (2/3) sin α. So the top is then at two thirds of where it began, ${show(it('ladder').answer(p))} m.`, 'After that the ladder keeps the sideways speed that it has.'],
    off: 1.2e-2, gap: 'The ladder here is 5 mm thick, and the formula’s has no thickness.',
  },
  {
    id: 'ballistic', name: 'Bullet into a block', group: 'Collisions',
    sliders: { speed: ['Speed of the bullet', 'm/s', 30, 90, 1, 60], bullet: ['Bullet', 'g', 10, 60, 1, 40], block: ['Block', 'kg', 1, 4, 0.1, 1] }, // with a lighter one it could go over the top, where a swing has no height any more
    ask: 'The bullet stays in the block. How high does the block swing?', unit: 'cm',
    build: p => { const s = 0.24, L = 1.6; return { bodies: [{ shape: { box: [s, s] }, at: [0, -L], mass: p.block, colour: 0, label: show(p.block, 2), bounce: 0, friction: 0 }, { shape: { box: [0.07, 0.025] }, at: [-1.4, -L + 0.0], v: [p.speed, 0], mass: p.bullet / 1000, colour: 7, sticky: true, bounce: 0, friction: 0 }], joints: [-0.1, 0.1].map(x => ({ kind: 'rod', a: { at: [x, 0] }, b: { body: 0, at: [x, 0] }, length: L })) }; },
    view: () => ({ x: [-1.8, 1.8], y: [-1.95, 0.2] }), pace: 0.5,
    answer: p => { const m = p.bullet / 1000, u = m * p.speed / (m + p.block); return 100 * u * u / 2 / g; },
    measure: () => { let hit = false; return w => { const b = w.bodies[0]; hit ||= b.vx > 0.01; return hit && w.time > 0.1 && b.vx <= 0 ? 100 * (b.y + 1.6) : undefined; }; },
    why: p => { const m = p.bullet / 1000, u = m * p.speed / (m + p.block); return [`Energy is lost when the bullet gets stuck, but momentum is not: (m + M) u = m v, so u = ${show(u)} m/s.`, `After that nothing is lost, and ½ u² = g h gives h = u²/2g = ${show(100 * u * u / 2 / g)} cm.`, `Of the bullet’s energy only the share m/(m + M) = ${show(100 * m / (m + p.block), 2)} % is left for the swing. The rest warms the block.`]; },
    off: 0.001, gap: 'The bullet falls a little on its way.',
  },
  // --- circles, drag ---
  {
    id: 'hoop', name: 'Bead on a spinning hoop', group: 'Energy and circles',
    sliders: { rate: ['Turns each second', '', 0.3, 2, 0.05, 0.8], radius: ['Radius', 'm', 0.4, 1.2, 0.05, 0.8] },
    ask: 'The hoop spins about its upright line. How far round from the bottom does the bead come to rest?', unit: '°',
    build: p => ({ whirl: 2 * PI * p.rate, bodies: [{ shape: { arc: { at: [0, 0], r: p.radius, from: 0, sweep: 2 * PI } }, fixed: true, ghost: true, colour: 7 }, { shape: { disc: 0.07 }, at: [p.radius * sin(0.15), -p.radius * cos(0.15)], mass: 1, face: 'cat', upright: true, syrup: 1.2 }], joints: [{ kind: 'rod', a: {}, b: { body: 1 }, hidden: true }] }),
    view: p => ({ x: [-1.7 * p.radius, 1.7 * p.radius], y: [-1.25 * p.radius, 1.25 * p.radius] }),
    marks: p => [{ kind: 'ray', x: 0, y: -1.2 * p.radius, to: [0, 1.2 * p.radius] }],
    answer: p => { const c = g / ((2 * PI * p.rate) ** 2 * p.radius); return c >= 1 ? 0 : acos(c) / deg; },
    measure: () => { let still = 0; return w => { const b = w.bodies[1]; still = hypot(b.vx, b.vy) < 1e-5 ? still + 1 : 0; return still > 200 || w.time > 60 ? atan2(b.x, -b.y) / deg : undefined; }; },
    why: p => { const c = g / ((2 * PI * p.rate) ** 2 * p.radius); return ['Go round with the hoop. Gravity pulls down with m g and the spin pushes outwards with m ω² R sin θ. Along the wire they cancel where g sin θ = ω² R sin θ cos θ.', c < 1 ? `So cos θ = g/(ω²R) = ${show(c)}. The bottom, sin θ = 0, is a balance too, but the least nudge takes the bead away from it.` : `Here g/(ω²R) = ${show(c)} is more than one, so only the bottom is left. The bead climbs once ω² > g/R.`]; },
    off: 0.005,
  },
  {
    id: 'drag', name: 'Falling through air', group: 'Energy and circles',
    sliders: { mass: ['Mass of the cat', 'kg', 1, 10, 0.5, 4], drag: ['Drag of the parachute', 'kg/m', 0.5, 6, 0.1, 2] },
    ask: 'The air holds back with c v². What is the fastest that the cat falls?', unit: 'm/s',
    build: p => ({ bodies: [{ shape: { disc: 0.05 }, at: [0, -1e6], fixed: true, unseen: true, ghost: true }, { shape: { disc: 0.22 }, at: [0, 0], mass: p.mass, drag: p.drag, face: 'cat', upright: true }, { shape: [{ polygon: Array.from({ length: 13 }, (_, i) => { const a = PI * i / 12, r = 0.35 + 0.15 * sqrt(p.drag); return [r * cos(a), 0.75 * r * sin(a)]; }) }], at: [0, 0.75], mass: 0.001, ghost: true, colour: 3, upright: true }], joints: [{ kind: 'weld', a: { body: 1 }, b: { body: 2 }, at: [0, 0.4], hidden: true }], springs: [-1, 1].map(way => ({ a: { body: 1, at: [0.12 * way, 0.12] }, b: { body: 2, at: [way * (0.33 + 0.14 * sqrt(p.drag)), 0.02] }, k: 0, thin: true })) }),
    view: () => ({ x: [-2.6, 2.6], y: [-1.7, 1.7] }), follow: 1,
    answer: p => sqrt((p.mass + 0.001) * g / p.drag),
    measure: p => { const t = 9 * sqrt(p.mass / g / p.drag); return w => w.time > t ? -w.bodies[1].vy : undefined; },
    why: p => ['It speeds up until the drag is as large as the weight: c v² = m g.', `So v = √(m g/c) = ${show(it('drag').answer(p))} m/s. On the way v(t) = v tanh(g t/v), so it is within 1 % after t = 2.6 v/g = ${show(2.65 * it('drag').answer(p) / g)} s.`],
    off: 1e-3,
  },
  // --- spinning frames ---
  {
    id: 'turntable', name: 'Rolling across a turntable', group: 'Spinning frames',
    sliders: { turns: ['Turns each minute', '', 2, 20, 0.5, 8], speed: ['Speed of the ball', 'm/s', 0.5, 4, 0.1, 1.5] },
    ask: 'You ride along and aim for the flag on the rim, 2 m away. By what angle does the ball miss it?', unit: '°',
    build: p => ({ gravity: 0, turning: 2 * PI * p.turns / 60, bodies: [{ shape: { arc: { at: [0, 0], r: 2, from: 0, sweep: 2 * PI } }, fixed: true, ghost: true, colour: 4 }, { shape: { disc: 0.1 }, at: [0, 0], v: [0, p.speed], mass: 1, face: 'cat', trail: true, trailLength: 900, upright: true }] }),
    view: () => ({ x: [-3.2, 3.2], y: [-2.2, 2.9] }),
    marks: () => [{ kind: 'flag', x: 0, y: 2, words: '' }],
    answer: p => 2 * PI * p.turns / 60 * 2 / p.speed / deg,
    measure: () => { let last = 0, turned = 0; return w => { const b = w.bodies[1], a = atan2(b.x, b.y); turned += atan2(sin(a - last), cos(a - last)); last = a; return hypot(b.x, b.y) >= 2 ? abs(turned) / deg : undefined; }; },
    why: p => ['From the ground the ball goes straight, at the same speed, and nothing touches it. The table turns on under it.', `It needs t = R/v = ${show(2 / p.speed)} s, and the table turns by Ω t = ${show(it('turntable').answer(p))}° in that time.`, 'Whoever rides along has to invent a force that bends the path: the Coriolis force 2m v × Ω, and the centrifugal one with it.'],
    off: 0.002,
  },
  {
    id: 'foucault', name: 'Foucault’s pendulum', group: 'Spinning frames',
    sliders: { latitude: ['Latitude', '°', 10, 90, 1, 49], day: ['Length of the day', 's', 60, 240, 10, 120] },
    ask: 'On this little planet a day is short. Seen from above, how long until the line of swing has turned by a quarter?', unit: 's',
    build: p => ({ gravity: 0, turning: 2 * PI / p.day * sin(p.latitude * deg), bodies: [{ shape: { arc: { at: [0, 0], r: 1.12, from: 0, sweep: 2 * PI } }, fixed: true, ghost: true, colour: 7 }, { shape: { disc: 0.08 }, at: [1, 0], mass: 1, face: 'cat', trail: true, trailLength: 1500, upright: true }], springs: [{ a: {}, b: { body: 1 }, k: PI ** 2, rest: 0, thin: true, hidden: true }], dt: 0.002 }),
    view: () => ({ x: [-1.9, 1.9], y: [-1.25, 1.25] }), pace: 3,
    answer: p => p.day / 4 / sin(p.latitude * deg),
    measure: () => { const tops = peaks(w => hypot(w.bodies[1].x, w.bodies[1].y)); let seen = 0, angle = 0, before = [0, 0]; return w => { const list = tops(w); if (list.length === seen) return undefined; seen = list.length; const b = w.bodies[1]; let a = atan2(b.y, b.x); a += PI * round((angle - a) / PI); angle = a; const now = [list.at(-1)[0], abs(a)]; if (now[1] >= PI / 2) return before[0] + (PI / 2 - before[1]) / (now[1] - before[1]) * (now[0] - before[0]); before = now; return undefined; }; },
    why: p => [`Only the part of the planet’s turning about your own upright line counts, Ω sin φ. In a frame at rest the pendulum keeps its line, so on the ground the line turns the other way with Ω sin φ.`, `A quarter takes T/(4 sin φ) = ${show(it('foucault').answer(p))} s. In Paris a full turn takes 24 h/sin 49° = 32 h, and at the equator it never turns.`, 'The planet is drawn from above, so the swing is a spring towards the middle, which is what gravity does for a small swing.'],
    off: 0.001, gap: 'The line can only be read at the end of each swing.',
  },
  {
    id: 'chain', name: 'A chain slides off a table', group: 'Energy and circles',
    sliders: { over: ['Hanging over at the start', 'cm', 10, 60, 5, 25] },
    ask: 'The chain is 1.5 m long and nothing rubs. How long until its end leaves the table?', unit: 's',
    build: p => {
      // Beads in a smooth guide round the corner, which stands for a chain without thickness.
      const n = 50, l = 1.5 / n, r = 0.011, R = 0.05, bodies = [], joints = [], quarter = PI / 2 * R, a = p.over / 100;
      bodies.push({ shape: { polygon: [[-1.7, -R - 0.06], [0, -R - 0.06], [0, -R], [-0.02, -R + 0.03], [-0.02, -r - 0.012], [-1.7, -r - 0.012]] }, fixed: true, ghost: true, colour: 7 },
        { shape: [{ line: [[0, -r], [-1.8, -r]], ends: [false, true] }, { arc: { at: [0, -R], r: R - r, from: PI / 2, sweep: -PI / 2 } }, { line: [[R - r, -1.2], [R - r, -R]], ends: [true, false] }, { arc: { at: [0, -R], r: R + r, from: PI / 2, sweep: -PI / 2 } }, { line: [[R + r, -R], [R + r, -0.6]], ends: [false, true] }], fixed: true, friction: 0, unseen: true }, floor(-1.8));
      for (let i = 0; i < n; i++) {
        const s = a - R - (i + 0.5) * l; // how far along the guide, from where the corner ends
        const at = s >= 0 ? [R, -R - s] : s > -quarter ? [R * cos(-s / R), -R + R * sin(-s / R)] : [s + quarter, 0];
        bodies.push({ shape: { disc: r }, at, mass: 0.01, friction: 0, bounce: 0, upright: true, layer: 'chain', colour: i ? 1 : 0, ...(i ? { plain: true } : {}) });
        if (i) joints.push({ kind: 'rod', a: { body: i + 2 }, b: { body: i + 3 } });
      }
      return { bodies, joints, dt: 0.003 }; // three times the usual step, or it would be slower than real time
    },
    view: () => ({ x: [-1.7, 0.9], y: [-1.95, 0.25] }),
    answer: p => sqrt(1.5 / g) * acosh(1.5 / (p.over / 100)),
    measure: () => arrival(w => -w.bodies.at(-1).x),
    why: p => ['Only the part x that hangs down is pulled, but all of the chain has to move: L x″ = g x.', `So x = a cosh(t √(g/L)), and x = L at t = √(L/g) arcosh(L/a) = ${show(it('chain').answer(p))} s.`, 'It has no frame that spins, but it is the same equation as for a bead in a tube that is whirled round, with g/L in the place of ω².'],
    off: 0.04, gap: 'This chain has fifty links and a rounded corner, and the formula’s has neither.',
  },
  // --- water and pressure ---
  {
    id: 'overboard', name: 'Overboard', group: 'Water and pressure',
    sliders: { rock: ['Rock', 'kg', 200, 700, 20, 500], density: ['Density of the rock', 'kg/m³', 1500, 5000, 100, 2500] },
    ask: 'The rock falls off the raft and sinks. By how much does the water in the pool go down?', unit: 'cm',
    build: p => { const r = sqrt(p.rock / p.density / 2.6), deep = (283 + p.rock) / 2000, stone = [[-0.95, -0.7], [0.8, -0.7], [1.1, 0], [0.5, 0.75], [-0.6, 0.8], [-1.1, 0.1]].map(q => q.map(v => v * r)); const size = polygonArea(stone.flat()) / (p.rock / p.density); stone.forEach(q => { q[0] /= sqrt(size); q[1] /= sqrt(size); }); return { bodies: [floor(-1.7), wall(-2.2, 1), wall(2.2, -1), { shape: { box: [2, 0.55] }, at: [-0.6, 0.276 - deep], density: 250, colour: 0, friction: 0.3, bounce: 0 }, { shape: { polygon: stone }, at: [-0.6, 0.552 - deep + 0.7 * r], mass: p.rock, colour: 7, friction: 0.1, bounce: 0 }, { shape: { disc: 0.17 }, at: [-1.35, 0.73 - deep], mass: 8, face: 'cat', friction: 1, bounce: 0, upright: true }], pools: [{ x: [-2.2, 2.2], bottom: -1.7, level: 0 }] }; },
    view: () => ({ x: [-2.4, 2.4], y: [-1.95, 1.6] }),
    each: world => { const rock = world.bodies[4]; if (rock && world.time > 4 && !world.pushed) { world.pushed = true; rock.vx += 3.6; } },
    marks: (p, w) => w.memo ? [{ kind: 'level', y: w.memo, words: 'Before' }] : [],
    answer: p => 100 * (p.rock / 1000 - p.rock / p.density) / 4.4,
    measure: () => { let sum = 0, n = 0; return w => { const { level } = w.pools[0]; if (w.time > 3.9 && w.memo === undefined) w.memo = level; if (w.time > 10) { sum += level; n++; } return n > 2000 ? 100 * (w.memo - sum / n) : undefined; }; },
    why: p => [`On the raft the rock pushes its weight of water aside, ${show(p.rock / 1000)} m³ for each metre into the picture. On the floor of the pool it takes only its own room, ${show(p.rock / p.density)} m³.`, `The difference, spread over 4.4 m of pool, is ${show(it('overboard').answer(p))} cm. The level goes down whenever the rock is denser than water.`],
    off: 0.012, gap: 'The raft still bobs a little when the level is read.',
  },
  {
    id: 'press', name: 'Hydraulic press', group: 'Water and pressure', tries: true,
    sliders: { load: ['Car', 'kg', 400, 2000, 50, 1000], ratio: ['The wide piston has more area by', '×', 5, 50, 1, 20] },
    ask: 'Which weight on the narrow piston just holds the car?', unit: 'kg', most: 400, first: p => 1.5 * p.load / p.ratio,
    // The narrow piston has a rod with a plate for the weight, and a tube that it can't leave: its ends are 0.13 m above the floor and just under the rim.
    build: (p, guess) => {
      const wide = 2.2, thin = wide / p.ratio, m = max(0.5, guess), x = -1.6, r = 0.1 + 0.022 * sqrt(m), rim = 1.15, solid = { fixed: true, colour: 7, friction: 0.4 };
      const tube = [[x - thin / 2 - 0.04, 0.02, 0.08, rim], [x + thin / 2 + 0.04, 0.24, 0.08, rim], [1 - wide / 2 - 0.04, 0.24, 0.08, 1.3], [1 + wide / 2 + 0.04, 0.02, 0.08, 1.3]];
      return { bodies: [
        { shape: [{ box: [thin * 0.96, 0.14] }, { box: [min(0.06, thin / 2), 0.85], at: [0, 0.48] }, { box: [0.5, 0.06], at: [0, 0.93] }], at: [x, 0.75], mass: 0.001, colour: 7, ghost: true },
        { shape: { box: [wide * 0.98, 0.14] }, at: [1, 0.75], mass: 0.001, colour: 7, ghost: true },
        { shape: { disc: r }, at: [x, 1.71 + r], mass: m, face: 'cat', upright: true, syrup: 25 },
        { shape: [{ box: [1.7, 0.34] }, { box: [0.9, 0.34], at: [-0.05, 0.3] }], at: [1, 1.21], mass: p.load, colour: 1, upright: true, syrup: 25 },
        { shape: [{ disc: 0.2, at: [-0.55, 0] }, { disc: 0.2, at: [0.55, 0] }], at: [1, 1.02], mass: 0.001, colour: 7, ghost: true, upright: true },
        ...tube.map(([left, low, w, high]) => ({ shape: { box: [w, high - low] }, at: [left, (low + high) / 2], ...solid })), floor(0)],
      joints: [{ kind: 'slide', a: { at: [x, 0] }, b: { body: 0, at: [0, 0] }, axis: [0, 1], least: 0.33, most: rim - 0.08 }, { kind: 'slide', a: { at: [1, 0] }, b: { body: 1 }, axis: [0, 1], least: 0.33, most: 1.2 }, { kind: 'press', a: { body: 0 }, axisA: [0, -1], areaA: 1, b: { body: 1 }, axisB: [0, -1], areaB: p.ratio, floor: 0.02, wideA: thin, wideB: wide },
        ...[[0, 2, x, 1.71], [1, 3, 1, 0.82], [3, 4, 1, 1.02]].map(([a, b, at, y]) => ({ kind: 'weld', a: { body: a }, b: { body: b }, at: [at, y], hidden: true }))] };
    },
    view: () => ({ x: [-2.6, 2.6], y: [-0.3, 2.9] }),
    answer: p => p.load / p.ratio,
    measure: p => threshold(guess => planarWorld(it('press').build(p, guess)).step(0.001).bodies[3].vy > 0, 0.5, 450),
    judge: (p, guess) => abs(guess * p.ratio / p.load - 1) < 0.02 ? 'The car hangs still.' : guess * p.ratio > p.load ? 'The car goes up.' : 'The car goes down.',
    why: p => ['The pressure is the same all through the liquid, so F₁/A₁ = F₂/A₂.', `The weight needed is M A₁/A₂ = ${show(p.load / p.ratio)} kg. No energy comes for free: the narrow piston goes down ${p.ratio} times as far as the car goes up.`, 'The weight of the liquid is left out here.'],
    off: 0.006, gap: 'The search for the weight stops within a tenth of a kilogram.',
  },
  {
    id: 'piston', name: 'Bouncing on air', group: 'Water and pressure',
    sliders: { mass: ['Mass of the piston', 'kg', 5, 60, 1, 20], length: ['Column of air', 'm', 0.4, 1.2, 0.05, 0.8] },
    ask: 'A piston of 1 dm² rests on trapped air. Pushed a little, how long does one bounce take?', unit: 's',
    build: p => { const A = 0.01, P = 101325 + p.mass * g / A, L = p.length; return { bodies: [{ shape: { box: [0.58, 0.14] }, at: [0, L + 0.07], v: [0, -0.12 * sqrt(L)], mass: p.mass, colour: 0, label: `${p.mass} kg` }, ...[[-0.33, 0.75, 0.06, 1.62], [0.33, 0.75, 0.06, 1.62], [0, -0.03, 0.72, 0.06], [-0.27, 1.53, 0.06, 0.06], [0.27, 1.53, 0.06, 0.06]].map(([x, y, w, h]) => ({ shape: { box: [w, h] }, at: [x, y], fixed: true, colour: 7 }))], joints: [{ kind: 'slide', a: {}, b: { body: 0 }, axis: [0, 1], least: 0.09, most: 1.43 }], gases: [{ a: {}, b: { body: 0, at: [0, -0.07] }, axis: [0, 1], area: A, pressure: P, gamma: 1.4, wide: 0.6 }] }; },
    view: () => ({ x: [-1.5, 1.5], y: [-0.2, 1.75] }), pace: 0.4,
    answer: p => { const A = 0.01, P = 101325 + p.mass * g / A; return 2 * PI * sqrt(p.mass * p.length / (1.4 * P * A)); },
    measure: p => swing(w => w.bodies[0].y - p.length - 0.07),
    why: p => { const P = 101325 + p.mass * g / 0.01; return ['The bounce is too quick for heat to flow, so p V^γ stays the same, with γ = 1.4 for air. A small push down by x raises the pressure by γ p x/L.', `That is a spring with k = γ p A/L = ${show(1.4 * P * 0.01 / p.length)} N/m, and T = 2π√(m/k). The pressure p = p₀ + m g/A carries the piston too.`, 'Rüchardt measured γ this way in 1929, with a steel ball in a glass tube.']; },
    off: 0.001, gap: 'The formula is for a very small push.',
  },
  // --- statics ---
  {
    id: 'seesaw', name: 'See-saw', group: 'Statics', tries: true,
    sliders: { big: ['Big cat', 'kg', 20, 60, 1, 40], small: ['Small cat', 'kg', 10, 40, 1, 25], sits: ['The big cat sits at', 'm', 0.3, 1, 0.05, 0.6] },
    ask: 'How far from the middle must the small cat sit?', unit: 'm', most: 4, first: p => 1.5 * p.sits,
    build: (p, guess) => { const R = 0.06 * sqrt(p.big), r = 0.06 * sqrt(p.small), long = max(2.4, guess + 0.5, 1.1 * it('seesaw').answer(p)); return { bodies: [floor(-1.1), { shape: { polygon: [[-0.32, -1.1], [0.32, -1.1], [0.05, 0], [-0.05, 0]] }, fixed: true, ghost: true, colour: 7 }, { shape: { box: [2 * long, 0.1] }, at: [0, 0], mass: 5, colour: 0, syrup: 0 }, { shape: { disc: R }, at: [-p.sits, 0.05 + R], mass: p.big, face: 'cat', colour: 1, upright: true, syrup: 25, ghost: true }, { shape: { disc: r }, at: [guess, 0.05 + r], mass: p.small, face: 'cat', colour: 3, upright: true, syrup: 25, ghost: true }], joints: [{ kind: 'pin', a: {}, b: { body: 2 }, at: [0, 0] }, { kind: 'pin', a: { body: 2 }, b: { body: 3 }, at: [-p.sits, 0], hidden: true }, { kind: 'pin', a: { body: 2 }, b: { body: 4 }, at: [guess, 0], hidden: true }] }; },
    view: (p, guess = 0) => { const w = max(2.6, 1.15 * it('seesaw').answer(p) + 0.4, guess + 0.7); return { x: [-w, w], y: [-1.4, 1.5] }; },
    answer: p => p.sits * p.big / p.small,
    measure: p => threshold(guess => planarWorld(it('seesaw').build(p, guess)).step(0.001).bodies[2].w < 0, 0.05, 7),
    judge: (p, guess) => { const right = it('seesaw').answer(p); return abs(guess / right - 1) < 0.02 ? 'It balances.' : guess > right ? 'The small cat goes down.' : 'The big cat goes down.'; },
    why: p => ['It balances when both turn it equally hard: M g D = m g d.', `So d = D M/m = ${show(it('seesaw').answer(p))} m. The plank pulls down in the middle and doesn’t count.`],
    off: 0.003,
  },
  {
    id: 'truss', name: 'A bridge of bars', group: 'Statics',
    sliders: { load: ['Load', 'kg', 100, 900, 10, 400], height: ['Height of the frame', 'm', 0.5, 2, 0.1, 1] },
    ask: 'How hard is the bar under the middle stretched?', unit: 'N',
    build: p => {
      const h = p.height, knot = (x, y, more) => ({ shape: { disc: 0.07 }, at: [x, y], mass: 4, weightless: true, upright: true, colour: 7, plain: true, layer: 'truss', ...more });
      const s = 0.03 * sqrt(p.load), bodies = [0, 1, 2, 3, 4].map(i => knot(i * 1.2, 0)).concat([0.5, 1.5, 2.5, 3.5].map(i => knot(i * 1.2, h)));
      bodies.push({ shape: { box: [s, s] }, at: [2.4, -0.55 - s / 2], mass: p.load, colour: 0, label: `${p.load} kg`, bounce: 0, layer: 'truss' }, ...[[-0.6, -1.24], [5.4, -1.24]].map(([x, y]) => ({ shape: { box: [1.2, 2.3] }, at: [x, y], fixed: true })), floor(-2.1));
      const bar = (a, b) => ({ kind: 'rod', a: { body: a }, b: { body: b }, breaks: max(12000, 2 * it('truss').answer(p)) }); // it holds its load, and breaks when somebody pulls at it
      return { bodies, joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'slide', a: { at: [0, 0] }, b: { body: 4 }, axis: [1, 0] }, ...[[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [0, 5], [5, 1], [1, 6], [6, 2], [2, 7], [7, 3], [3, 8], [8, 4]].map(([a, b]) => bar(a, b)), { kind: 'rope', through: [{ body: 2 }, { body: 9, at: [0, s / 2] }] }] };
    },
    // The formula leaves out the weight of the bars, and so does this, until one breaks: then the pieces must fall.
    each: w => { if (w.joints.filter(j => j.kind === 'rod').length < 15) for (const b of w.bodies) b.weightless = false; },
    view: () => ({ x: [-1, 5.8], y: [-2.3, 2.25] }),
    marks: (p, w) => w.joints.filter(j => j.kind === 'rod').length < 15 ? [] : w.joints.filter(j => j.kind === 'rod' && abs(j.force) > 1).map(j => ({ kind: 'words', room: 0.8 * j.length, ...(abs(j.a.y - j.b.y) < 0.1 ? { x: (j.a.x + j.b.x) / 2, y: (j.a.y + j.b.y) / 2 + (j.a.y > 0.1 ? 0.15 : -0.16) } : { x: 0.66 * j.a.x + 0.34 * j.b.x, y: 0.66 * j.a.y + 0.34 * j.b.y }), // the slanting ones take turns, high and low
      words: (j.a.y + j.b.y) / 2 < 0.1 && abs((j.a.x + j.b.x) / 2 - 1.8) < 0.1 && w.time <= 0.5 ? '?' : show(abs(j.force), 3), tone: j.force < 0 ? 'pull' : 'press' })),
    answer: p => 0.75 * p.load * g * 1.2 / p.height,
    measure: () => w => w.time > 0.5 ? -w.joints.find(j => j.kind === 'rod' && j.a === w.bodies[1] && j.b === w.bodies[2])?.force : undefined,
    why: p => ['Each end carries half of the load. Cut the bridge just left of the middle and take turning effects about the knot above the cut, 1.8 m from the left end: two of the three cut bars pass through it.', `So S h = (W/2) × 1.8 m, and S = ${show(it('truss').answer(p))} N. A higher frame needs less.`, 'Red bars are stretched and blue ones squeezed. In this frame a bar breaks at 12 kN: hang a cat or two on it.'],
    off: 0.001,
  },
  // --- light ---
  {
    id: 'snell', name: 'Light into glass', group: 'Light',
    sliders: { angle: ['The light comes in at', '°', 5, 85, 1, 50], n: ['Refractive index', '', 1.1, 2.4, 0.01, 1.52] },
    ask: 'At what angle to the upright line does it go on in the glass?', unit: '°',
    build: p => ({ gravity: 0, bodies: [{ shape: { box: [5, 1.4] }, at: [0, -0.7], fixed: true, glass: p.n, colour: 1 }], lamps: [{ at: [-1.5 * sin(p.angle * deg), 1.5 * cos(p.angle * deg)], angle: p.angle * deg - PI / 2, nanometres: 650, waits: true }] }),
    view: () => ({ x: [-2.5, 2.5], y: [-1.8, 1.7] }),
    marks: () => [{ kind: 'ray', x: 0, y: -1.4, to: [0, 1.4] }],
    answer: p => glassAngle(p),
    measure: () => w => { const { at, angle } = w.lamps[0], piece = traceRay({ x: at[0], y: at[1], angle }, w.bodies, b => ({ n: b.given.glass })).find(q => q.bends === 1 && q.y1 < q.y0); return w.time > 0.3 ? abs(atan2(piece.x1 - piece.x0, piece.y0 - piece.y1)) / deg : undefined; },
    why: p => [`In glass light goes n times more slowly. The wave crests have to fit together along the surface, so sin α = n sin β.`, `β = arcsin(sin ${p.angle}°/${p.n}) = ${show(glassAngle(p))}°. It leaves the bottom with the angle that it came in with. A little light is turned back at each surface.`],
    off: 1e-9,
  },
  {
    id: 'inside', name: 'Trapped light', group: 'Light', tries: true,
    sliders: { n: ['Refractive index', '', 1.2, 2.4, 0.01, 1.5] },
    ask: 'From which angle on does no light get out through the flat side?', unit: '°', most: 89, first: () => 30,
    build: (p, guess) => { const a = min(89, guess) * deg, enters = 270 - a / deg;
      // Half a disc of many flat sides, one of which stands square to the light.
      const half = [...Array.from({ length: 181 }, (_, i) => 180 + i).filter(t => abs(t - enters) > 0.6), enters - 0.5, enters + 0.5].filter(t => t <= 360).sort((x, y) => x - y).map(t => [1.2 * cos(t * deg), 1.2 * sin(t * deg)]); return { gravity: 0, bodies: [{ shape: { polygon: half }, fixed: true, glass: p.n, colour: 1 }], lamps: [{ at: [-1.9 * sin(a), -1.9 * cos(a)], angle: PI / 2 - a, nanometres: 650, waits: true }] }; },
    view: () => ({ x: [-2.6, 2.6], y: [-2.1, 1.5] }), after: 0.2,
    marks: () => [{ kind: 'ray', x: 0, y: -1.4, to: [0, 1.2] }],
    answer: p => asin(1 / p.n) / deg,
    measure: p => threshold(guess => escapes(p, guess), 5, 88),
    judge: (p, guess) => escapes(p, guess) ? 'Some light gets out.' : guess < it('inside').answer(p) + 1 ? 'All of it is turned back, only just.' : 'All of it is turned back.',
    why: p => ['Going out, n sin β = sin α. The light outside would need sin α above 1 once sin β > 1/n, and there is no such angle.', `So the edge is at arcsin(1/n) = ${show(it('inside').answer(p))}°. Past it the surface is a perfect mirror, which is how a glass fibre keeps its light.`],
    off: 0.001,
  },
  {
    id: 'prism', name: 'The least that a prism bends', group: 'Light',
    sliders: { apex: ['Angle at the top', '°', 30, 65, 1, 60], n: ['Refractive index', '', 1.3, 1.7, 0.01, 1.5] },
    ask: 'Turn the lamp as you like: what is the smallest angle by which the prism bends the light?', unit: '°',
    build: p => { const t = tan(p.apex / 2 * deg), a = asin(p.n * sin(p.apex / 2 * deg)), way = a - p.apex / 2 * deg, x = -0.7 * t, y = 0.1; return { gravity: 0, bodies: [{ shape: { polygon: [[-1.6 * t, -0.8], [1.6 * t, -0.8], [0, 0.8]] }, fixed: true, glass: p.n, colour: 1 }], lamps: [{ at: [x - 1.7 * cos(way - 0.18), y - 1.7 * sin(way - 0.18)], angle: way - 0.18, nanometres: 589 }] }; },
    view: () => ({ x: [-2.8, 2.8], y: [-1.6, 1.6] }),
    each: (world, p) => { const lamp = world.lamps[0]; if (!lamp || world.held) return; const t = tan(p.apex / 2 * deg), a = asin(p.n * sin(p.apex / 2 * deg)) - p.apex / 2 * deg + 0.18 * sin(1.2 * world.time - PI / 2); lamp.angle = a; lamp.at = [-0.7 * t - 1.7 * cos(a), 0.1 - 1.7 * sin(a)]; },
    answer: p => 2 * asin(p.n * sin(p.apex / 2 * deg)) / deg - p.apex,
    measure: p => w => w.time > 2.6 ? smallestBend(w, p.apex) : undefined,
    why: p => ['Run the light backwards and the way out becomes the way in, with the same bend. If the least bend is at one angle only, the light must go through evenly, with β = A/2 inside at both faces.', `So α = arcsin(n sin(A/2)) and the bend is 2α − A = ${show(it('prism').answer(p))}°. This is how one measures n.`],
    off: 1e-3,
  },
  // --- orbits ---
  {
    id: 'year', name: 'A year', group: 'Orbits',
    sliders: { speed: ['Launch speed, circular orbit = 1', '', 0.7, 1.3, 0.01, 1.15] },
    ask: 'In a circle a year takes 6 s. The planet starts at the same distance with this speed. How long is its year?', unit: 's',
    build: p => ({ gravity: 0, attraction: { G: (2 * PI / 6) ** 2, power: 2, core: 0.16 }, bodies: [{ shape: { disc: 0.16 }, mass: 1, fixed: true, colour: 5, ghost: true }, { shape: { disc: 0.06 }, at: [1, 0], v: [0, p.speed * 2 * PI / 6], mass: 1e-6, colour: 1, trail: true, trailLength: 2000, ghost: true }] }),
    view: p => { const a = 1 / (2 - p.speed ** 2), far = 2 * a - 1; return { x: [-1.15 * max(1, far), 1.4], y: [-1.15 * max(1, a), 1.15 * max(1, a)] }; },
    answer: p => 6 * (2 - p.speed ** 2) ** -1.5,
    measure: () => { let last = 0; return w => { const b = w.bodies[1], found = last < 0 && b.y >= 0 ? w.time - b.y / b.vy : undefined; last = b.y; return found; }; },
    why: p => [`The energy sets the size of the ellipse: v²/2 − GM/r = −GM/2a. With v = s v₀ that is a = r/(2 − s²) = ${show(1 / (2 - p.speed ** 2))} r.`, `Kepler’s third law says T ∝ a^{3/2}, so T = 6 s × ${show((2 - p.speed ** 2) ** -1.5)}. At s = √2 the year never ends.`],
    off: 1e-4,
  },
  {
    id: 'slingshot', name: 'Slingshot', group: 'Orbits',
    sliders: { planet: ['Speed of the planet', 'km/s', 5, 20, 0.5, 13], probe: ['Speed of the probe', 'km/s', 5, 20, 0.5, 10], miss: ['It aims past by', '', 1, 6, 0.1, 2] },
    ask: 'The planet comes the other way and swings the probe round. How fast does the probe leave?', unit: 'km/s',
    build: p => { // It starts with the speed and the aim that it would have had far away.
      const u = p.planet + p.probe, now = sqrt(u * u + 800 / 60); return { gravity: 0, attraction: { G: 400, power: 2, core: 0.1 }, bodies: [{ shape: { disc: 0.45 }, at: [p.planet * 60 / u, 0], moves: { v: [-p.planet, 0] }, mass: 1, colour: 0, ghost: true }, { shape: { disc: 0.16 }, at: [-p.probe * 60 / u, p.miss * u / now], v: [now - p.planet, 0], mass: 1e-9, face: 'cat', trail: true, trailLength: 3000, ghost: true, upright: true }], dt: 0.001 }; },
    view: () => ({ x: [-24, 14], y: [-12, 12] }), pace: 0.6,
    answer: p => { const u = p.planet + p.probe, turn = 2 * atan(400 / p.miss / u ** 2); return hypot(-p.planet + u * cos(turn), u * sin(turn)); },
    measure: p => { let close = Infinity; return w => { const [a, b] = w.bodies, d = hypot(a.x - b.x, a.y - b.y); close = min(close, d); if (!(d > 60 && w.time > 1.2 * 60 / (p.planet + p.probe))) return undefined; const vx = b.vx + p.planet, vy = b.vy, v = hypot(vx, vy), k = sqrt(v * v - 800 / d) / v; return hypot(k * vx - p.planet, k * vy); }; },
    why: p => { const u = p.planet + p.probe, turn = 2 * atan(400 / p.miss / u ** 2); return [`Ride with the planet. There the probe comes in with u = v + V = ${show(u)} km/s and leaves with the same speed, only turned by δ = 2 arctan(GM/b u²) = ${show(turn / deg)}°.`, `Back in the frame of the Sun the planet’s own speed is added again: |V + u′| = ${show(it('slingshot').answer(p))} km/s. Turned right round it would be v + 2V.`, 'The energy comes from the planet, which slows down by next to nothing. Lengths and masses here are in made-up units.']; },
    off: 0.008, gap: 'The probe starts 60 planet sizes away and not from infinity.',
  },
  {
    id: 'notsquare', name: 'If gravity weren’t inverse square', group: 'Orbits',
    sliders: { power: ['Force ∝ 1/r to the power', '', 0, 2.8, 0.05, 1.5] },
    ask: 'The orbit is nearly a circle. Through what angle does the planet go from one closest point to the next?', unit: '°',
    build: p => ({ gravity: 0, attraction: { G: 4, power: p.power, core: 0.12 }, bodies: [{ shape: { disc: 0.12 }, mass: 1, fixed: true, colour: 5, ghost: true }, { shape: { disc: 0.05 }, at: [1, 0], v: [0, 2 * (1 + 0.08 * (3 - p.power) / 3)], mass: 1e-6, colour: 1, trail: true, trailLength: 2500, ghost: true }] }),
    view: () => ({ x: [-2, 2], y: [-1.35, 1.35] }),
    answer: p => 360 / sqrt(3 - p.power),
    measure: () => { const lows = peaks(w => -hypot(w.bodies[1].x, w.bodies[1].y)); let last = 0, turned = 0, before; return w => { const b = w.bodies[1], a = atan2(b.y, b.x); turned += atan2(sin(a - last), cos(a - last)); last = a; const list = lows(w); if (!list.length || list.length === before) return undefined; before = list.length; const back = w.time - list.at(-1)[0], r2 = b.x ** 2 + b.y ** 2; return (turned - back * (b.x * b.vy - b.y * b.vx) / r2) / deg; }; },
    why: p => ['Near a circle the distance wobbles about its mean. With the angular momentum held fixed, the wobble has ω_r² = (3 − n) ω² for a force ∝ 1/rⁿ.', `So the closest points are 360°/√(3 − n) = ${show(it('notsquare').answer(p))}° apart. Only n = 2 gives 360° and n = −1, a spring, 180°: these are the two laws whose orbits close.`, 'Above n = 3 no orbit holds: the least nudge sends the planet in or away.'],
    off: 0.002, gap: 'The formula is for an orbit as near to a circle as you like.',
  },
  // --- changing mass ---
  {
    id: 'rocket', name: 'Rocket', group: 'Changing mass',
    sliders: { fuel: ['Fuel, share of the mass', '%', 20, 95, 1, 80], speed: ['Speed of the exhaust', 'm/s', 50, 300, 10, 100], rate: ['It burns for', 's', 1, 5, 0.5, 3] },
    ask: 'Far from any planet, how fast is it when the tank is empty?', unit: 'm/s',
    build: p => ({ gravity: 0, bodies: [{ shape: [{ box: [0.5, 1.5] }, { polygon: [[-0.25, 0.75], [0.25, 0.75], [0, 1.25]] }, { polygon: [[-0.25, -0.75], [-0.25, -0.2], [-0.55, -0.8]] }, { polygon: [[0.25, -0.75], [0.55, -0.8], [0.25, -0.2]] }], at: [0, 0], mass: 100, colour: 7, burns: { rate: p.fuel / p.rate, speed: p.speed, fuel: p.fuel }, trail: true, trailLength: 120 }] }),
    view: () => ({ x: [-6, 6], y: [-4, 4] }), follow: 0,
    answer: p => -p.speed * log(1 - p.fuel / 100),
    measure: () => w => w.bodies[0].burns.fuel === 0 ? w.bodies[0].vy : undefined,
    why: p => ['The gas thrown out in a short time carries momentum u dm backwards, and the rocket gains as much: m dv = −u dm.', `Add it up from full to empty: v = u ln(m₀/m₁) = ${p.speed} × ln ${show(100 / (100 - p.fuel))} = ${show(it('rocket').answer(p))} m/s. How fast it burns doesn’t matter.`, 'To go faster than its exhaust it must be more than 63 % fuel.'],
    off: 0.002,
  },
  {
    id: 'raindrop', name: 'A raindrop that grows', group: 'Changing mass',
    sliders: { mist: ['Mist in the air', 'g/m³', 5000, 40000, 1000, 20000] },
    ask: 'A tiny drop falls through mist that is at rest and picks up all that it meets. What is its acceleration?', unit: 'm/s²',
    build: p => { const r = 0.004; return { bodies: [{ shape: { disc: r }, at: [0, 0], mass: 1000 * 4 / 3 * PI * r ** 3, sweeps: p.mist / 1000, colour: 1, plain: true, ghost: true, trail: true, trailLength: 200 }] }; },
    view: () => ({ x: [-1.2, 1.2], y: [-0.75, 0.75] }), follow: 0, pace: 2, rests: 1,
    answer: () => g / 7,
    measure: () => { let before; return w => { if (w.time < 12) return undefined; before ??= [w.time, w.bodies[0].vy]; return w.time > 13 ? (before[1] - w.bodies[0].vy) / (w.time - before[0]) : undefined; }; },
    why: () => ['The mist has to be brought up to speed: d(m v)/dt = m g. The drop gains dm/dt ∝ r² v, and m ∝ r³, so its radius grows in proportion to the way it has fallen.', 'Then m ∝ x³. Try v² = 2 a x: d(m v)/dt = m (3 v²/x + a) = m (6a + a), so a = g/7 = 1.40 m/s². How thick the mist is doesn’t matter.', 'Real drops are held back by the air, which is left out here. The mist is thousands of times thicker than a cloud, so that one can see the drop grow.'],
    off: 0.001, gap: 'It takes a while until the size that it started with is forgotten.',
  },
];
function escapes(p, guess) {
  const world = planarWorld(it('inside').build(p, guess)), { at, angle } = world.lamps[0];
  return traceRay({ x: at[0], y: at[1], angle, nanometres: 650 }, world.bodies, b => ({ n: b.given.glass }), { faintest: 1e-6 }).some(q => q.bends === 2 && q.y1 > 0.01 && abs(q.x0) < 0.01);
}
