// A flat world of solid bodies, joints, springs, ropes, water and gas. SI units, y upwards, one metre deep.
// See docs/planar.md for the equations, the order of a step and its limits.
//
//   const world = planarWorld({ bodies: [{ shape: { disc: 0.1 }, at: [0, 1], mass: 1 }] });
//   world.step(0.001);
//   world.bodies[0].y
import { finite, holds, place, positive, shapeParts, shiftPart, submergedPart, touch } from './planar-shapes.js';
import { belt, gear, localPoint, pin, pointOf, press, rod, rope, slide, weld } from './planar-joints.js';
import { jointSystem, prepareRow, rate, shareOut, strike } from './planar-solver.js';

const { abs, hypot, log, max, min, sqrt } = Math;
const SKIN = 1e-5; // metres. Closer than this counts as touching.
const SLOW = 0.02; // m/s. A gentler touch than this doesn't bounce.

function makeBody(given, id) {
  const { shape, at = [0, 0], angle = 0, v = [0, 0], spin = 0, fixed = false, moves = null } = given;
  const { parts, solid, area, x, y, second } = shapeParts(shape), still = fixed || Boolean(moves) || !solid;
  if (!still && !solid) throw new RangeError('Only discs and polygons can move');
  const body = {
    id, given, parts, x: 0, y: 0, a: finite(angle), vx: finite(v[0]), vy: finite(v[1]), w: finite(spin), area,
    im: 0, ii: 0, m: 0, inertia: 0, fx: 0, fy: 0, ft: 0, group: null, still, moves, centre: [x, y],
    // How it touches others. Scenery without numbers of its own takes the other's.
    friction: given.friction ?? null, bounce: given.bounce ?? null, drag: given.drag ?? 0, syrup: given.syrup ?? 0, sticky: Boolean(given.sticky), weightless: Boolean(given.weightless), layer: given.layer ?? null, ghost: given.ghost ?? false,
  };
  for (const part of parts) shiftPart(part, -x, -y);
  const c = Math.cos(angle), s = Math.sin(angle);
  body.x = finite(at[0]) + c * x - s * y;
  body.y = finite(at[1]) + s * x + c * y;
  if (!still) {
    body.m = given.mass !== undefined ? positive(given.mass, 'a positive mass') : positive(given.density ?? 1000, 'a positive density') * area;
    body.inertia = given.inertia !== undefined ? positive(given.inertia, 'a positive moment of inertia') : body.m * second / area;
    body.im = 1 / body.m;
    body.ii = given.upright ? 0 : 1 / body.inertia;
  }
  // What it pulls others with, where bodies attract each other. Something fixed can be heavy too.
  body.source = body.m || (given.mass ?? 0);
  if (given.burns) body.burns = { rate: positive(given.burns.rate), speed: positive(given.burns.speed), fuel: given.burns.fuel === 0 ? 0 : positive(given.burns.fuel), way: given.burns.way ?? [0, 1] };
  if (given.sweeps) body.sweeps = positive(given.sweeps);
  body.home = [body.x, body.y, body.a];
  if (moves) follow(body, given.since ?? 0);
  place(body);
  return body;
}
function setMass(body, m) {
  body.inertia *= m / body.m;
  body.source = body.m = m;
  body.im = 1 / m;
  if (body.ii) body.ii = 1 / body.inertia;
}
// A body with `moves` = { x: [size, rate, phase], y: …, spin } shakes about its place as size · sin(rate · t + phase), drifts
// with the velocity `v` and turns with the given spin, whatever pushes it.
function wayOf(body, t) {
  const { home, moves } = body, shake = ([size, rate, phase = 0] = [0, 0]) => [size * Math.sin(rate * t + phase), size * rate * Math.cos(rate * t + phase)];
  const [x, vx] = shake(moves.x), [y, vy] = shake(moves.y), w = moves.spin ?? 0, [u, v] = moves.v ?? [0, 0];
  return { x: home[0] + x + u * t, y: home[1] + y + v * t, a: home[2] + w * t, vx: vx + u, vy: vy + v, w };
}
const follow = (body, t) => Object.assign(body, wayOf(body, t));

const both = (a, b) => a === null ? b ?? 0 : b === null ? a : sqrt(a * b);

