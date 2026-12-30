// Joints of the planar world. Each is one or more equations C(x, y, angle) = 0, given by their value and their
// gradient, so the solver needs to know nothing else about them. See docs/planar.md.
//
// A joint has `size` equations and rows with { bodies, J, C }: J holds three numbers for each body, dC/dx, dC/dy
// and dC/dangle. `pulls` marks a rope, which can only pull (−1), and a column of liquid, which can only push (+1).
const { atan2, hypot, max, PI, sqrt } = Math;

const row = bodies => ({ bodies, J: new Float64Array(3 * bodies.length), C: 0, p: 0 });
// The arm from the centre of mass to a point fixed in the body, turned with it.
const armX = (b, l) => b.cos * l[0] - b.sin * l[1];
const armY = (b, l) => b.sin * l[0] + b.cos * l[1];
/** Where a point fixed in a body is now. */
export const pointOf = (b, l) => [b.x + armX(b, l), b.y + armY(b, l)];
/** The point fixed in a body that is at (x, y) now. */
export const localPoint = (b, x, y) => [b.cos * (x - b.x) + b.sin * (y - b.y), -b.sin * (x - b.x) + b.cos * (y - b.y)];
const nearest = (angle, to) => angle + 2 * PI * Math.round((to - angle) / (2 * PI));

/** Two points stay together. */
export function pin(a, la, b, lb) {
  const rows = [row([a, b]), row([a, b])];
  return { kind: 'pin', a, b, la, lb, rows, measure() {
    const ax = armX(a, la), ay = armY(a, la), bx = armX(b, lb), by = armY(b, lb);
    rows[0].C = a.x + ax - b.x - bx;
    rows[1].C = a.y + ay - b.y - by;
    rows[0].J.set([1, 0, -ay, -1, 0, by]);
    rows[1].J.set([0, 1, ax, 0, -1, -bx]);
  } };
}

/** Two bodies move as one. */
export function weld(a, la, b, lb) {
  const joint = pin(a, la, b, lb), turn = a.a - b.a, last = row([a, b]), measure = joint.measure;
  joint.kind = 'weld';
  joint.rows.push(last);
  last.J.set([0, 0, 1, 0, 0, -1]);
  joint.measure = () => { measure(); last.C = a.a - b.a - turn; };
  return joint;
}

/** Two points stay `length` apart. */
export function rod(a, la, b, lb, length) {
  const rows = [row([a, b])];
  return { kind: 'rod', a, b, la, lb, length, rows, measure() {
    const ax = armX(a, la), ay = armY(a, la), bx = armX(b, lb), by = armY(b, lb);
    const dx = a.x + ax - b.x - bx, dy = a.y + ay - b.y - by, d = hypot(dx, dy) || 1e-12, x = dx / d, y = dy / d;
    rows[0].C = d - this.length;
    rows[0].J.set([x, y, ax * y - ay * x, -x, -y, by * x - bx * y]);
  } };
}

/**
 * A point of b moves along a line fixed in a. With `turns` false b keeps its angle too, like a piston. It can have ends: `least` and `most`
 * are how far along the axis b may be from the point on a. `along` measures that, and its J points the way that it grows.
 */
export function slide(a, la, b, lb, axis, turns = false, least = -Infinity, most = Infinity) {
  const size = hypot(...axis), u = [axis[0] / size, axis[1] / size], n = [-u[1], u[0]], turn = b.a - a.a;
  const rows = [row([a, b])];
  if (!turns) { rows.push(row([a, b])); rows[1].J.set([0, 0, -1, 0, 0, 1]); }
  const along = row([a, b]);
  return { kind: 'slide', a, b, la, lb, axis: u, rows, least, most, along, measure() {
    const nx = armX(a, n), ny = armY(a, n), ax = armX(a, la), ay = armY(a, la), bx = armX(b, lb), by = armY(b, lb);
    const dx = b.x + bx - a.x - ax, dy = b.y + by - a.y - ay;
    rows[0].C = dx * nx + dy * ny;
    rows[0].J.set([-nx, -ny, -((ax + dx) * ny - (ay + dy) * nx), nx, ny, bx * ny - by * nx]);
    if (!turns) rows[1].C = b.a - a.a - turn;
    if (least === -Infinity && most === Infinity) return;
    const ux = armX(a, u), uy = armY(a, u);
    along.C = dx * ux + dy * uy;
    along.J.set([-ux, -uy, -((ax + dx) * uy - (ay + dy) * ux), ux, uy, bx * uy - by * ux]);
  } };
}

/**
 * Two wheels whose rims roll on each other without slipping. The teeth of gears do just that on average. The line between the
 * centres may turn as well, as it does for a planet gear. With `inside` a runs in a ring b.
 */
export function gear(a, ra, b, rb, inside = false) {
  const rows = [row([a, b])];
  let line = null, start = null;
  return { kind: 'gear', a, b, ra, rb, inside, rows, measure() {
    // The direction from a to b, or from the ring b to the wheel a inside it.
    const way = inside ? -1 : 1, dx = way * (b.x - a.x), dy = way * (b.y - a.y), d2 = dx * dx + dy * dy || 1e-12;
    line = nearest(atan2(dy, dx), line ?? 0);
    const reach = inside ? ra - rb : ra + rb, other = inside ? -rb : rb;
    const value = ra * a.a + other * b.a - reach * line;
    start ??= value;
    rows[0].C = value - start;
    const gx = -way * reach * dy / d2, gy = way * reach * dx / d2;
    rows[0].J.set([gx, gy, ra, -gx, -gy, other]);
  } };
}

