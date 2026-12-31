// Shapes for the planar world: their mass, their place in the world and how two of them touch.
// SI units, y upwards, angles anticlockwise. See docs/planar.md.
//
// A body holds one or more convex parts in its own axes, with the centre of mass at the origin:
//   disc  { kind, x, y, r }        poly { kind, p: [x0, y0, x1, y1, …] anticlockwise }
//   half  { kind, nx, ny }         the solid half-plane behind a line, for the ground and walls
//   arc   { kind, x, y, r, from, sweep }  a thin circular track, for balls and corners on either side
const { abs, atan2, cos, hypot, max, min, PI, sin, sqrt } = Math;

export function finite(x, what = 'a finite number') {
  if (!Number.isFinite(x)) throw new RangeError(`Expected ${what}`);
  return x;
}
export function positive(x, what = 'a positive number') {
  if (!(finite(x, what) > 0)) throw new RangeError(`Expected ${what}`);
  return x;
}

export function polygonArea(p) {
  let twice = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) twice += p[j] * p[i + 1] - p[i] * p[j + 1];
  return twice / 2;
}

/** Area, centroid and second moment about the centroid, for unit surface density. */
export function polygonMoments(p) {
  // Sum over triangles from the first corner, so a polygon far from the origin loses no digits.
  const [ox, oy] = p;
  let area = 0, mx = 0, my = 0, second = 0;
  for (let i = 2; i + 3 < p.length; i += 2) {
    const ax = p[i] - ox, ay = p[i + 1] - oy, bx = p[i + 2] - ox, by = p[i + 3] - oy;
    const twice = ax * by - bx * ay;
    area += twice / 2;
    mx += twice * (ax + bx) / 6;
    my += twice * (ay + by) / 6;
    second += twice * (ax * ax + ax * bx + bx * bx + ay * ay + ay * by + by * by) / 12;
  }
  const x = mx / area, y = my / area;
  return { area, x: ox + x, y: oy + y, second: second - area * (x * x + y * y) };
}

const cross = (ax, ay, bx, by) => ax * by - ay * bx;

/** Splits a simple polygon into convex pieces: ears first, then neighbours are joined while they stay convex. */
export function convexPieces(points) {
  let p = points.filter((a, i) => hypot(a[0] - points.at(i - 1)[0], a[1] - points.at(i - 1)[1]) > 1e-9);
  if (p.length < 3) throw new RangeError('Expected at least three separate corners');
  // From the first corner, so a small shape far from its origin keeps its area.
  const [ox, oy] = p[0], areaOf = q => polygonArea(q.flatMap(([x, y]) => [x - ox, y - oy])), area = areaOf(p);
  if (!(abs(area) > 1e-14)) throw new RangeError('Expected a polygon with an area');
  if (area < 0) p = p.reverse();
  const turn = (a, b, c) => cross(b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]);
  const convex = q => q.every((b, i) => turn(q.at(i - 1), b, q[(i + 1) % q.length]) >= -1e-12);
  if (convex(p)) return [p];
  const left = [...p], pieces = [];
  while (left.length > 3) {
    const ear = left.findIndex((b, i) => {
      const a = left.at(i - 1), c = left[(i + 1) % left.length];
      if (turn(a, b, c) <= 0) return false;
      return !left.some(q => q !== a && q !== b && q !== c && turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0);
    });
    if (ear < 0) break; // it crosses itself, or only a sliver is left
    pieces.push([left.at(ear - 1), left[ear], left[(ear + 1) % left.length]]);
    left.splice(ear, 1);
  }
  if (left.length === 3) pieces.push(left);
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const joined = join(pieces[i], pieces[j]);
      if (joined && convex(joined)) { pieces[i] = joined; pieces.splice(j, 1); j = i; }
    }
  }
  const found = pieces.filter(q => areaOf(q) > 1e-10);
  if (!found.length) throw new RangeError('Expected a polygon with an area');
  return found;
}
function join(a, b) {
  for (let i = 0; i < a.length; i++) {
    const j = b.indexOf(a[(i + 1) % a.length]);
    if (j >= 0 && b[(j + 1) % b.length] === a[i]) {
      const rest = Array.from({ length: b.length - 2 }, (_, k) => b[(j + 2 + k) % b.length]);
      return [...a.slice(0, i + 1), ...rest, ...a.slice(i + 1)];
    }
  }
  return null;
}