/** Builds a world from a plain description. The description isn't changed, so it can be used again. */
export function planarWorld(description = {}) {
  const world = {
    time: 0, bodies: [], joints: [], springs: [], pools: [], gases: [], motors: [], hands: [], contacts: [], impacts: 0, lost: 0,
    gravity: description.gravity ?? 9.81, // downwards
    air: description.air ?? 0, // drag for each metre of width: force = air · width · speed²
    turning: description.turning ?? 0, // rad/s. The view turns with this rate, seen from above.
    attraction: description.attraction ?? null, // { G, power, core }: any two bodies attract with G m₁ m₂ / distance^power, which falls evenly to nothing within `core`
    lamps: (description.lamps ?? []).map(it => ({ ...it })), // not part of the motion: js/light-rays.js follows their light
    whirl: description.whirl ?? 0, // rad/s. The view turns with this rate about the upright line x = 0.
  };
  const ground = world.ground = makeBody({ shape: { arc: { at: [0, 0], r: 1, from: 0, sweep: 0 } }, fixed: true, ghost: true }, -1);
  const clock = b => world.time + (b.given.since ?? 0) - (b.born ?? 0);
  let system = null, count = 0, ready = false, kept = new Map(), broad = [];

  const find = it => {
    if (it === null || it === undefined || it === ground) return ground;
    if (typeof it === 'object') return it;
    const body = world.bodies.find(b => b.id === it || b.given.name === it);
    if (!body) throw new RangeError(`There is no body ${it}`);
    return body;
  };
  // Joints and springs name a point in the axes of the shape as it was described, or on the ground.
  const own = (body, point) => body === ground ? [...(point ?? [0, 0])] : [(point?.[0] ?? body.centre[0]) - body.centre[0], (point?.[1] ?? body.centre[1]) - body.centre[1]];
  const spot = end => { const body = find(end?.body); return { body, at: own(body, end?.at), ...(end?.r ? { r: positive(end.r), turn: end.turn ?? 1, grip: Boolean(end.grip) } : {}) }; };

  world.addBody = given => {
    const body = makeBody(given, count++);
    body.born = world.time;
    world.bodies.push(body);
    ready = false;
    return body;
  };
  world.addJoint = given => {
    const { kind } = given;
    let made;
    if (kind === 'rope') made = rope(given.through.map(spot), given.slack ?? 0);
    else {
      const a = spot(given.a), b = spot(given.b);
      if (kind === 'pin' || kind === 'weld') {
        // One point in the world, or a point on each.
        if (given.at) { a.at = localPoint(a.body, ...given.at); b.at = localPoint(b.body, ...given.at); }
        made = [kind === 'pin' ? pin(a.body, a.at, b.body, b.at) : weld(a.body, a.at, b.body, b.at)];
      } else if (kind === 'rod') {
        const [ax, ay] = pointOf(a.body, a.at), [bx, by] = pointOf(b.body, b.at);
        made = [rod(a.body, a.at, b.body, b.at, positive(given.length ?? hypot(ax - bx, ay - by)))];
      } else if (kind === 'slide') made = [slide(a.body, a.at, b.body, b.at, given.axis, given.turns, given.least, given.most)];
      else if (kind === 'gear') made = [gear(a.body, positive(given.ra), b.body, positive(given.rb), given.inside)];
      else if (kind === 'belt') made = [belt(a.body, positive(given.ra), b.body, positive(given.rb), given.crossed)];
      else if (kind === 'press') made = [press(a.body, given.axisA, positive(given.areaA), b.body, given.axisB, positive(given.areaB))];
      else throw new RangeError(`Unknown joint ${kind}`);
    }
    for (const joint of made) Object.assign(joint, { given, force: 0 });
    // Bodies on one pin don't bump into each other, nor do wheels that mesh.
    if (['pin', 'weld', 'gear', 'slide'].includes(kind) && !given.bump) for (const j of made) j.apart = true;
    world.joints.push(...made);
    ready = false;
    return made;
  };
  world.addSpring = given => {
    const a = spot(given.a), b = spot(given.b), [ax, ay] = pointOf(a.body, a.at), [bx, by] = pointOf(b.body, b.at);
    const spring = { given, a: a.body, la: a.at, b: b.body, lb: b.at, k: finite(given.k), damping: given.damping ?? 0, rest: given.rest ?? hypot(ax - bx, ay - by), pullsOnly: Boolean(given.pullsOnly), force: 0 };
    world.springs.push(spring);
    ready = false;
    return spring;
  };
  world.addMotor = given => {
    const motor = { given, body: find(given.body), on: find(given.on), speed: finite(given.speed), torque: positive(given.torque) };
    world.motors.push(motor);
    return motor;
  };
  // Water in a tank from x[0] to x[1]. The level follows from the volume, so it rises when something goes in.
  world.addPool = given => {
    const [x0, x1] = given.x, pool = { given, x0, x1, bottom: given.bottom, density: given.density ?? 1000, drag: given.drag ?? 1, level: given.level, volume: 0, inside: [] };
    if (!(x1 > x0) || !(pool.level > pool.bottom)) throw new RangeError('Expected a tank with water in it');
    pool.volume = given.volume ?? (x1 - x0) * (pool.level - pool.bottom) - wet(pool, pool.level).area;
    world.pools.push(pool);
    return pool;
  };
  // A gas behind a piston: pressure p0 at its first length, then p V^gamma stays the same.
  world.addGas = given => {
    const a = spot(given.a), b = spot(given.b), size = hypot(...given.axis), axis = given.axis.map(x => x / size);
    const gas = { given, a: a.body, la: a.at, b: b.body, lb: b.at, axis, area: positive(given.area), p0: positive(given.pressure ?? 101325), outside: given.outside ?? 101325, gamma: positive(given.gamma ?? 1.4) };
    gas.length = gas.start = positive(reach(gas));
    gas.pressure = gas.p0;
    world.gases.push(gas);
    return gas;
  };
  const reach = gas => { const [ax, ay] = pointOf(gas.a, gas.la), [bx, by] = pointOf(gas.b, gas.lb); return (bx - ax) * gas.axis[0] + (by - ay) * gas.axis[1]; };

  world.remove = thing => {
    const uses = (it, body) => it.a === body || it.b === body || it.body === body || it.on === body || it.places?.some(p => p.body === body);
    const whole = world.bodies.includes(thing); // a body takes everything along that is fixed to it
    if (whole) world.lamps = world.lamps.filter(it => it.body === undefined || it.body === null || find(it.body) !== thing);
    for (const list of ['bodies', 'joints', 'springs', 'pools', 'gases', 'motors', 'hands']) {
      world[list] = world[list].filter(it => it !== thing && !(whole && list !== 'bodies' && uses(it, thing)) && !(it.whole && it.whole === thing.whole));
    }
    // A rope is one thing, though its parts are joints of their own.
    world.joints = world.joints.filter(j => !j.whole || world.joints.filter(k => k.whole === j.whole).every(k => k.places.every(p => p.body === ground || world.bodies.includes(p.body))));
    ready = false;
  };

  // --- forces ---------------------------------------------------------------------------------------------------------
  function push(body, x, y, fx, fy) {
    body.fx += fx;
    body.fy += fy;
    body.ft += (x - body.x) * fy - (y - body.y) * fx;
  }
  /** A push that depends on the moment, and that `forcesOn` can tell of afterwards. */
  function told(body, kind, x, y, fx, fy) {
    push(body, x, y, fx, fy);
    body.others.push({ kind, x, y, fx, fy });
  }
  const speedAt = (body, x, y) => [body.vx - body.w * (y - body.y), body.vy + body.w * (x - body.x)];

  function wet(pool, level) {
    let area = 0, width = 0;
    const inside = [];
    for (const body of world.bodies) {
      if (body.x < pool.x0 || body.x > pool.x1 || body.y0 >= level || body.given.dry) continue;
      if (body.still && (body.x0 < pool.x0 - 1e-9 || body.x1 > pool.x1 + 1e-9 || body.y0 < pool.bottom - 1e-9)) continue; // this is the tank
      const under = submergedPart(body, level);
      if (!under.area) continue;
      area += under.area;
      width += under.width;
      inside.push({ body, under });
    }
    return { area, width, inside };
  }
  function findLevel(pool) {
    // The room below the level, less what is in it, holds the water. It grows with the level, so Newton with a bracket finds it.
    const across = pool.x1 - pool.x0;
    let lo = pool.bottom, hi = pool.bottom + (pool.volume + world.bodies.reduce((sum, b) => sum + (b.still ? 0 : b.area), 0)) / across + 1, y = min(hi, max(lo, pool.level));
    for (let i = 0; i < 40; i++) {
      const { area, width } = wet(pool, y), over = across * (y - pool.bottom) - area - pool.volume;
      if (abs(over) < 1e-13 * pool.volume) break;
      if (over > 0) hi = y; else lo = y;
      const next = y - over / max(across - width, 1e-3 * across);
      y = next > lo && next < hi ? next : (lo + hi) / 2;
      if (hi - lo < 1e-15 * across) break;
    }
    pool.level = y;
    pool.inside = wet(pool, y).inside;
  }

  let stride = 0.001; // the step that is asked for
  function forces() {
    const { gravity, turning, whirl, air } = world;
    for (const b of world.bodies) {
      b.fx = 0;
      b.fy = b.weightless ? 0 : -b.m * gravity;
      b.ft = 0;
      if (!b.others || b.others.length) b.others = [];
      if (b.still) continue;
      if (turning) { // centrifugal and Coriolis forces in a view that turns anticlockwise
        b.fx += b.m * (turning * turning * b.x + 2 * turning * b.vy);
        b.fy += b.m * (turning * turning * b.y - 2 * turning * b.vx);
      }
      if (whirl) b.fx += b.m * whirl * whirl * b.x;
      const speed = hypot(b.vx, b.vy), hold = air * hypot(b.x1 - b.x0, b.y1 - b.y0) / Math.SQRT2 + b.drag;
      if (hold || b.syrup) { const all = min(hold * speed + b.syrup, b.m / 2 / stride); told(b, 'drag', b.x, b.y, -all * b.vx, -all * b.vy); }
    }
    if (world.attraction) attract();
    for (const b of world.bodies) {
      if (b.burns?.fuel > 0) { // the gas leaves against `way`, a direction fixed in the body
        const push = b.burns.rate * b.burns.speed, [x, y] = b.burns.way;
        told(b, 'thrust', b.x, b.y, push * (b.cos * x - b.sin * y), push * (b.sin * x + b.cos * y));
      }
      if (b.sweeps) { // mist at rest that the drop picks up has to be brought to its speed
        const rate = gain(b);
        told(b, 'mist', b.x, b.y, -rate * b.vx, -rate * b.vy);
      }
    }
    for (const s of world.springs) {
      const [ax, ay] = pointOf(s.a, s.la), [bx, by] = pointOf(s.b, s.lb), dx = bx - ax, dy = by - ay, d = hypot(dx, dy);
      s.length = d;
      if (!d) { s.force = 0; continue; }
      const ux = dx / d, uy = dy / d;
      let pull = s.k * (d - s.rest);
      if (s.damping) {
        const [vax, vay] = speedAt(s.a, ax, ay), [vbx, vby] = speedAt(s.b, bx, by);
        pull += s.damping * ((vbx - vax) * ux + (vby - vay) * uy);
      }
      if (s.pullsOnly && (d <= s.rest || pull < 0)) pull = 0;
      s.force = pull;
      push(s.a, ax, ay, pull * ux, pull * uy);
      push(s.b, bx, by, -pull * ux, -pull * uy);
    }
    for (const pool of world.pools) {
      findLevel(pool);
      for (const { body, under } of pool.inside) {
        if (body.still) continue;
        push(body, under.x, under.y, 0, pool.density * gravity * under.area);
        if (pool.drag) {
          // A rough estimate, for the look of it: form drag on a width of the root of the wet area, and a little that is linear.
          const [vx, vy] = speedAt(body, under.x, under.y), wide = sqrt(under.area), speed = hypot(vx, vy);
          // Drag may slow a body and never turn it round within a step, which it would do to something light and fast.
          const arm = hypot(under.x - body.x, under.y - body.y), most = 0.5 / stride;
          const hold = min(pool.drag * pool.density * wide * (0.5 * speed + 0.6), most / (body.im + arm * arm * body.ii));
          told(body, 'drag', under.x, under.y, -hold * vx, -hold * vy);
          body.ft -= min(pool.drag * pool.density * under.area * wide * wide * (0.5 * abs(body.w) + 0.6), most * body.inertia) * body.w;
        }
      }
    }
    for (const gas of world.gases) {
      gas.length = max(reach(gas), 1e-3 * gas.start);
      gas.pressure = gas.p0 * (gas.start / gas.length) ** gas.gamma;
      const f = (gas.pressure - gas.outside) * gas.area, [ax, ay] = pointOf(gas.a, gas.la), [bx, by] = pointOf(gas.b, gas.lb);
      push(gas.b, bx, by, f * gas.axis[0], f * gas.axis[1]);
      push(gas.a, ax, ay, -f * gas.axis[0], -f * gas.axis[1]);
    }
    for (const motor of world.motors) {
      const { body, on } = motor, share = 1 / (body.ii + on.ii || 1);
      const wish = (motor.speed - (body.w - on.w)) * share / 0.02, torque = max(-motor.torque, min(motor.torque, wish));
      motor.now = torque;
      body.ft += torque;
      on.ft -= torque;
    }
    for (const hand of world.hands) {
      // A soft spring with critical damping, so a grip neither rings nor tears. `m` is the mass that it is made for, more than the body's own
      // where much is joined to it.
      const { body, m = body.m } = hand, [x, y] = pointOf(body, hand.at), [vx, vy] = speedAt(body, x, y), k = m * hand.stiff ** 2, c = 2 * m * hand.stiff;
      let fx = k * (hand.x - x) - c * vx, fy = k * (hand.y - y) - c * vy;
      const most = hand.most ?? 60 * m * max(9.81, gravity), size = hypot(fx, fy);
      if (size > most) { fx *= most / size; fy *= most / size; }
      hand.force = [fx, fy];
      push(body, x, y, fx, fy);
      body.ft -= 0.2 * hand.stiff * body.inertia * body.w;
    }
  }
  function attract() {
    const { G, power = 2, core = 0 } = world.attraction, list = world.bodies.filter(b => b.source);
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const a = list[i], b = list[j];
      if (a.still && b.still) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = hypot(dx, dy) || 1e-9, f = G * a.source * b.source / max(d, core) ** (power + 1);
      a.fx += f * dx; a.fy += f * dy;
      b.fx -= f * dx; b.fy -= f * dy;
    }
  }
  // A drop of radius r and density ρ falls through mist: dm/dt = mist · πr² · speed, as for a ball.
  const gain = b => b.sweeps * Math.PI * b.parts[0].r ** 2 * hypot(b.vx, b.vy);
  function change(h) {
    let changed = false;
    for (const b of world.bodies) {
      if (b.burns?.fuel > 0) {
        const gone = min(b.burns.fuel, b.burns.rate * h);
        b.burns.fuel = b.burns.fuel - gone < 1e-9 * gone ? 0 : b.burns.fuel - gone;
        setMass(b, b.m - gone);
        if (!b.burns.fuel && b.im) { // the first half of this step had full thrust and the second has none, so what the gas gives, u ln(m/m′), is made up here
          const push = b.burns.speed * (Math.log((b.m + gone) / b.m) - b.burns.rate * h / 2 / (b.m + gone)), [x, y] = b.burns.way;
          b.vx += push * (b.cos * x - b.sin * y);
          b.vy += push * (b.sin * x + b.cos * y);
        }
        changed = true;
      }
      if (b.sweeps) {
        const more = b.m + h * gain(b);
        const wider = Math.cbrt(more / b.m);
        b.parts[0].r *= wider;
        b.inertia *= wider ** 2;
        setMass(b, more);
        changed = true;
      }
    }
    return changed;
  }
  function kick(h) {
    for (const b of world.bodies) {
      if (b.still) continue;
      b.vx += h * b.fx * b.im;
      b.vy += h * b.fy * b.im;
      b.w += h * b.ft * b.ii;
    }
  }
  const draggy = () => world.air || world.turning || world.motors.length || world.hands.length || world.pools.length || world.springs.some(s => s.damping) || world.bodies.some(b => b.drag || b.syrup || b.sweeps);

  // --- joints ---------------------------------------------------------------------------------------------------------
  const holding = joint => !joint.pulls || joint.taut;
  function build() {
    for (const b of world.bodies) b.group = null;
    const list = world.joints.filter(j => holding(j) && j.rows.some(r => r.bodies.some(b => b.im || b.ii)));
    system = jointSystem(list);
    system.factorise();
    const apart = new Set(world.joints.filter(j => j.apart).flatMap(j => [`${j.a.id},${j.b.id}`, `${j.b.id},${j.a.id}`]));
    broad = (a, b) => (a.still && b.still) || a.ghost || b.ghost || (a.layer !== null && a.layer === b.layer) || apart.has(`${a.id},${b.id}`);
  }
  const measure = () => { for (const joint of world.joints) { joint.measure(); joint.rows.forEach(r => { r.C -= r.start ?? 0; }); } };

  // --- contacts -------------------------------------------------------------------------------------------------------
  function detect(h) {
    const list = [], sorted = world.bodies.filter(b => !b.ghost).sort((a, b) => a.x0 - b.x0);
    const quick = b => hypot(b.vx, b.vy) + (b.w ? abs(b.w) * (b.x1 - b.x0 + b.y1 - b.y0) : 0);
    const fastest = SKIN + 1.5 * h * sorted.reduce((most, b) => max(most, quick(b)), 0);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i], reachA = SKIN + 1.5 * h * quick(a);
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const far = SKIN + reachA + 1.5 * h * quick(b);
        if (b.x0 > a.x1 + reachA + fastest) break;
        if (b.x0 > a.x1 + far || a.y0 > b.y1 + far || b.y0 > a.y1 + far || broad(a, b)) continue;
        const mu = both(a.friction, b.friction), bounce = min(1, both(a.bounce, b.bounce)), name = (a.id < b.id ? a.id * 4096 + b.id : b.id * 4096 + a.id) * 67108864;
        touch(a, b, far, (x, y, nx, ny, gap, feature, round) => {
          const ax = x - a.x, ay = y - a.y, bx = x - b.x, by = y - b.y, bodies = [a, b], old = kept.get(name + feature);
          list.push({
            a, b, x, y, nx, ny, gap, mu, bounce, round, name, key: name + feature, p: old?.p ?? 0, t: old?.t ?? 0,
            normal: { bodies, J: [nx, ny, ax * ny - ay * nx, -nx, -ny, by * nx - bx * ny] },
            slip: mu ? { bodies, J: [-ny, nx, ax * nx + ay * ny, ny, -nx, -bx * nx - by * ny] } : null,
          });
        });
      }
    }
    // A slack rope is a contact too: its length must not pass its limit.
    for (const joint of world.joints) {
      if (!joint.pulls || joint.taut) continue;
      const [r] = joint.rows;
      list.push({ joint, gap: -r.C, mu: 0, bounce: 0, key: null, p: 0, t: 0, normal: { bodies: r.bodies, J: Array.from(r.J, x => -x) }, slip: null });
    }
    // The ends of a slide.
    world.joints.forEach((joint, i) => {
      for (const way of [1, -1]) {
        const end = way > 0 ? joint.least : joint.most;
        if (!Number.isFinite(end)) continue;
        const { C, J, bodies } = joint.along, gap = way * (C - end), old = kept.get(`${i},${way}`);
        list.push({ joint, end: true, gap, mu: 0, bounce: 0, key: `${i},${way}`, p: old?.p ?? 0, t: 0, normal: { bodies, J: Array.from(J, x => way * x) }, slip: null });
      }
    });
    return list;
  }
  const gapOf = c => {
    let now;
    touch(c.a, c.b, 0.02, (_x, _y, _nx, _ny, gap, feature) => { if (c.name + feature === c.key) now = gap; });
    return now;
  };
  const prepare = c => {
    if (c.normal.mass !== undefined) return;
    prepareRow(c.normal, system);
    if (c.slip) prepareRow(c.slip, system);
  };
  // Sweeps over the contacts, each pushed until it no longer closes, and rubbed no harder than its push allows.
  function sweep(contacts, wish, begin = true) {
    if (begin) for (const c of contacts) {
      prepare(c);
      if (c.p) strike(c.normal, c.p);
      if (c.t) strike(c.slip, c.t);
    }
    const crowd = contacts.length > 60, sweeps = crowd ? 16 : 40, enough = crowd ? 1e-6 : 1e-9;
    for (let i = 0; i < sweeps; i++) {
      let change = 0;
      for (const c of contacts) {
        const before = c.p;
        c.p = max(0, before - c.normal.mass * (rate(c.normal) - wish(c)));
        if (c.p !== before) { strike(c.normal, c.p - before); change = max(change, abs(c.p - before) / (c.normal.mass || 1)); }
        if (!c.slip) continue;
        const held = c.t, most = c.mu * c.p;
        c.t = max(-most, min(most, held - c.slip.mass * rate(c.slip)));
        if (c.t !== held) { strike(c.slip, c.t - held); change = max(change, abs(c.t - held) / (c.slip.mass || 1)); }
      }
      if (change < enough) break;
    }
  }

  // --- one step -------------------------------------------------------------------------------------------------------
  function start() {
    for (const b of world.bodies) place(b);
    measure();
    settle();
    build();
    kept = new Map();
    world.contacts = detect(0.001);
    // Velocities that the joints forbid are taken out.
    project();
    ready = true;
  }
  // Pull joints together that were described with a gap, before any time passes.
  // Says how far apart the worst of them still is.
  function settle() {
    const own = world.joints.filter(j => !j.pulls);
    if (own.length) join(own);
    // What has gone past the end of a slide goes back to it, and a rope that would have to stretch pulls.
    const past = own.flatMap(j => j.along ? [[j.least, 1], [j.most, -1]].filter(([end, way]) => way * (j.along.C - end) < 0).map(([end]) => {
      const { bodies, J } = j.along;
      return { rows: [{ bodies, J, get C() { return j.along.C - end; } }] };
    }) : []);
    const ropes = world.joints.filter(j => j.pulls), long = new Set();
    for (let i = 0; i < 6; i++) {
      const more = ropes.filter(j => !long.has(j) && j.rows[0].C > 1e-4 * j.rest);
      for (const it of more) long.add(it);
      if (i ? more.length : past.length || more.length) join([...own, ...past, ...long]); else break;
    }
    return max(0, ...own.flatMap(j => j.rows.map(r => abs(r.C))), ...past.map(j => abs(j.rows[0].C)), ...[...long].map(j => j.rows[0].C));
  }
  function join(own) {
    const all = jointSystem(own);
    for (let i = 0; i < 20; i++) {
      if (all.rows.every(r => abs(r.C) < 1e-12)) break;
      all.factorise();
      const v = world.bodies.map(b => [b.vx, b.vy, b.w]);
      for (const b of world.bodies) b.vx = b.vy = b.w = 0;
      all.rows.forEach((r, k) => { all.x[k] = -r.C; });
      all.solve(all.x);
      all.push(all.x);
      world.bodies.forEach((b, k) => { if (!b.still) { b.x += b.vx; b.y += b.vy; b.a += b.w; } [b.vx, b.vy, b.w] = v[k]; place(b); });
      measure();
    }
  }
  // How the place of a grip answers to a push there, with the joints holding: a matrix, by its two directions and their sizes (one over a mass).
  function answer(body, at, all) {
    const [x, y] = pointOf(body, at);
    for (const b of world.bodies) b.group = null;
    for (const group of all.groups) for (const b of group.bodies) b.group = group;
    all.factorise();
    const one = prepareRow({ bodies: [body], J: [1, 0, body.y - y] }, all), two = prepareRow({ bodies: [body], J: [0, 1, x - body.x] }, all);
    const k = 3 * one.moved.indexOf(body), xx = one.reply[k] + (body.y - y) * one.reply[k + 2], xy = one.reply[k + 1] + (x - body.x) * one.reply[k + 2], yy = two.reply[k + 1] + (x - body.x) * two.reply[k + 2];
    const mean = (xx + yy) / 2, part = hypot((xx - yy) / 2, xy), turn = Math.atan2(2 * xy, xx - yy) / 2, c = Math.cos(turn), s = Math.sin(turn);
    return { one, two, ways: [[c, s, mean + part], [-s, c, max(0, mean - part)]] };
  }
  /**
   * While the time stands still: bring the point `at` of a body as near to [x, y] as its joints and ropes let it, and turn and move what is joined
   * to it as little as that takes, weighed by mass. Something that nothing holds is only shifted. Says how far from [x, y] it stays.
   */
  world.pull = (body, at, [x, y], tries = 12) => {
    const own = world.joints.filter(j => !j.pulls), turns = body.ii;
    for (const b of world.bodies) place(b);
    measure();
    if (!own.some(j => j.rows.some(r => r.bodies.includes(body)))) body.ii = 0;
    const all = jointSystem(own), off = () => { const [px, py] = pointOf(body, at); return [x - px, y - py]; };
    let [ex, ey] = off(), far = hypot(ex, ey), share = 1;
    for (let i = 0; i < tries && far > 1e-9; i++) {
      const { one, two, ways } = answer(body, at, all), was = world.bodies.map(b => [b.x, b.y, b.a]), most = ways[0][2];
      // Along a way that the joints hardly allow, the damping keeps the step short.
      let fx = 0, fy = 0;
      for (const [ux, uy, size] of ways) if (size > 1e-9 * most) { const f = (ux * ex + uy * ey) * size / (size * size + 1e-4 * most * most); fx += f * ux; fy += f * uy; }
      let turn = 0;
      one.moved.forEach((_, k) => { turn = max(turn, abs(fx * one.reply[3 * k + 2] + fy * two.reply[3 * k + 2])); });
      if (turn > 0.5) { fx *= 0.5 / turn; fy *= 0.5 / turn; }
      let better = false;
      for (share = min(1, 2 * share); share > 0.01; share /= 2) {
        one.moved.forEach((b, k) => { b.x += share * (fx * one.reply[3 * k] + fy * two.reply[3 * k]); b.y += share * (fx * one.reply[3 * k + 1] + fy * two.reply[3 * k + 1]); b.a += share * (fx * one.reply[3 * k + 2] + fy * two.reply[3 * k + 2]); });
        for (const b of world.bodies) place(b);
        measure();
        const apart = settle(), next = hypot(...off());
        better = apart < 1e-7 && next < far * (1 - 1e-8);
        if (better) { far = next; break; }
        world.bodies.forEach((b, k) => { [b.x, b.y, b.a] = was[k]; place(b); });
        measure();
      }
      if (!better) break;
      [ex, ey] = off();
    }
    body.ii = turns;
    ready = false;
    return far;
  };
  /** The mass that a hand feels at the point `at` of a body, the way that it moves most easily, with everything that is joined to it. */
  world.heft = (body, at) => {
    if (body.still) return Infinity;
    measure();
    const size = answer(body, at, jointSystem(world.joints.filter(j => !j.pulls))).ways[0][2];
    if (ready) build(); // the system that was in use
    return size > 1e-9 * body.im ? 1 / size : Infinity;
  };
  function release(joint) {
    joint.taut = false;
    joint.rows[0].start = 0;
    joint.measure();
  }
  // Lets go of the ropes that would have to push. Says whether there were any.
  function pushing(rows, pushes) {
    const wrong = rows.filter((r, i) => r.joint.pulls && pushes[i] * r.joint.pulls < -1e-12 * (r.bodies[0].m || r.bodies[1]?.m || 1));
    for (const r of wrong) release(r.joint);
    return wrong.length > 0;
  }
  function project() {
    // Take out what the joints forbid. A rope that would have to push lets go instead.
    for (let again = 0; again < 8; again++) {
      const { rows, x } = system;
      for (let i = 0; i < rows.length; i++) x[i] = -rate(rows[i]);
      system.solve(x);
      if (!pushing(rows, x)) break;
      build();
    }
    system.push(system.x);
    system.rows.forEach((r, i) => { r.after = system.x[i]; });
  }

  /** One step, or the part of it up to the first impact. Returns the time that passed. */
  function advance(h, whole) {
    const { bodies } = world, before = bodies.map(b => [b.x, b.y, b.a, b.vx, b.vy, b.w]);
    const back = () => bodies.forEach((b, i) => { [b.x, b.y, b.a, b.vx, b.vy, b.w] = before[i]; });
    kick(h / 2); // the forces of this place are known from the end of the last step
    for (const b of bodies) if (b.moves) { // on the way to its next place it has the mean velocity
      const to = wayOf(b, clock(b) + h);
      b.vx = (to.x - b.x) / h;
      b.vy = (to.y - b.y) / h;
      b.w = (to.a - b.a) / h;
    }
    const drift = () => {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i], q = before[i];
        if (b.still && !b.moves) continue;
        b.x = q[0] + h * b.vx;
        b.y = q[1] + h * b.vy;
        b.a = q[2] + h * b.w;
        place(b);
      }
    };
    const { rows, x } = system, G = rows.map(r => r.J.slice()), pushes = new Float64Array(rows.length);
    const restore = () => rows.forEach((r, i) => r.J.set(G[i]));
    // Find the pushes along the old directions that bring every joint to its place at the end of the step.
    const close = () => {
      for (let i = 0; i < 25; i++) {
        drift();
        let worst = 0;
        for (const joint of system.joints) joint.measure();
        for (let k = 0; k < rows.length; k++) { const C = rows[k].C - (rows[k].start ?? 0); worst = max(worst, abs(C)); x[k] = -C / h; }
        restore();
        if (worst < 1e-12) return true;
        system.solve(x);
        for (let k = 0; k < rows.length; k++) pushes[k] += x[k];
        system.push(x);
      }
      return false;
    };
    // A chain that whips round can turn too far in one step for the joints to be found again. Then take a shorter one.
    const shorter = () => {
      back();
      bodies.forEach(place);
      for (const joint of world.joints) joint.measure();
      return advance(h / 4, whole);
    };
    if (!rows.length) drift(); else if (!close()) { if (h > 1e-6) return shorter(); world.lost++; }
    const again = () => {
      back();
      bodies.forEach(place);
      measure();
      build();
      world.contacts = detect(h);
      return advance(h, whole);
    };
    if (pushing(rows, pushes)) return again(); // a rope has gone slack within this step
    // Which contacts close in this step? One that is still open where the step ends was only passed by.
    let active = world.contacts, first = h;
    if (active.length) {
      const still = new Map();
      active = active.filter(c => {
        const speed = rate(c.normal);
        c.fast = false;
        if (c.gap <= SKIN) return true;
        if (c.gap + h * speed >= 0) return false;
        if (!c.joint) {
          const pair = c.a.id + ',' + c.b.id;
          if (!still.has(pair)) {
            let least = Infinity;
            touch(c.a, c.b, 0, (_x, _y, _nx, _ny, gap) => { least = min(least, gap); });
            still.set(pair, least);
          }
          if (still.get(pair) >= 0 && h * abs(speed) < 0.5 * (c.a.x1 - c.a.x0)) return false;
          if (speed < -SLOW && c.bounce > 0) { c.fast = true; first = min(first, c.gap / -speed); }
        }
        return true;
      });
      if (first < h * (1 - 1e-9) && whole > 0) {
        back();
        bodies.forEach(place);
        for (const joint of world.joints) joint.measure();
        return advance(max(first, 1e-9), 0);
      }
      if (active.length) {
        // Too many impacts to stop for each one: let the fast ones in, and throw them back at the end of the step.
        const pressed = active.filter(c => !(c.fast && whole < 0));
        for (const c of pressed) c.wish = -max(0, c.gap) / h;
        for (let i = 0; i < 6; i++) {
          sweep(pressed, c => c.wish, !i);
          let worst = 0;
          if (rows.length) {
            const was = pushes.slice();
            if (!close()) { if (h > 1e-6) return shorter(); world.lost++; }
            pushes.forEach((p, k) => { if (abs(p - was[k]) > 1e-9 * (1 + abs(p))) worst = 1; });
          } else drift();
          // On something round the path bends within the step, so the straight way misses the surface by a little. Aim again.
          for (const c of pressed) if (c.round && c.p > 0) {
            const gap = gapOf(c), off = gap - min(0, c.gap);
            if (!(abs(off) < 0.01) || abs(off) < 1e-9) continue;
            c.wish -= off / h;
            worst = max(worst, abs(off));
          }
          if (worst < 1e-9) break;
        }
        drift();
        // What the contacts ask of the joints. A rope that would have to push for it lets go, and the step begins again.
        if (rows.length) for (const c of pressed) { shareOut(c.normal, c.p, pushes); if (c.slip) shareOut(c.slip, c.t, pushes); }
        if (pushing(rows, pushes)) return again();
      }
    }
    system.rows.forEach((r, i) => { r.p = pushes[i]; });
    for (const c of active) kept.set(c.key, c);
    world.time += h;
    world.lastStep = h;
    for (const b of bodies) if (b.moves) { follow(b, clock(b)); place(b); }

    change(h);

    // Now the velocities, at the new place.
    measure();
    let changed = false;
    for (const joint of world.joints) {
      if (!joint.pulls || joint.taut) continue;
      const [r] = joint.rows;
      if (r.C > -1e-7 && rate(r) > -1e-9) { joint.taut = changed = true; r.start = r.C; r.C = 0; }
    }
    if (changed) build(); else system.factorise();
    const smooth = bodies.map(b => [b.vx, b.vy, b.w]);
    forces();
    kick(h / 2);
    if (draggy()) { // forces that depend on the velocity want the one at the end of the step
      forces();
      bodies.forEach((b, i) => { if (!b.still) [b.vx, b.vy, b.w] = smooth[i]; });
      kick(h / 2);
    }
    project();
    let touching;
    const look = () => { world.contacts = detect(h); touching = world.contacts.filter(c => c.gap <= SKIN && (!c.joint || c.end)); };
    look();
    while (impacts(touching)) { build(); look(); } // a blow has made a rope go slack
    for (const c of touching) { const old = kept.get(c.key); c.p = old?.p ?? 0; c.t = old?.t ?? 0; }
    if (touching.length) sweep(touching, () => 0);
    kept = new Map(touching.map(c => [c.key, c]));
    for (const c of touching) c.force = 2 * c.p / h;
    const after = system.rows.map(r => r.after ?? 0);
    for (const c of touching) if (c.normal.holds) { shareOut(c.normal, c.p, after); if (c.slip) shareOut(c.slip, c.t, after); }
    system.rows.forEach((r, i) => { r.after = after[i]; });
    for (const joint of world.joints) {
      joint.rows.forEach(one => { one.force = holding(joint) ? ((one.p ?? 0) + (one.after ?? 0)) / h : 0; one.p = 0; });
      // A pin holds in two directions, so its force is the size of both together. The others have one, with a sign.
      joint.force = joint.kind === 'pin' || joint.kind === 'weld' ? hypot(joint.rows[0].force, joint.rows[1].force) : joint.rows[0].force;
      joint.strain = joint.strain === undefined ? joint.force : joint.strain + min(1, h / 0.05) * (joint.force - joint.strain);
    }
    unstick(touching);
    stick(touching);
    snap();
    return h;
  }

  // Impacts one after another, the hardest first, until nothing closes any more. That is how a blow runs through a row of balls.
  // Says whether a rope had to let go first: then nothing after that has happened yet.
  function impacts(contacts) {
    const bouncy = contacts.filter(c => c.bounce).map(c => ({ c, speed: -rate(c.normal) }));
    if (!bouncy.some(it => it.speed > SLOW)) return;
    bouncy.sort((a, b) => b.speed - a.speed);
    const ropes = system.rows.some(r => r.joint.pulls);
    for (let i = 0; i < 60; i++) {
      let any = false;
      for (const { c } of bouncy) {
        const speed = -rate(c.normal);
        if (speed <= SLOW) continue;
        prepare(c);
        if (!c.normal.mass) continue;
        any = true;
        const p = c.normal.mass * (1 + c.bounce) * speed;
        if (ropes) {
          const given = new Float64Array(system.rows.length);
          shareOut(c.normal, p, given);
          if (pushing(system.rows, given)) return true;
        }
        strike(c.normal, p);
        if (c.slip) {
          const limit = c.mu * p;
          strike(c.slip, max(-limit, min(limit, -c.slip.mass * rate(c.slip))));
        }
        world.impacts++;
        world.onImpact?.(c, speed, p);
      }
      if (!any) return;
    }
  }
  // Something sticky holds on to the first thing that it touches.
  function stick(contacts) {
    for (const { a, b, x, y } of contacts) {
      const sticky = a?.sticky ? a : b?.sticky ? b : null;
      if (!sticky) continue;
      sticky.sticky = false;
      world.addJoint({ kind: 'weld', a: { body: a }, b: { body: b }, at: [x, y] });
    }
  }
  // What pulls or pushes harder than it can bear breaks. A joint is judged by its force over the last twentieth of a second or so,
  // because between rigid bodies a blow lasts no time and would break anything.
  function snap() {
    for (const it of [...world.joints, ...world.springs]) {
      const force = it.strain ?? it.force;
      if (!it.given.breaks || !(abs(force) > it.given.breaks)) continue;
      world.remove(it);
      world.onBreak?.(it, force);
    }
    if (!ready) { measure(); build(); world.contacts = detect(world.dt); ready = true; }
  }
  // Overlaps are eased apart without giving any speed.
  function unstick(contacts) {
    const deep = contacts.filter(c => c.gap < -SKIN);
    if (!deep.length) return;
    for (const c of deep) {
      const move = min(1e-3, 0.2 * (-c.gap - SKIN)) * c.normal.mass, { moved, reply } = c.normal;
      moved.forEach((b, k) => { b.x += move * reply[3 * k]; b.y += move * reply[3 * k + 1]; b.a += move * reply[3 * k + 2]; });
      moved.forEach(place);
    }
    for (const joint of world.joints) joint.measure();
    system.factorise();
  }

  // How fast the quickest part of a chain shakes from side to side, in radians each second. A stick with a pull F at the distance r from its
  // middle turns back with the torque F r θ, so ω² = F r / I, added up over its pins, and a bob on two bars with ω² = 2 Σ F / (m length).
  // The step must stay below 2/ω or the shaking grows by itself, so a chain under a great pull, or one that whips round, gets shorter ones.
  function quickest() {
    const stiff = new Map();
    let most = 0;
    const add = (b, k) => { if (!b.still) { const now = (stiff.get(b) ?? 0) + k; stiff.set(b, now); most = max(most, now); } };
    for (const joint of world.joints) {
      const { a, b, la, lb, force } = joint;
      if (joint.kind === 'pin') {
        for (const [body, at] of [[a, la], [b, lb]]) {
          const arm = hypot(...at);
          if (arm < 1e-9 || !body.ii) continue;
          add(body, (abs(force) || 0) * arm * body.ii);
          most = max(most, 9 * body.w * body.w);
        }
      } else if (joint.kind === 'rod') {
        const pull = 2 * (abs(force) || 0) / max(joint.length, 1e-6);
        add(a, pull * a.im);
        add(b, pull * b.im);
      }
    }
    return sqrt(most);
  }

  /** Move on by dt seconds, in one step that stops at up to `stops` impacts on the way. */
  world.step = (dt = world.dt, stops = world.contacts.length > 40 ? 1 : 6) => {
    stride = positive(dt, 'a positive step');
    if (!ready) { start(); forces(); }
    for (let done = 0; done < 1 - 1e-9;) {
      const part = min(1 - done, 1 / min(32, max(1, Math.ceil(dt * quickest()))));
      let left = part * dt;
      for (let i = 0; left > 1e-12 * dt; i++) left -= advance(left, i < stops ? 1 : -1);
      done += part;
    }
    return world;
  };
  world.run = (seconds, dt = world.dt, each) => {
    for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { world.step(dt); if (each?.(world) === false) break; }
    return world;
  };
  /** Call after moving something by hand. */
  world.changed = () => { ready = false; };
  /** Pull the joints together again after something was moved by hand. Says how far apart the worst of them stays. */
  world.settle = () => { world.bodies.forEach(place); measure(); return settle(); };

  /** Energies in joules: of the motion, in gravity, springs, water and gas. Their sum stays the same without friction, drag, motors and hands. */
  world.energy = () => {
    const e = { motion: 0, gravity: 0, springs: 0, water: 0, gas: 0 };
    for (const b of world.bodies) {
      if (b.still) continue;
      e.motion += b.m * (b.vx ** 2 + b.vy ** 2) / 2 + (b.ii ? b.inertia * b.w ** 2 / 2 : 0);
      if (!b.weightless) e.gravity += b.m * world.gravity * b.y;
      if (world.whirl) e.gravity -= b.m * world.whirl ** 2 * b.x ** 2 / 2;
      if (world.turning) e.gravity -= b.m * world.turning ** 2 * (b.x ** 2 + b.y ** 2) / 2;
    }
    if (world.attraction) {
      const { G, power = 2, core = 0 } = world.attraction, list = world.bodies.filter(b => b.source);
      list.forEach((a, i) => list.slice(0, i).forEach(b => {
        const d = hypot(a.x - b.x, a.y - b.y), k = G * a.source * b.source;
        if (a.still && b.still) return;
        const out = max(d, core);
        e.gravity += power === 1 ? k * log(out) : -k / ((power - 1) * out ** (power - 1));
        if (d < core) e.gravity -= k * (core * core - d * d) / 2 / core ** (power + 1); // as in a ball of even density
      }));
    }
    for (const s of world.springs) {
      const [ax, ay] = pointOf(s.a, s.la), [bx, by] = pointOf(s.b, s.lb), out = hypot(ax - bx, ay - by) - s.rest;
      if (!s.pullsOnly || out > 0) e.springs += s.k * out ** 2 / 2;
    }
    for (const pool of world.pools) {
      // The weight of the water as if the bodies in it were water too, less their part.
      const { inside } = wet(pool, pool.level), whole = (pool.x1 - pool.x0) * (pool.level ** 2 - pool.bottom ** 2) / 2;
      e.water += pool.density * world.gravity * (whole - inside.reduce((sum, { under }) => sum + under.area * under.y, 0));
    }
    for (const gas of world.gases) {
      const v0 = gas.area * gas.start, v = gas.area * max(reach(gas), 1e-3 * gas.start);
      e.gas += (gas.gamma === 1 ? -gas.p0 * v0 * log(v / v0) : gas.p0 * v0 * ((v0 / v) ** (gas.gamma - 1) - 1) / (gas.gamma - 1)) + gas.outside * (v - v0);
    }
    e.total = e.motion + e.gravity + e.springs + e.water + e.gas;
    return e;
  };
  /** Momentum, and angular momentum about the origin. */
  world.momentum = () => world.bodies.reduce((sum, b) => ({
    x: sum.x + b.m * b.vx, y: sum.y + b.m * b.vy, spin: sum.spin + b.m * (b.x * b.vy - b.y * b.vx) + (b.still ? 0 : b.inertia * b.w),
  }), { x: 0, y: 0, spin: 0 });
  /** The forces on a body now, each { kind, x, y, fx, fy } in newtons, at the point where it acts. A body on a joint feels its pull. */
  world.forcesOn = body => {
    const list = [], add = (kind, x, y, fx, fy) => { if (hypot(fx, fy) > 1e-9 * (body.m || 1)) list.push({ kind, x, y, fx, fy }); };
    if (body.still) return list;
    add('weight', body.x, body.y, 0, body.weightless ? 0 : -body.m * world.gravity);
    if (world.attraction) for (const b of world.bodies) if (b !== body && b.source) {
      const { G, power = 2, core = 0 } = world.attraction, dx = b.x - body.x, dy = b.y - body.y, d = hypot(dx, dy) || 1e-9, f = G * body.source * b.source / max(d, core) ** (power + 1);
      add('attraction', body.x, body.y, f * dx, f * dy);
    }
    if (world.whirl) add('centrifugal', body.x, body.y, body.m * world.whirl ** 2 * body.x, 0);
    if (world.turning) {
      add('centrifugal', body.x, body.y, body.m * world.turning ** 2 * body.x, body.m * world.turning ** 2 * body.y);
      add('Coriolis', body.x, body.y, 2 * body.m * world.turning * body.vy, -2 * body.m * world.turning * body.vx);
    }
    for (const c of world.contacts) if (c.end && c.force) {
      c.normal.bodies.forEach((b, k) => { if (b === body) add('push', ...pointOf(b, b === c.joint.a ? c.joint.la : c.joint.lb), c.force * c.normal.J[3 * k], c.force * c.normal.J[3 * k + 1]); });
    }
    for (const c of world.contacts) {
      if (c.joint || (c.a !== body && c.b !== body) || !c.force) continue;
      const way = c.a === body ? 1 : -1, rub = 2 * c.t / world.lastStep;
      add('push', c.x, c.y, way * c.force * c.nx, way * c.force * c.ny);
      add('friction', c.x, c.y, -way * rub * c.ny, way * rub * c.nx);
    }
    for (const joint of world.joints) {
      if (!joint.force && !joint.rows.some(r => r.force)) continue;
      let fx = 0, fy = 0;
      for (const { bodies, J, force } of joint.rows) bodies.forEach((b, k) => { if (b === body) { fx += force * J[3 * k]; fy += force * J[3 * k + 1]; } });
      const [x, y] = joint.kind === 'rope' ? ropeEnd(joint, body) : joint.la ? pointOf(body, joint.a === body ? joint.la : joint.lb) : [body.x, body.y];
      add(joint.kind === 'rope' ? 'rope' : joint.kind === 'press' ? 'pressure' : 'joint', x, y, fx, fy);
    }
    for (const s of world.springs) {
      if (s.a !== body && s.b !== body) continue;
      const [ax, ay] = pointOf(s.a, s.la), [bx, by] = pointOf(s.b, s.lb), d = hypot(bx - ax, by - ay) || 1, way = s.a === body ? 1 : -1;
      add('spring', way > 0 ? ax : bx, way > 0 ? ay : by, way * s.force * (bx - ax) / d, way * s.force * (by - ay) / d);
    }
    for (const pool of world.pools) for (const it of pool.inside) if (it.body === body) add('buoyancy', it.under.x, it.under.y, 0, pool.density * world.gravity * it.under.area);
    for (const gas of world.gases) if (gas.a === body || gas.b === body) {
      const f = (gas.b === body ? 1 : -1) * (gas.pressure - gas.outside) * gas.area;
      add('pressure', ...pointOf(body, gas.b === body ? gas.lb : gas.la), f * gas.axis[0], f * gas.axis[1]);
    }
    for (const hand of world.hands) if (hand.body === body && hand.force) add('hand', ...pointOf(body, hand.at), ...hand.force); // one that has let go pulls no more
    for (const f of body.others ?? []) add(f.kind, f.x, f.y, f.fx, f.fy);
    return list;
  };
  const ropeEnd = ({ places, spans }, body) => {
    const i = places.findIndex(p => p.body === body);
    return i <= 0 || !spans.length ? spans[0]?.p ?? [body.x, body.y] : spans[i - 1].q;
  };
  /** The world as it is now, as a plain description that builds it again. */
  world.describe = () => {
    // What each part of a rope has to spare. One that has just gone slack can be a hair too long.
    const spare = parts => { const all = parts.map(j => j.taut ? 0 : -j.rows[0].C || 1e-12); return all.length > 1 ? all : all[0]; };
    const name = body => body === ground ? null : `b${body.id}`;
    const end = (body, at) => body === ground ? { at: [...at] } : { body: name(body), at: [at[0] + body.centre[0], at[1] + body.centre[1]] };
    const clean = given => { const { through, at, a, b, ...rest } = given; return rest; };
    const { gravity, air, turning, whirl, attraction, dt } = world, ropes = new Set();
    return {
      gravity, air, turning, whirl, attraction, dt,
      bodies: world.bodies.map(b => {
        const { v, spin, ...rest } = b.given, [x, y] = pointOf(b, [-b.centre[0], -b.centre[1]]);
        const it = { ...rest, name: name(b), at: b.moves ? b.given.at ?? [0, 0] : [x, y], angle: b.moves ? b.given.angle ?? 0 : b.a };
        if (b.moves) it.since = clock(b);
        if (b.still) return it;
        Object.assign(it, { v: [b.vx, b.vy], spin: b.w, mass: b.m, inertia: b.inertia });
        if (b.given.sticky) it.sticky = b.sticky;
        if (b.given.weightless) it.weightless = b.weightless;
        if (b.burns) it.burns = { ...b.burns };
        if (b.sweeps) it.shape = { disc: b.parts[0].r };
        // The velocity is that of the centre of mass, here and in a description.
        return it;
      }),
      joints: world.joints.flatMap(j => {
        if (j.kind !== 'rope') return [{ ...clean(j.given), a: end(j.a, j.la ?? [0, 0]), b: end(j.b, j.lb ?? [0, 0]), ...(j.kind === 'rod' ? { length: j.length } : {}) }];
        if (ropes.has(j.whole)) return [];
        ropes.add(j.whole);
        return [{ ...clean(j.given), slack: spare(world.joints.filter(k => k.whole === j.whole)), through: j.whole.map(p => ({ ...end(p.body, p.at), ...(p.r ? { r: p.r, turn: p.turn, grip: p.grip } : {}) })) }];
      }),
      springs: world.springs.map(s => ({ ...clean(s.given), a: end(s.a, s.la), b: end(s.b, s.lb), rest: s.rest })),
      gases: world.gases.map(g => ({ ...clean(g.given), a: end(g.a, g.la), b: end(g.b, g.lb), pressure: g.p0 * (g.start / reach(g)) ** g.gamma })),
      motors: world.motors.map(m => ({ ...m.given, speed: m.speed, torque: m.torque, body: name(m.body), on: name(m.on) })),
      lamps: world.lamps.map(it => ({ ...it, ...(it.body !== undefined && it.body !== null ? { body: name(find(it.body)) } : {}) })),
      pools: world.pools.map(p => ({ ...p.given, level: p.level, volume: p.volume })),
    };
  };
  /** The body at a point, the last one described first. */
  world.at = (x, y, slack = 0) => world.bodies.findLast(b => holds(b, x, y, slack)) ?? null;
  world.find = find;

  world.dt = description.dt ?? 0.001;
  for (const it of description.bodies ?? []) world.addBody(it);
  for (const it of description.joints ?? []) world.addJoint(it);
  for (const it of description.springs ?? []) world.addSpring(it);
  for (const it of description.gases ?? []) world.addGas(it);
  for (const it of description.motors ?? []) world.addMotor(it);
  for (const it of description.pools ?? []) world.addPool(it);
  start();
  forces();
  return world;
}

export { convexPieces, holds, submergedPart } from './planar-shapes.js';
export { localPoint, pointOf, span } from './planar-joints.js';
