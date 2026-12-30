// Exam problems for the sandbox. Each has numbers to change, a question, the answer worked out by hand and a way to measure the same
// thing in the simulation. tests/mechanics-sandbox.test.mjs plays all of them and compares.
//
//   sliders   { key: [name, unit, least, most, step, start] }
//   build(p, guess)    the world, as planarWorld takes it
//   answer(p)          the number that the question asks for
//   measure(p)         gives a function of the world, called after each step, that returns the number once it is known
//   tries     true where the guess itself is played: then measure(p) finds the number by itself, from plays that nobody sees
//   why(p)    lines of working; off is how far the simulation may be from the answer, and `gap` says why it isn't nothing
import { numericalPeriod } from '../../js/pendulum.js';
import { planarWorld } from '../../js/planar.js';

const { abs, acos, cos, hypot, max, PI, sin, sqrt, tan } = Math;
export const g = 9.81;
const deg = PI / 180;
export const show = (x, digits = 3) => Number(x.toPrecision(digits)).toLocaleString('en-GB', { maximumSignificantDigits: digits });

export const floor = (y = 0, more = {}) => ({ shape: { half: [0, 1] }, at: [0, y], fixed: true, ...more });
export const wall = (x, way, more = {}) => ({ shape: { half: [way, 0] }, at: [x, 0], fixed: true, ...more });
/** The time between two crossings of zero from below, which is one full swing. */
export const swing = get => {
  let before = null, then = 0, first = null;
  return world => {
    const now = get(world), t = world.time;
    let found;
    if (before !== null && before < 0 && now >= 0) {
      const at = then + (t - then) * before / (before - now);
      if (first !== null) found = at - first; else first = at;
    }
    before = now;
    then = t;
    return found;
  };
};
/** The time at which something reaches zero from above. */
export const arrival = get => {
  let before = null, then = 0;
  return world => {
    const now = get(world), t = world.time, found = before > 0 && now <= 0 ? then + (t - then) * before / (before - now) : undefined;
    before = now;
    then = t;
    return found;
  };
};
/** The guess at which a play begins to end the other way. */
export const threshold = (ends, low, high) => () => {
  const start = ends(low);
  for (let i = 0; i < 13; i++) { const middle = (low + high) / 2; if (ends(middle) === start) low = middle; else high = middle; }
  return (low + high) / 2;
};