/** The parts of a described shape and its moments, before the origin moves to the centre of mass. */
export function shapeParts(shape) {
  const parts = [];
  const add = one => {
    if (one.disc !== undefined) {
      const [x, y] = one.at ?? [0, 0];
      parts.push({ kind: 'disc', x: finite(x), y: finite(y), r: positive(one.disc, 'a positive radius') });
    } else if (one.box) {
      const [w, h] = one.box.map(x => positive(x, 'a positive side')), [x, y] = one.at ?? [0, 0];
      const c = cos(one.angle ?? 0), s = sin(one.angle ?? 0);
      const corners = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [a / 2, b / 2]);
      parts.push({ kind: 'poly', p: corners.flatMap(([a, b]) => [x + c * a - s * b, y + s * a + c * b]) });
    } else if (one.polygon) {
      for (const piece of convexPieces(one.polygon.map(q => q.map(x => finite(x))))) parts.push({ kind: 'poly', p: piece.flat() });
    } else if (one.half) {
      const [x, y] = one.half, size = positive(hypot(x, y));
      parts.push({ kind: 'half', nx: x / size, ny: y / size });
    } else if (one.line) {
      const [[a, b], [c, d]] = one.line;
      if (!(hypot(c - a, d - b) > 0)) throw new RangeError('Expected a line of some length');
      parts.push({ kind: 'poly', p: [a, b, c, d].map(x => finite(x)), ends: one.ends ?? [true, true] });
    } else if (one.arc) {
      const { at: [x, y], r, from, sweep } = one.arc;
      parts.push({ kind: 'arc', x: finite(x), y: finite(y), r: positive(r), from: finite(from), sweep: finite(sweep) });
    } else throw new RangeError('Unknown shape');
  };
  (Array.isArray(shape) ? shape : [shape]).forEach(add);
  const solid = parts.every(part => part.kind === 'disc' || part.kind === 'poly' && part.p.length > 4);
  let area = 0, mx = 0, my = 0;
  const each = parts.map(part => {
    const m = part.kind === 'disc' ? { area: PI * part.r ** 2, x: part.x, y: part.y, second: PI * part.r ** 4 / 2 }
      : part.kind === 'poly' && part.p.length > 4 ? polygonMoments(part.p) : { area: 0, x: 0, y: 0, second: 0 };
    area += m.area;
    mx += m.area * m.x;
    my += m.area * m.y;
    return m;
  });
  const x = solid ? mx / area : 0, y = solid ? my / area : 0;
  const second = each.reduce((sum, m) => sum + m.second + m.area * ((m.x - x) ** 2 + (m.y - y) ** 2), 0);
  return { parts, solid, area, x, y, second };
}

export function shiftPart(part, dx, dy) {
  if (part.kind === 'disc' || part.kind === 'arc') { part.x += dx; part.y += dy; }
  if (part.kind === 'poly') {
    for (let i = 0; i < part.p.length; i += 2) { part.p[i] += dx; part.p[i + 1] += dy; }
    const n = [];
    for (let i = 0; i < part.p.length; i += 2) {
      const j = (i + 2) % part.p.length;
      const ex = part.p[j] - part.p[i], ey = part.p[j + 1] - part.p[i + 1], size = hypot(ex, ey);
      n.push(ey / size, -ex / size);
    }
    part.n = n;
    part.wp = new Float64Array(part.p.length);
    part.wn = new Float64Array(part.p.length);
  }
  return part;
}

