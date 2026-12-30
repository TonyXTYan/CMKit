// Moving what stands still: ramps, tanks, cylinders, pivots, and the ends of ropes, rods and springs. A thing takes along whatever only makes sense with it: a pivot
// its pendulum, a tank its water, a ramp the block on it. It all works on a plain description of the world, from where the drag began, so nothing drifts on the way and
// going back to the start gives the start. Nothing here touches a page.
import { localPoint, pointOf } from '../../js/planar.js';

const { abs, cos, hypot, max, min, sin } = Math;

const open = body => body.parts.some(part => part.kind === 'half');
const next = (a, b, slack) => a.x0 - slack <= b.x1 && b.x0 - slack <= a.x1 && a.y0 - slack <= b.y1 && b.y0 - slack <= a.y1;
const on = (body, [x, y], slack) => x > body.x0 - slack && x < body.x1 + slack && y > body.y0 - slack && y < body.y1 + slack;

/** How wide or tall everything is together. */
const sizeOf = ({ bodies }) => { const all = bodies.filter(b => !open(b) && !b.given.unseen); return max(0.1, ...[['x0', 'x1'], ['y0', 'y1']].map(([lo, hi]) => max(...all.map(b => b[hi])) - min(...all.map(b => b[lo])))); };

/** The places on open ground that hold something: { kind, at, body, list, index, key }, where description[list][index] has the end `key`, or the place `key` of a rope. */
export function endsOf(world, all = world.describe()) {
  const named = new Map(all.bodies.map((it, i) => [it.name, world.bodies[i]])), ends = [];
  const add = (kind, list, index, key, end, others) => { if (end.body === undefined || end.body === null) ends.push({ kind, list, index, key, at: end.at, r: end.r, bodies: others.flatMap(it => named.get(it?.body) ?? []) }); };
  for (const list of ['joints', 'springs', 'gases']) all[list].forEach((it, index) => {
    if (it.kind === 'rope') it.through.forEach((end, k) => add('rope', list, index, k, end, it.through));
    else if (!['gear', 'belt', 'press'].includes(it.kind)) for (const [key, other] of [['a', 'b'], ['b', 'a']]) add(it.kind ?? (list === 'springs' ? 'spring' : 'gas'), list, index, key, it[key], [it[other]]);
  });
  return ends;
}
/** The end that a hand can take hold of within `reach` of a place. A slide and a gas go with their cylinder. */
export const endAt = (ends, [x, y], reach) => ends.filter(it => !['slide', 'gas'].includes(it.kind)).map(it => [hypot(x - it.at[0], y - it.at[1]), it]).filter(([d]) => d < reach).sort((a, b) => a[0] - b[0])[0]?.[1];

/**
 * What moves together with a fixed body or an end on the ground. `bodies` are all bodies in it by their place in the list, `flat` says that it can only go sideways, and
 * `stuck` why it can't go at all.
 */
export function together(world, from, all = world.describe()) {
  const ends = endsOf(world, all), slack = 0.015 * sizeOf(world);
  const fixed = new Set(), held = new Set(), pools = new Set(), start = ends.find(it => it.list === from.list && it.index === from.index && it.key === from.key);
  if (start) held.add(start); else fixed.add(from);
  const still = world.bodies.filter(b => b.still && !b.moves && !open(b)), train = new Map(world.bodies.map(b => [b, b]));
  // Wheels that turn each other are one gearbox, and pistons on one liquid one press: all their axles and cylinders keep their places to each other.
  const top = b => { while (train.get(b) !== b) b = train.get(b); return b; };
  for (const j of world.joints) if (['gear', 'belt', 'press', 'weld'].includes(j.kind) && !j.a.still && !j.b.still) train.set(top(j.a), top(j.b));
  const geared = (a, b) => a.bodies.some(it => b.bodies.some(other => !it.still && !other.still && top(it) === top(other)));
  const inside = (pool, b) => next(b, { x0: pool.x0, x1: pool.x1, y0: pool.bottom, y1: pool.level }, slack);
  for (let size = -1; size !== fixed.size + held.size + pools.size;) {
    size = fixed.size + held.size + pools.size;
    for (const end of ends) {
      const mates = [...held].some(it => hypot(it.at[0] - end.at[0], it.at[1] - end.at[1]) < 1e-6 || geared(it, end));
      if (mates || [...fixed].some(b => on(b, end.at, slack) || ['slide', 'gas'].includes(end.kind) && end.bodies.some(it => next(it, b, slack)))) held.add(end);
    }
    for (const b of still) if ([...fixed].some(it => next(it, b, slack)) || [...held].some(end => on(b, end.at, slack) || ['slide', 'gas'].includes(end.kind) && end.bodies.some(it => next(it, b, slack)))) fixed.add(b);
    for (const pool of world.pools) if ([...fixed].some(b => inside(pool, b))) pools.add(pool);
    for (const pool of pools) for (const b of still) if (inside(pool, b)) fixed.add(b);
  }
  // What hangs on it, stands on it or swims in it comes along, unless it is held or carried by something else as well.
  const links = new Map(world.bodies.map(b => [b, new Set()])), join = (...list) => { for (const a of list) for (const b of list) if (a !== b && links.has(a) && links.has(b)) links.get(a).add(b); };
  for (const j of world.joints) join(...(j.places ? j.places.map(p => p.body) : [j.a, j.b]));
  for (const it of [...world.springs, ...world.gases]) join(it.a, it.b);
  for (const c of world.contacts) if (c.a && c.b && c.gap < 1e-3) join(c.a, c.b);
  for (const pool of world.pools) for (const { body } of pool.inside) join(body, ...still.filter(b => pools.has(pool) && fixed.has(b)));
  const loose = new Set([...held].flatMap(it => it.bodies).filter(b => !b.still)), carried = new Set();
  for (const b of world.bodies) if (!b.still && [...links.get(b)].some(it => fixed.has(it))) loose.add(b);
  for (const first of loose) {
    if (carried.has(first)) continue;
    const group = new Set([first]);
    let own = true;
    for (const b of group) {
      for (const it of links.get(b)) if (!it.still) group.add(it); else if (!fixed.has(it)) own = false;
      if (ends.some(it => it.bodies.includes(b) && !held.has(it))) own = false;
    }
    if (own) for (const b of group) carried.add(b);
  }
  const edge = (pool, x) => [...fixed].some(b => inside(pool, b) && b.x0 - slack <= x && b.x1 + slack >= x);
  return {
    bodies: new Set([...fixed, ...carried].map(b => world.bodies.indexOf(b))), ends: [...held], pools: [...pools].map(it => world.pools.indexOf(it)),
    flat: [...pools].some(pool => ![...fixed].some(b => inside(pool, b) && b.y0 <= pool.bottom + slack && b.x1 - b.x0 > 0.5 * (pool.x1 - pool.x0))),
    stuck: from.moves ? 'This one moves by itself, so it can’t be dragged.' : [...pools].some(pool => !edge(pool, pool.x0) || !edge(pool, pool.x1)) ? 'This wall holds the water in, so it stays where it is.' : null,
    stiff: pools.size > 0 || [...held].some(it => ['slide', 'gas'].includes(it.kind)),
  };
}