/** Two wheels on one belt that doesn't slip. A crossed belt turns them opposite ways. */
export function belt(a, ra, b, rb, crossed = false) {
  const rows = [row([a, b])], other = crossed ? rb : -rb, start = ra * a.a + other * b.a;
  rows[0].J.set([0, 0, ra, 0, 0, other]);
  return { kind: 'belt', a, b, ra, rb, crossed, rows, measure() { rows[0].C = ra * a.a + other * b.a - start; } };
}

/**
 * The straight part of a rope from one place to the next. A place is { body, at } or a wheel { body, at, r, turn }, with turn 1 where
 * the rope runs anticlockwise round it. It leaves with the direction u, touches at p and q and is `length` long.
 */
export function span(from, to) {
  const [ax, ay] = pointOf(from.body, from.at), [bx, by] = pointOf(to.body, to.at);
  const ra = (from.r ?? 0) * (from.turn ?? 1), rb = (to.r ?? 0) * (to.turn ?? 1);
  const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy || 1e-12, off = rb - ra;
  const length = sqrt(max(1e-12, d2 - off * off));
  const ux = (length * dx + off * dy) / d2, uy = (length * dy - off * dx) / d2;
  return { ux, uy, length, p: [ax + ra * uy, ay - ra * ux], q: [bx + rb * uy, by - rb * ux] };
}

/**
 * A light rope that can't stretch, through a list of places. Over a wheel with `grip` it doesn't slip, so it turns the wheel and may
 * pull harder on one side. Without grip it slides freely and pulls the same all along. One joint comes back for each part
 * with a pull of its own. `slack` is what the first part has to spare, or a list for all of them.
 */
export function rope(places, slack = 0) {
  const groups = [];
  let from = 0;
  for (let i = 1; i < places.length; i++) {
    if (i === places.length - 1 || places[i].grip) { groups.push(places.slice(from, i + 1)); from = i; }
  }
  return groups.map((group, part) => ropePart(group, Array.isArray(slack) ? slack[part] ?? 0 : part === 0 ? slack : 0, places));
}
function ropePart(places, slack, whole) {
  const bodies = [...new Set(places.map(it => it.body))], rows = [row(bodies)], wraps = places.map(() => null);
  const ends = [];
  const joint = { kind: 'rope', pulls: -1, taut: slack === 0, places, whole, rows, spans: [], rest: null, measure() {
    const { J } = rows[0];
    J.fill(0);
    let length = 0;
    const spans = this.spans = places.slice(1).map((to, i) => span(places[i], to));
    const pull = (place, [x, y], ux, uy, fixed) => {
      const k = 3 * bodies.indexOf(place.body), b = place.body;
      J[k] += ux;
      J[k + 1] += uy;
      // A rope that slides freely pulls on the axle of its wheel, any other on the point that it touches.
      const [cx, cy] = fixed ? [x, y] : pointOf(b, place.at);
      J[k + 2] += (cx - b.x) * uy - (cy - b.y) * ux;
    };
    spans.forEach((it, i) => {
      length += it.length;
      const a = places[i], b = places[i + 1], first = i === 0, last = i === spans.length - 1;
      pull(a, it.p, -it.ux, -it.uy, first);
      pull(b, it.q, it.ux, it.uy, last);
      if (a.r && first) length += a.turn * a.r * (unwrapped(0, a, it.p) - a.body.a);
      if (b.r && last) length += b.turn * b.r * (b.body.a - unwrapped(1, b, it.q));
      if (b.r && !last) {
        const next = spans[i + 1], raw = b.turn * (atan2(next.uy, next.ux) - atan2(it.uy, it.ux));
        wraps[i + 1] = wraps[i + 1] === null ? (raw % (2 * PI) + 2 * PI + 1e-9) % (2 * PI) - 1e-9 : nearest(raw, wraps[i + 1]);
        length += b.r * wraps[i + 1];
      }
    });
    this.length = length;
    this.rest ??= length + slack;
    rows[0].C = length - this.rest;
  } };
  function unwrapped(end, place, [x, y]) {
    const [cx, cy] = pointOf(place.body, place.at);
    return ends[end] = nearest(atan2(y - cy, x - cx), ends[end] ?? 0);
  }
  return joint;
}

/**
 * A liquid that can't be squeezed between two pistons: area a times the push of a, and so for b, add up to a fixed volume.
 * Each push is measured along its axis into the liquid. The liquid pulls too, as it does until the suction comes near to the pressure of the air.
 */
export function press(a, axisA, areaA, b, axisB, areaB) {
  const rows = [row([a, b])];
  let start = null;
  rows[0].J.set([areaA * axisA[0], areaA * axisA[1], 0, areaB * axisB[0], areaB * axisB[1], 0]);
  return { kind: 'press', a, b, areaA, areaB, rows, measure() {
    const value = areaA * (a.x * axisA[0] + a.y * axisA[1]) + areaB * (b.x * axisB[0] + b.y * axisB[1]);
    start ??= value;
    rows[0].C = value - start;
  } };
}