/** Puts the parts of a body where the body is now, with a box round each. */
export function place(body) {
  const c = cos(body.a), s = sin(body.a);
  body.cos = c;
  body.sin = s;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const part of body.parts) {
    if (part.kind === 'poly') {
      const { p, n, wp, wn } = part;
      let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        const x = wp[i] = body.x + c * p[i] - s * p[i + 1], y = wp[i + 1] = body.y + s * p[i] + c * p[i + 1];
        wn[i] = c * n[i] - s * n[i + 1];
        wn[i + 1] = s * n[i] + c * n[i + 1];
        a0 = min(a0, x); a1 = max(a1, x); b0 = min(b0, y); b1 = max(b1, y);
      }
      part.x0 = a0; part.x1 = a1; part.y0 = b0; part.y1 = b1;
    } else if (part.kind === 'half') {
      part.wnx = c * part.nx - s * part.ny;
      part.wny = s * part.nx + c * part.ny;
      part.x0 = part.y0 = -Infinity; part.x1 = part.y1 = Infinity;
    } else {
      const x = part.wx = body.x + c * part.x - s * part.y, y = part.wy = body.y + s * part.x + c * part.y;
      if (part.kind === 'arc') part.wfrom = part.from + body.a; // a track turns with its body
      part.x0 = x - part.r; part.x1 = x + part.r; part.y0 = y - part.r; part.y1 = y + part.r;
    }
    x0 = min(x0, part.x0); x1 = max(x1, part.x1); y0 = min(y0, part.y0); y1 = max(y1, part.y1);
  }
  body.x0 = x0; body.x1 = x1; body.y0 = y0; body.y1 = y1;
}