const spots = (all, group, change) => { for (const { list, index, key, kind } of group.ends) { const it = all[list][index], end = kind === 'rope' ? it.through[key] : it[key]; end.at = change(end.at); } };
/** The description with a group moved by [dx, dy]. */
export function shifted(description, group, [dx, dy]) {
  const all = structuredClone(description), by = [dx, group.flat ? 0 : dy], change = at => [at[0] + by[0], at[1] + by[1]];
  for (const i of group.bodies) all.bodies[i].at = change(all.bodies[i].at);
  spots(all, group, change);
  for (const i of group.pools) { const pool = all.pools[i]; Object.assign(pool, { x: pool.x.map(x => x + by[0]), bottom: pool.bottom + by[1], level: pool.level + by[1] }); }
  return all;
}
/** The description with a group turned about a point. */
export function turnedAbout(description, group, [cx, cy], angle) {
  const all = structuredClone(description), c = cos(angle), s = sin(angle), change = ([x, y]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy)];
  for (const i of group.bodies) { const it = all.bodies[i]; it.at = change(it.at); it.angle = (it.angle ?? 0) + angle; if (it.v) it.v = [c * it.v[0] - s * it.v[1], s * it.v[0] + c * it.v[1]]; }
  spots(all, group, change);
  return all;
}
/**
 * How a hand takes hold of a body at `at`, so that it can also lift what hangs on it: { body, at, m }, with `m` the mass that its spring is made for. That is what the hand
 * feels there, or a quarter of all that is joined to it if that is more, but never so much more than the body's own that the grip would ring: its damping, 28 m each second, has to
 * stay well below one over the step. Of things that are welded together it holds the heaviest, which for a rigid piece is the same.
 */
export function gripOf(world, body, at) {
  const reach = list => { const all = new Set([body]); for (const b of all) for (const it of list) if (it.includes(b)) for (const other of it) if (!other.still) all.add(other); return [...all]; };
  const ends = list => list.map(it => it.places?.map(p => p.body) ?? [it.a, it.b]), whole = reach(ends([...world.joints, ...world.springs])).reduce((sum, b) => sum + b.m, 0);
  const holds = reach(ends(world.joints.filter(j => j.kind === 'weld'))).reduce((a, b) => b.m > a.m ? b : a), place = holds === body ? at : localPoint(holds, ...pointOf(body, at));
  const tied = world.joints.some(j => j.a === holds || j.b === holds || j.places?.some(p => p.body === holds)), felt = tied ? world.heft(holds, place) : 0;
  return { body: holds, at: place, m: min(0.5 / (28 * world.dt) * holds.m, max(holds.m, whole / 4, felt < Infinity ? felt : 0)) };
}

const KEPT = ['seen', 'memo', 'way', 'next', 'pushed', 'held']; // what the scenes write on a world
/** The world as it is now, to come back to: its description, and what a description doesn't say. */
export const freeze = world => ({ all: world.describe(), time: world.time, forces: world.bodies.map(b => [b.fx, b.fy, b.ft]), ...Object.fromEntries(KEPT.filter(key => world[key] !== undefined).map(key => [key, structuredClone(world[key])])) });
/** The world from then, or from another description at that time. `make` builds a world. */
export function thaw(frozen, make, all = frozen.all) {
  const world = make(all);
  world.time = frozen.time;
  for (const b of world.bodies) b.born = world.time;
  // A step begins with the forces that the last one ended with.
  if (frozen.forces && all === frozen.all) world.bodies.forEach((b, i) => { [b.fx, b.fy, b.ft] = frozen.forces[i]; });
  for (const key of KEPT) if (frozen[key] !== undefined) world[key] = structuredClone(frozen[key]);
  return world;
}