export const practice = [
  {
    id: 'pendulum', name: 'Pendulum', group: 'Pendulums and springs',
    sliders: { length: ['Length', 'm', 0.3, 3, 0.1, 1], angle: ['Let go at', '°', 5, 170, 5, 60] },
    ask: 'How long does one full swing take, there and back?', unit: 's',
    build: p => ({ bodies: [{ shape: { disc: 0.1 * sqrt(p.length) }, at: [p.length * sin(p.angle * deg), -p.length * cos(p.angle * deg)], mass: 1, upright: true, face: 'cat', trail: true }], joints: [{ kind: 'rod', a: {}, b: { body: 0 } }] }),
    view: p => ({ x: [-1.5 * p.length, 1.5 * p.length], y: [-1.25 * p.length, (p.angle > 90 ? 1.15 : 0.35) * p.length] }),
    answer: p => numericalPeriod(p.angle * deg, p.length, g),
    measure: () => swing(w => -w.bodies[0].x),
    why: p => [`For a small swing θ″ = −(g/L) θ, so T₀ = 2π√(L/g) = ${show(2 * PI * sqrt(p.length / g))} s, whatever the mass.`,
      `A wide swing takes longer, because the pull back grows like sin θ and not like θ: T = T₀ / agm(1, cos(θ₀/2)) = ${show(numericalPeriod(p.angle * deg, p.length, g), 4)} s. The agm is the mean that Gauss found, half way between adding and multiplying.`],
    off: 1e-4,
  },
  {
    id: 'stick', name: 'Swinging stick', group: 'Pendulums and springs',
    sliders: { length: ['Length', 'm', 0.3, 3, 0.1, 1.2], angle: ['Let go at', '°', 5, 90, 5, 15] },
    ask: 'The stick hangs from its end. How long does one full swing take?', unit: 's',
    build: p => ({ bodies: [{ shape: { box: [0.08, p.length] }, at: [p.length / 2 * sin(p.angle * deg), -p.length / 2 * cos(p.angle * deg)], angle: p.angle * deg, mass: 1, colour: 1, inertia: p.length ** 2 / 12 }], joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }] }),
    view: p => ({ x: [-1.3 * p.length, 1.3 * p.length], y: [-1.2 * p.length, 0.3 * p.length] }),
    answer: p => numericalPeriod(p.angle * deg, 2 * p.length / 3, g),
    measure: () => swing(w => -w.bodies[0].x),
    why: p => ['Take the turning effect about the pivot: I θ″ = −m g (L/2) sin θ, with I = m L²/3 for a thin stick held at its end.',
      `So it swings like a bob on a string of length I / (m L/2) = 2L/3 = ${show(2 * p.length / 3)} m, and T ≈ 2π√(2L/3g) = ${show(2 * PI * sqrt(2 * p.length / 3 / g))} s, a little more for a wide swing.`],
    off: 1e-4,
  },
  {
    id: 'spring', name: 'Bouncing on a spring', group: 'Pendulums and springs',
    sliders: { mass: ['Mass', 'kg', 0.2, 5, 0.1, 1], k: ['Stiffness of the spring', 'N/m', 20, 200, 5, 50] },
    ask: 'How long does one bounce take, down and up again?', unit: 's',
    build: p => ({ bodies: [{ shape: { disc: 0.13 }, at: [0, -1], mass: p.mass, face: 'cat', upright: true }], springs: [{ a: {}, b: { body: 0 }, k: p.k, rest: 1 }] }),
    view: p => ({ x: [-1.6, 1.6], y: [-1.35 - 2 * p.mass * g / p.k, 0.25] }),
    answer: p => 2 * PI * sqrt(p.mass / p.k),
    measure: p => swing(w => w.bodies[0].y + 1 + p.mass * g / p.k),
    why: p => [`Gravity only moves the middle of the bounce down by m g/k = ${show(p.mass * g / p.k)} m. About that place m x″ = −k x.`, `So T = 2π√(m/k) = ${show(2 * PI * sqrt(p.mass / p.k))} s. There is no g in it: the bounce would take as long on the Moon.`],
    off: 1e-4,
  },
  {
    id: 'atwood', name: 'Two weights and a pulley', group: 'Pulleys and gears',
    sliders: { heavy: ['Heavy weight', 'kg', 2, 10, 0.5, 3], light: ['Light weight', 'kg', 0.5, 1.9, 0.1, 1.5], wheel: ['Mass of the wheel', 'kg', 0.1, 10, 0.1, 2] },
    ask: 'How long until the heavy weight has gone down 1.5 m?', unit: 's',
    build: p => {
      const big = 0.14 * sqrt(p.heavy), small = 0.14 * sqrt(p.light);
      return { bodies: [floor(-1), { shape: { disc: 0.35 }, at: [0, 2.6], mass: p.wheel, colour: 4 }, { shape: { box: [big, big] }, at: [-0.35, 0.7 + big / 2], mass: p.heavy, label: `${p.heavy}`, colour: 0, upright: true }, { shape: { box: [small, small] }, at: [0.35, -0.8 + small / 2], mass: p.light, label: `${p.light}`, colour: 1, upright: true }],
        joints: [{ kind: 'pin', a: {}, b: { body: 1 }, at: [0, 2.6] }, { kind: 'rope', through: [{ body: 2 }, { body: 1, r: 0.35, turn: -1, grip: true }, { body: 3 }] }] };
    },
    view: () => ({ x: [-2.6, 2.6], y: [-1.3, 3.1] }),
    answer: p => sqrt(3 * (p.heavy + p.light + p.wheel / 2) / (p.heavy - p.light) / g),
    measure: p => arrival(w => w.bodies[2].y - 0.7 - 0.07 * sqrt(p.heavy) + 1.5),
    why: p => [`The pull (M − m) g has to speed up both weights and the rim of the wheel, which counts as half its mass: a = (M − m) g / (M + m + W/2) = ${show((p.heavy - p.light) * g / (p.heavy + p.light + p.wheel / 2))} m/s².`,
      'From rest h = a t²/2, so t = √(2h/a). The rope pulls harder on the heavy side than on the light one: the difference turns the wheel.'],
    off: 1e-5,
  },
  {
    id: 'tackle', name: 'Lifting with a loose pulley', group: 'Pulleys and gears', tries: true,
    sliders: { load: ['Crate', 'kg', 4, 40, 1, 12], pulley: ['Loose pulley', 'kg', 0.1, 4, 0.1, 1] },
    ask: 'Which weight on the rope just holds the crate up?', unit: 'kg', most: 50, first: p => p.load,
    build: (p, guess) => {
      const s = 0.13 * sqrt(p.load) + 0.1, c = 0.1 + 0.12 * sqrt(max(0.05, guess));
      return { bodies: [floor(-1.2), { shape: { disc: 0.25 }, at: [0.25, 2.6], fixed: true, colour: 4 }, { shape: { disc: 0.25 }, at: [-0.25, 1], mass: p.pulley, colour: 4, upright: true, syrup: 0.3, layer: 'tackle' }, { shape: { box: [s, s] }, at: [-0.25, 0.55 - s / 2], mass: p.load, label: `${p.load}`, colour: 0, upright: true, layer: 'tackle' }, { shape: { box: [c, c] }, at: [0.5, 0.4], mass: max(0.05, guess), label: show(guess), colour: 1, upright: true, layer: 'tackle' },
        { shape: [{ box: [0.2, 0.06], at: [-0.13, 0] }, { box: [0.2, 0.06], at: [0.13, 0] }], at: [0.5, 2.15], fixed: true, bounce: 0, colour: 7 }], // the rope runs through here and the weight can't
        joints: [{ kind: 'rope', through: [{ at: [-0.5, 2.6] }, { body: 2, r: 0.25, turn: 1 }, { body: 1, r: 0.25, turn: -1 }, { body: 4 }] }, { kind: 'rod', a: { body: 2 }, b: { body: 3, at: [0, s / 2] } }] };
    },
    view: () => ({ x: [-2.8, 2.8], y: [-1.5, 3.1] }),
    answer: p => (p.load + p.pulley) / 2,
    measure: p => threshold(guess => planarWorld(practice.find(it => it.id === 'tackle').build(p, guess)).step(0.001).bodies[2].vy > 0, 0.05, 50),
    judge: (p, guess) => abs(guess / ((p.load + p.pulley) / 2) - 1) < 0.02 ? 'It hangs still.' : guess > (p.load + p.pulley) / 2 ? 'Too heavy: the crate goes up.' : 'Too light: the crate goes down.',
    why: p => ['The rope pulls the same all along, with T. Two strands hold the loose pulley, so 2T carries the crate and the pulley.', `The weight on the end pulls with T alone: m = (M + μ)/2 = ${show((p.load + p.pulley) / 2)} kg. You pay with distance: it goes down two metres for each metre that the crate goes up.`],
    off: 0.002, gap: 'The search for the weight stops within half a hundredth.',
  },
  {
    id: 'gears', name: 'A gearbox', group: 'Pulleys and gears',
    sliders: { first: ['Teeth of the first wheel', '', 8, 20, 1, 12], second: ['Teeth of the big second wheel', '', 24, 40, 1, 36], third: ['Teeth of the small second wheel', '', 8, 16, 1, 10], last: ['Teeth of the last wheel', '', 20, 40, 1, 30], speed: ['The motor turns at', 'rpm', 20, 120, 5, 60] },
    ask: 'How fast does the last wheel turn?', unit: 'rpm',
    build: p => {
      const m = 0.02, [a, b, c, d] = [p.first, p.second, p.third, p.last].map(z => z * m), x1 = a + b, x2 = x1 + (c + d) * cos(0.35), y2 = (c + d) * sin(0.35);
      const wheel = (r, x, y, teeth, colour, more) => ({ shape: { disc: r }, at: [x, y], teeth, colour, mass: 5 * r * r + 0.05, layer: 'gears', friction: 0, ...more });
      return { gravity: 0, bodies: [wheel(a, 0, 0, p.first, 0), wheel(b, x1, 0, p.second, 1, { mesh: PI + (p.second % 2 ? 0 : PI / p.second) }), wheel(c, x1, 0, p.third, 3, { depth: 2, mesh: 0.35 }), wheel(d, x2, y2, p.last, 2, { mesh: 0.35 + PI + PI / p.last })],
        joints: [{ kind: 'pin', a: {}, b: { body: 0 }, at: [0, 0] }, { kind: 'pin', a: {}, b: { body: 1 }, at: [x1, 0] }, { kind: 'weld', a: { body: 1 }, b: { body: 2 }, at: [x1, 0] }, { kind: 'pin', a: {}, b: { body: 3 }, at: [x2, y2] },
          { kind: 'gear', a: { body: 0 }, b: { body: 1 }, ra: a, rb: b }, { kind: 'gear', a: { body: 2 }, b: { body: 3 }, ra: c, rb: d }],
        motors: [{ body: 0, speed: -p.speed * PI / 30, torque: 40 }] };
    },
    view: p => ({ x: [-0.02 * p.first - 0.15, 0.02 * (p.first + p.second + p.third + 2 * p.last) + 0.15], y: [-0.02 * p.second - 0.15, 0.02 * p.last * 1.6 + 0.35] }),
    answer: p => p.speed * p.first / p.second * p.third / p.last,
    measure: () => { let was = 0; return w => { const now = abs(w.bodies[3].w), still = abs(now - was) < 3e-7 * now; was = now; return w.time > 3 && still || w.time > 12 ? now * 30 / PI : undefined; }; }, // once it no longer gets faster
    why: p => [`Where two wheels mesh their teeth pass at the same rate, so the speeds go like one over the teeth: the big second wheel turns at ${p.speed} × ${p.first}/${p.second} = ${show(p.speed * p.first / p.second)} rpm.`,
      `The small one sits on the same axle, so it turns as fast, and the last wheel at ${show(p.speed * p.first / p.second * p.third / p.last)} rpm. What the box loses in speed it gains in turning force.`],
    off: 1e-3, gap: 'The motor takes a moment to come up to its speed.',
  },
  {
    id: 'ramp', name: 'Block on a ramp', group: 'Friction and rolling',
    sliders: { angle: ['Slope', '°', 20, 60, 1, 30], friction: ['Friction', '', 0, 0.3, 0.01, 0.2], mass: ['Mass', 'kg', 1, 20, 1, 5] },
    ask: 'It slides 3 m from rest. How long does that take?', unit: 's',
    build: p => {
      const a = p.angle * deg, c = cos(a), s = sin(a), L = 3.7;
      return { bodies: [{ shape: { polygon: [[0, 0], [L * c, 0], [L * c, L * s]] }, fixed: true, friction: null }, floor(0), { shape: { box: [0.5, 0.36] }, at: [L * c - 0.35 * c - 0.18 * s, L * s - 0.35 * s + 0.18 * c], angle: a, mass: p.mass, friction: p.friction, label: `${p.mass}`, colour: 0 }, wall(-1, 1)] };
    },
    view: p => ({ x: [-1.2, 4.4], y: [-0.4, 3.9 * sin(p.angle * deg) + 0.6] }),
    answer: p => sqrt(6 / g / (sin(p.angle * deg) - p.friction * cos(p.angle * deg))),
    measure: p => { let from; const a = p.angle * deg; return arrival(w => { const b = w.bodies[2], s = b.x * cos(a) + b.y * sin(a); from ??= s; return 3 - (from - s); }); },
    why: p => { const a = p.angle * deg, acc = g * (sin(a) - p.friction * cos(a)); return [`Along the slope gravity pulls with m g sin α and friction holds with μ m g cos α, so a = g (sin α − μ cos α) = ${show(acc)} m/s². The mass drops out.`, `From rest d = a t²/2, so t = √(2d/a) = ${show(sqrt(6 / acc))} s.`]; },
    off: 1e-5,
  },
  {
    id: 'race', name: 'Hoop against ball', group: 'Friction and rolling',
    sliders: { angle: ['Slope', '°', 5, 40, 1, 15], length: ['Length of the slope', 'm', 2, 8, 0.5, 5] },
    ask: 'Both roll from rest. When the ball gets to the end, how far behind is the hoop?', unit: 'm',
    build: p => {
      const a = p.angle * deg, c = cos(a), s = sin(a), r = 0.2, L = p.length, x = L * c - r * s, y = L * s + r * c;
      const it = more => ({ shape: { disc: r }, at: [x, y], mass: 1, friction: 1, layer: 'racers', ...more });
      return { bodies: [{ shape: { polygon: [[-0.4 * c, -0.4 * s], [-0.4 * c, -0.7], [L * c + 0.5, -0.7], [L * c + 0.5, (L + 0.5 / c) * s]] }, fixed: true }, floor(-0.7), it({ inertia: r * r, look: 'ring', colour: 1 }), it({ inertia: 0.4 * r * r, colour: 0, face: 'cat' }), wall(-1.7, 1)] };
    },
    view: p => ({ x: [-1.9, p.length * cos(p.angle * deg) + 0.9], y: [-1, p.length * sin(p.angle * deg) + 0.9] }),
    answer: p => 0.3 * p.length,
    measure: p => { const a = p.angle * deg, along = b => b.x * cos(a) + b.y * sin(a); let last; return w => { const [,, hoop, ball] = w.bodies, now = [along(ball), along(hoop)]; let found; if (now[0] <= 0 && last) { const f = last[0] / (last[0] - now[0]); found = last[1] + f * (now[1] - last[1]); } last = now; return found; }; },
    why: p => ['Rolling shares the energy between moving and turning: m g h = m v² (1 + k)/2, with k = I/mr². A hoop has k = 1 and a solid ball k = 2/5, so a = g sin α/(1 + k), and neither mass nor size matters.', `In the time that the ball needs for L the hoop covers L × 1.4/2 = 0.7 L. It is 0.3 L = ${show(0.3 * p.length)} m behind, however steep the slope is.`],
    off: 1e-3,
  },
  {
    id: 'cradle', name: 'Newton’s cradle', group: 'Collisions',
    sliders: { lift: ['Balls lifted', '', 1, 4, 1, 2] },
    ask: 'How many balls swing out on the other side?', unit: 'balls', whole: true,
    build: p => { const r = 0.15, L = 1.4, a = 0.7, bodies = [], joints = []; for (let i = 0; i < 5; i++) { const t = i < p.lift ? -a : 0; bodies.push({ shape: { disc: r }, at: [2 * r * (i - 2) + L * sin(t), -L * cos(t)], mass: 1, bounce: 1, upright: true, colour: i < p.lift ? 0 : 7, face: 'cat' }); joints.push({ kind: 'rod', a: { at: [2 * r * (i - 2), 0] }, b: { body: i } }); } return { bodies, joints }; },
    view: () => ({ x: [-1.9, 1.9], y: [-1.75, 0.25] }),
    answer: p => p.lift,
    measure: () => { let top = 0; return w => { const out = w.bodies.map((b, i) => b.x - 0.3 * (i - 2)); top = max(top, out[4]); return top > 0.3 && out[4] < 0.98 * top ? out.filter(x => x > 0.3).length : undefined; }; },
    why: p => ['Momentum alone would allow many ways out: one ball at double speed, say. But the balls also have to keep the energy.', `With n balls in at speed v, n v = Σu and n v² = Σu² hold together only if n balls leave with v. So ${p.lift} in, ${p.lift} out.`, 'Behind it is a chain of blows. Two equal balls swap their speeds, and each blow is handed on from ball to ball.'],
    off: 0,
  },
  {
    id: 'superball', name: 'Small ball on a big one', group: 'Collisions',
    sliders: { height: ['Dropped from', 'm', 0.3, 1.5, 0.1, 0.8], ratio: ['The big ball is heavier by', '×', 1, 30, 1, 10] },
    ask: 'Both are perfectly bouncy. How far does the small ball rise above the place where they hit?', unit: 'm',
    build: p => ({ bodies: [floor(), { shape: { disc: 0.3 }, at: [0, p.height + 0.3], mass: p.ratio, bounce: 1, friction: 0, colour: 1 }, { shape: { disc: 0.11 }, at: [0, p.height + 0.7101], mass: 1, bounce: 1, friction: 0, face: 'cat' }] }),
    view: p => { const top = practice.find(it => it.id === 'superball').answer(p); return { x: [-1.5, 1.5], y: [-0.2, max(p.height + 1, top + 1.1)] }; },
    answer: p => p.height * ((3 * p.ratio - 1) / (p.ratio + 1)) ** 2,
    measure: p => { let top = 0, hit = false; return w => { const b = w.bodies[2]; hit ||= b.vy > 0; if (!hit) return undefined; top = max(top, b.y - 0.71); return b.vy < 0 ? top : undefined; }; },
    why: p => ['The big ball reaches the floor first and comes back up with v = √(2gh). It meets the small one, which still falls with v.', `Go along with their centre of mass, turn both speeds round and go back: the small one leaves with v (3M − m)/(M + m) = ${show((3 * p.ratio - 1) / (p.ratio + 1))} v.`, `Height goes like speed squared, so it rises ${show(((3 * p.ratio - 1) / (p.ratio + 1)) ** 2)} times as far as it fell. A very heavy big ball gives 9 times.`],
    off: 0.001, gap: 'The two balls start a tenth of a millimetre apart, so that they hit one after the other.',
  },
  {
    id: 'loop', name: 'Loop the loop', group: 'Energy and circles', tries: true,
    sliders: { radius: ['Radius of the loop', 'm', 0.6, 1.6, 0.1, 1] },
    ask: 'The puck slides without friction. From how high must it start to stay on the track all the way round?', unit: 'm', most: 6, first: p => 2 * p.radius,
    build: (p, guess) => {
      const R = p.radius, r = 0.09, h = max(0.3, guess), top = max(h, 3.2 * R) + 0.4, bend = 0.8, a = 55 * deg, x0 = -1.7 * R - 0.6;
      // A flat piece, a bend with radius `bend`, and a straight slope that leaves it smoothly.
      const bx = x0 - bend * sin(a), by = bend * (1 - cos(a)), sx = bx - (top - by) / tan(a);
      const low = r + (bend - r) * (1 - cos(a)), slope = h + r - low, y = h + r; // the height of the middle of the puck
      const at = slope >= 0 ? [bx + r * sin(a) - (h + r - by - r * cos(a)) / tan(a), y] : (() => { const t = acos(1 - h / (bend - r)); return [x0 - (bend - r) * sin(t), y]; })();
      return { bodies: [{ shape: [{ line: [[bx, by], [sx, top]], ends: [false, true] }, { arc: { at: [x0, bend], r: bend, from: -PI / 2, sweep: -a } }, { line: [[4 * R, 0], [x0, 0]], ends: [true, false] }], fixed: true, colour: 7 },
        { shape: { arc: { at: [0, R], r: R, from: -PI / 2, sweep: 2 * PI - 0.75 } }, fixed: true, colour: 7 }, { shape: { disc: r }, at, mass: 1, friction: 0, face: 'cat', trail: true }] };
    },
    view: (p, guess = 0) => { const high = max(3.2 * p.radius, guess) + 0.5; return { x: [-1.7 * p.radius - 1 - high / tan(55 * deg), 2 * p.radius], y: [-0.4, high + 0.1] }; },
    answer: p => 2.5 * (p.radius - 0.09),
    measure: p => threshold(guess => stays(p, guess), 1.8 * p.radius, 3.4 * p.radius),
    judge: (p, guess) => stays(p, guess) ? guess < 2.6 * p.radius ? 'It just makes it.' : 'It makes it, with height to spare.' : 'It falls off the track.',
    why: p => ['At the top gravity alone must bend the path at least: m v²/R = m g, so v² = g R there.', `From the start down to the top of the loop it falls by h − 2R, so g R = 2 g (h − 2R) and h = 2.5 R. R here is the circle of the middle of the puck, ${show(p.radius - 0.09)} m.`, 'A rolling ball needs 2.7 R, because part of the energy goes into its turning.'],
    off: 0.002,
  },
  {
    id: 'cannon', name: 'Cannon', group: 'Energy and circles',
    sliders: { speed: ['Speed', 'm/s', 5, 20, 0.5, 12], angle: ['Angle', '°', 10, 80, 1, 40], height: ['Height of the wall', 'm', 0, 10, 0.5, 3] },
    ask: 'How far from the foot of the wall does the cat land?', unit: 'm',
    build: p => ({ bodies: [floor(0, { friction: 3 }), { shape: { box: [2, p.height + 0.001] }, at: [-1, p.height / 2], fixed: true, friction: 1 }, { shape: { box: [0.9, 0.42] }, at: [-0.1, p.height + 0.24], angle: p.angle * deg, fixed: true, ghost: true, colour: 7 }, { shape: { disc: 0.2 }, at: [0, p.height + 0.2], v: [p.speed * cos(p.angle * deg), p.speed * sin(p.angle * deg)], mass: 1, face: 'cat', trail: true, trailLength: 900, bounce: 0, friction: 3, upright: true }] }), // it lands in sand, which stops it
    view: p => { const far = practice.find(it => it.id === 'cannon').answer(p), top = p.height + (p.speed * sin(p.angle * deg)) ** 2 / 2 / g; return { x: [-2.4, far + 2.5], y: [-0.6, top + 1] }; },
    flag: (p, guess) => ({ kind: 'flag', x: guess, y: 0, words: 'Your guess' }),
    answer: p => { const v = p.speed * sin(p.angle * deg); return p.speed * cos(p.angle * deg) * (v + sqrt(v * v + 2 * g * p.height)) / g; },
    measure: () => { let last; return w => { const b = w.bodies[3], now = [b.x, b.y]; let found; if (last && now[1] <= 0.2 + 1e-4 && b.x > 0.3) found = b.x; last = now; return found; }; },
    why: p => { const v = p.speed * sin(p.angle * deg), t = (v + sqrt(v * v + 2 * g * p.height)) / g; return [`Up and down it is a fall that starts with v sin α = ${show(v)} m/s: 0 = h + v sin α t − g t²/2, so it is in the air for t = ${show(t)} s.`, `Sideways nothing pushes, so x = v cos α t = ${show(p.speed * cos(p.angle * deg) * t)} m. Off a wall the best angle is below 45°.`]; },
    off: 1e-3,
  },
  {
    id: 'raft', name: 'Floating block', group: 'Water and pressure',
    sliders: { density: ['Density of the block', 'kg/m³', 100, 950, 10, 600], width: ['Width', 'm', 0.8, 2, 0.1, 1.4] },
    ask: 'How much of the block is under water, once it is at rest?', unit: '%',
    build: p => ({ bodies: [floor(-1.6), wall(-2.6, 1), wall(2.6, -1), { shape: { box: [p.width, 0.6] }, at: [0, 0.9], density: p.density, colour: p.density > 890 && p.density < 940 ? '#cfeaf5' : 0 }], pools: [{ x: [-2.6, 2.6], bottom: -1.6, level: 0 }] }),
    view: () => ({ x: [-2.9, 2.9], y: [-1.9, 1.6] }),
    answer: p => p.density / 10,
    measure: () => { let still = 0; return w => { const b = w.bodies[3]; still = hypot(b.vx, b.vy) + abs(b.w) < 2e-3 && w.pools[0].inside.length ? still + 1 : 0; return still > 400 ? 100 * w.pools[0].inside[0].under.area / b.area : undefined; }; },
    why: p => ['The water carries the block with the weight of the water that it pushes aside: ρ_water g V_under = ρ g V.', `So the part under water is ρ/ρ_water = ${show(p.density / 1000)}. Neither the shape nor g matters. For ice, with 917 kg/m³, only 8 % sticks out.`],
    off: 0.003,
  },
];
function stays(p, guess) {
  const world = planarWorld(practice.find(it => it.id === 'loop').build(p, guess)), R = p.radius, reach = R - 0.09, ball = world.bodies[2];
  let over = false;
  for (let i = 0; i < 6000; i++) {
    world.step(0.001);
    const x = ball.x, y = ball.y - R;
    if (x > 0 && y > 0) over = true;
    if (y > 0 && x > -R && hypot(x, y) < reach - 2e-4 && x < R) return false;
    if (over && x < 0 && y < 0.5 * R) return true;
    if (over && y < -0.3 * R) return false;
  }
  return false;
}