// Contacts between parts. Each is given to hit(px, py, nx, ny, gap, feature, round), where `round` says that the normal turns as they slide. The normal points from b to a, the
// point lies midway across the gap, and a negative gap is a penetration. Only gaps below `reach` count.
function discDisc(a, b, reach, hit) {
  const dx = a.wx - b.wx, dy = a.wy - b.wy, d = hypot(dx, dy), gap = d - a.r - b.r;
  if (gap >= reach) return;
  const nx = d > 0 ? dx / d : 0, ny = d > 0 ? dy / d : 1, out = b.r + gap / 2;
  hit(b.wx + nx * out, b.wy + ny * out, nx, ny, gap, 0, true);
}
function discHalf(a, b, body, reach, hit) {
  const gap = (a.wx - body.x) * b.wnx + (a.wy - body.y) * b.wny - a.r;
  if (gap < reach) hit(a.wx - b.wnx * (a.r + gap / 2), a.wy - b.wny * (a.r + gap / 2), b.wnx, b.wny, gap, 0);
}
function polyHalf(a, b, body, reach, hit) {
  for (let i = 0; i < a.wp.length; i += 2) {
    const x = a.wp[i], y = a.wp[i + 1], gap = (x - body.x) * b.wnx + (y - body.y) * b.wny;
    if (gap < reach) hit(x - b.wnx * gap / 2, y - b.wny * gap / 2, b.wnx, b.wny, gap, i / 2);
  }
}
const within = (arc, angle) => {
  const turn = ((angle - arc.wfrom) * Math.sign(arc.sweep) % (2 * PI) + 2 * PI) % (2 * PI);
  return turn <= abs(arc.sweep) || abs(arc.sweep) >= 2 * PI;
};
// A round thing of radius r (zero for a corner) against a thin arc, from the side on which it is.
function roundArc(x, y, r, arc, reach, hit, feature) {
  const dx = x - arc.wx, dy = y - arc.wy, d = hypot(dx, dy);
  if (!(d > 0) || !within(arc, atan2(dy, dx))) return;
  const inside = d < arc.r, side = inside ? -1 : 1, gap = side * (d - arc.r) - r;
  if (gap >= reach || gap < -max(r, 0.05 * arc.r)) return;
  const nx = side * dx / d, ny = side * dy / d;
  hit(x - nx * (r + gap / 2), y - ny * (r + gap / 2), nx, ny, gap, feature, true);
}
function discPoly(a, b, reach, hit) {
  const { wp, wn } = b, count = wp.length;
  let best = -Infinity, at = 0;
  for (let i = 0; i < count; i += 2) {
    const out = (a.wx - wp[i]) * wn[i] + (a.wy - wp[i + 1]) * wn[i + 1];
    if (out > best) { best = out; at = i; }
  }
  if (best >= a.r + reach) return;
  const j = (at + 2) % count, x0 = wp[at], y0 = wp[at + 1], x1 = wp[j], y1 = wp[j + 1];
  const ex = x1 - x0, ey = y1 - y0, along = ((a.wx - x0) * ex + (a.wy - y0) * ey) / (ex * ex + ey * ey);
  let nx = wn[at], ny = wn[at + 1], gap = best - a.r, feature = 1 + at;
  if (best > 0 && (along <= 0 || along >= 1)) {
    const end = along <= 0 ? at : j;
    if (b.ends && !b.ends[end / 2]) return; // the track goes on here, and its next piece carries the ball
    const dx = a.wx - wp[end], dy = a.wy - wp[end + 1], d = hypot(dx, dy);
    gap = d - a.r;
    if (d > 0) { nx = dx / d; ny = dy / d; }
    feature = 1 + end + count;
  }
  if (gap < reach) hit(a.wx - nx * (a.r + gap / 2), a.wy - ny * (a.r + gap / 2), nx, ny, gap, feature, feature > count);
}
function deepest(a, b) { // the face of a that b is furthest outside
  let best = -Infinity, face = 0;
  for (let i = 0; i < a.wp.length; i += 2) {
    const nx = a.wn[i], ny = a.wn[i + 1];
    let low = Infinity;
    for (let j = 0; j < b.wp.length; j += 2) low = min(low, (b.wp[j] - a.wp[i]) * nx + (b.wp[j + 1] - a.wp[i + 1]) * ny);
    if (low > best) { best = low; face = i; }
  }
  return { best, face };
}
// Clip the edge of one polygon that faces the other to the sides of the other's face, as in Box2D's manifolds.
function polyPoly(a, b, reach, hit) {
  const outB = deepest(b, a);
  if (outB.best >= reach) return;
  const outA = deepest(a, b);
  if (outA.best >= reach) return;
  const flip = outA.best > outB.best + 1e-6;
  const main = flip ? a : b, other = flip ? b : a, face = flip ? outA.face : outB.face;
  const { wp, wn } = main, next = (face + 2) % wp.length;
  const nx = wn[face], ny = wn[face + 1], tx = -ny, ty = nx;
  let facing = 0, least = Infinity;
  for (let i = 0; i < other.wn.length; i += 2) {
    const d = other.wn[i] * nx + other.wn[i + 1] * ny;
    if (d < least) { least = d; facing = i; }
  }
  const far = (facing + 2) % other.wp.length, q = other.wp;
  let ax = q[facing], ay = q[facing + 1], bx = q[far], by = q[far + 1];
  // The other's edge runs against this face, so it enters by the far end.
  const lo = wp[face] * tx + wp[face + 1] * ty, hi = wp[next] * tx + wp[next + 1] * ty;
  const sa = ax * tx + ay * ty, sb = bx * tx + by * ty;
  if (max(sa, sb) < lo - 1e-12 || min(sa, sb) > hi + 1e-12) return corner(main, other, reach, hit, flip);
  const cut = (s, limit) => { const f = (limit - sa) / (sb - sa); return [q[facing] + f * (q[far] - q[facing]), q[facing + 1] + f * (q[far + 1] - q[facing + 1])]; };
  if (sb !== sa) {
    if (sa > hi) [ax, ay] = cut(sa, hi); else if (sa < lo) [ax, ay] = cut(sa, lo);
    if (sb > hi) [bx, by] = cut(sb, hi); else if (sb < lo) [bx, by] = cut(sb, lo);
  }
  const say = (x, y, feature) => {
    const gap = (x - wp[face]) * nx + (y - wp[face + 1]) * ny;
    if (gap < reach) hit(x - nx * gap / 2, y - ny * gap / 2, flip ? -nx : nx, flip ? -ny : ny, gap, feature);
  };
  const name = (flip ? 512 : 0) + 16 * (face / 2 % 16);
  say(ax, ay, name + 1);
  if (hypot(bx - ax, by - ay) > 1e-9) say(bx, by, name + 2);
}
// Two corners that pass each other: nothing touches until they do, so only a real overlap counts.
function corner() {}

function pair(a, bodyA, b, bodyB, reach, hit) {
  if (a.kind === 'half') return false;
  if (a.kind === 'disc') {
    if (b.kind === 'disc') discDisc(a, b, reach, hit);
    else if (b.kind === 'half') discHalf(a, b, bodyB, reach, hit);
    else if (b.kind === 'arc') roundArc(a.wx, a.wy, a.r, b, reach, hit, 0);
    else discPoly(a, b, reach, hit);
    return true;
  }
  if (a.kind === 'poly') {
    if (b.kind === 'poly') polyPoly(a, b, reach, hit);
    else if (b.kind === 'half') polyHalf(a, b, bodyB, reach, hit);
    else if (b.kind === 'arc') for (let i = 0; i < a.wp.length; i += 2) roundArc(a.wp[i], a.wp[i + 1], 0, b, reach, hit, i / 2);
    else return false;
    return true;
  }
  return false;
}

/** Every contact between two placed bodies, given to hit(px, py, nx, ny, gap, feature, round) with the normal from b to a. */
export function touch(a, b, reach, hit) {
  a.parts.forEach((one, i) => b.parts.forEach((two, j) => {
    if (one.x0 > two.x1 + reach || two.x0 > one.x1 + reach || one.y0 > two.y1 + reach || two.y0 > one.y1 + reach) return;
    const name = (i * 64 + j) * 1024;
    if (!pair(one, a, two, b, reach, (x, y, nx, ny, gap, f, round) => hit(x, y, nx, ny, gap, name + f, round))) {
      pair(two, b, one, a, reach, (x, y, nx, ny, gap, f, round) => hit(x, y, -nx, -ny, gap, name + f, round));
    }
  }));
}

/** Is a point inside a body? */
export function holds(body, x, y, slack = 0) {
  return body.parts.some(part => {
    if (part.kind === 'disc') return hypot(x - part.wx, y - part.wy) <= part.r + slack;
    if (part.kind === 'half') return (x - body.x) * part.wnx + (y - body.y) * part.wny <= slack;
    if (part.kind === 'arc') return abs(hypot(x - part.wx, y - part.wy) - part.r) <= slack && within(part, atan2(y - part.wy, x - part.wx));
    for (let i = 0; i < part.wp.length; i += 2) {
      if ((x - part.wp[i]) * part.wn[i] + (y - part.wp[i + 1]) * part.wn[i + 1] > slack) return false;
    }
    return true;
  });
}

// What of a part lies below the height `level`: its area, the moments of that area and the width of the cut.
function partBelow(part, level, out) {
  if (part.y0 >= level) return;
  if (part.kind === 'disc') {
    const h = min(1, max(-1, (level - part.wy) / part.r)), root = sqrt(max(0, 1 - h * h));
    const area = part.r ** 2 * (Math.asin(h) + h * root + PI / 2);
    out.area += area;
    out.mx += area * part.wx;
    out.my += area * part.wy - 2 / 3 * part.r ** 3 * root ** 3;
    out.width += 2 * part.r * root;
    return;
  }
  if (part.kind !== 'poly' || part.wp.length < 6) return;
  const clipped = [], { wp } = part, cuts = [];
  for (let i = 0; i < wp.length; i += 2) {
    const j = (i + 2) % wp.length, ya = wp[i + 1], yb = wp[j + 1];
    if (ya < level) clipped.push(wp[i], ya);
    if (ya < level !== yb < level) {
      const x = wp[i] + (level - ya) / (yb - ya) * (wp[j] - wp[i]);
      clipped.push(x, level);
      cuts.push(x);
    }
  }
  if (clipped.length < 6) return;
  const m = polygonMoments(clipped);
  if (!(m.area > 0)) return;
  out.area += m.area;
  out.mx += m.area * m.x;
  out.my += m.area * m.y;
  if (cuts.length === 2) out.width += abs(cuts[0] - cuts[1]);
}

/** The part of a placed body below a level surface: area in m², its centroid and the width at the surface. */
export function submergedPart(body, level) {
  const out = { area: 0, mx: 0, my: 0, width: 0 };
  for (const part of body.parts) partBelow(part, level, out);
  return { area: out.area, x: out.area ? out.mx / out.area : body.x, y: out.area ? out.my / out.area : body.y, width: out.width };
}
