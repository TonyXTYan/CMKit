// Rays of light through solid shapes: Snell's law at each surface, and Fresnel's for how much goes each way.
// Lengths in metres, angles anticlockwise. A shape is a body of the planar world, or anything with placed parts. See docs/light-rays.md.
const { abs, atan2, cos, hypot, max, min, sin, sqrt } = Math;

/**
 * What a ray does at the border between two clear materials. `inside` is the cosine of the angle to the normal.
 * Gives the cosine beyond the border, or null where all of the light turns back, and the reflected share of unpolarised light.
 */
export function refract(n1, n2, inside) {
  if (!(n1 > 0 && n2 > 0) || !(inside >= 0 && inside <= 1)) throw new RangeError('Expected positive indices and a cosine from 0 to 1');
  const across = n1 / n2 * sqrt(max(0, 1 - inside * inside));
  if (across >= 1) return { beyond: null, reflected: 1 };
  const beyond = sqrt(1 - across * across);
  const s = (n1 * inside - n2 * beyond) / (n1 * inside + n2 * beyond), p = (n1 * beyond - n2 * inside) / (n1 * beyond + n2 * inside);
  return { beyond, reflected: (s * s + p * p) / 2 };
}

/**
 * The index at a wavelength in nanometres, from the index at 589.3 nm and the Abbe number V = (n_D − 1)/(n_F − n_C), with
 * Cauchy's n = A + B/λ². An infinite V, the default, means no colours.
 */
export function indexAt(n, abbe, nanometres) {
  if (!(abbe < Infinity)) return n;
  const B = (n - 1) / abbe / (486.1 ** -2 - 656.3 ** -2);
  return n + B * (nanometres ** -2 - 589.3 ** -2);
}

// First surface ahead of (x, y) in the direction (u, v): { t, nx, ny, shape } with the normal out of the shape.
function next(x, y, u, v, shapes, least) {
  let hit = null;
  const offer = (t, nx, ny, shape) => { if (t > least && (!hit || t < hit.t)) hit = { t, nx, ny, shape }; };
  for (const shape of shapes) for (const part of shape.parts) {
    if (part.kind === 'disc') {
      const dx = x - part.wx, dy = y - part.wy, b = dx * u + dy * v, miss = dx * v - dy * u, rest = part.r * part.r - miss * miss;
      if (rest <= 0) continue;
      const half = sqrt(rest);
      for (const t of [-b - half, -b + half]) offer(t, (dx + t * u) / part.r, (dy + t * v) / part.r, shape);
    } else if (part.kind === 'poly') {
      const { wp, wn } = part;
      for (let i = 0; i < wp.length; i += 2) {
        const j = (i + 2) % wp.length, ex = wp[j] - wp[i], ey = wp[j + 1] - wp[i + 1], cross = u * ey - v * ex;
        if (abs(cross) < 1e-14) continue;
        const dx = wp[i] - x, dy = wp[i + 1] - y, t = (dx * ey - dy * ex) / cross, s = (dx * v - dy * u) / cross;
        if (s >= 0 && s <= 1) offer(t, wn[i], wn[i + 1], shape);
      }
    } else if (part.kind === 'half') {
      const speed = u * part.wnx + v * part.wny;
      if (abs(speed) > 1e-14) offer(((shape.x - x) * part.wnx + (shape.y - y) * part.wny) / speed, part.wnx, part.wny, shape);
    }
  }
  return hit;
}
const holds = (shape, x, y) => shape.parts.some(part => part.kind === 'disc' ? hypot(x - part.wx, y - part.wy) < part.r
  : part.kind === 'half' ? (x - shape.x) * part.wnx + (y - shape.y) * part.wny < 0
    : part.kind === 'poly' && part.wp.every((_, i) => i % 2 || (x - part.wp[i]) * part.wn[i] + (y - part.wp[i + 1]) * part.wn[i + 1] < 0));

/**
 * Follows a beam and what it splits into. `shapes` are the bodies in its way, and matter(shape) says what each is made of:
 * { n, abbe } for something clear, { mirror: true }, or null for something that stops light. `air` is the index outside.
 * Gives the straight pieces { x0, y0, x1, y1, power }, with the power of the whole beam as 1. A piece that leaves is `range` long.
 */
export function traceRay({ x, y, angle, nanometres = 589.3, power = 1 }, shapes, matter, { air = 1, range = 100, faintest = 0.004, most = 400 } = {}) {
  const pieces = [], index = shape => { const it = matter(shape); return it?.n ? indexAt(it.n, it.abbe ?? Infinity, nanometres) : null; };
  // Where clear things overlap, the last one counts, as for paper laid over paper.
  const at = (px, py) => { const shape = shapes.findLast(it => index(it) !== null && holds(it, px, py)); return shape ? index(shape) : air; };
  const queue = [{ x, y, u: cos(angle), v: sin(angle), power, bends: 0 }];
  while (queue.length && pieces.length < most) {
    const ray = queue.shift(), { u, v } = ray, hit = next(ray.x, ray.y, u, v, shapes, 1e-9), t = min(hit?.t ?? range, range);
    const x1 = ray.x + t * u, y1 = ray.y + t * v;
    pieces.push({ x0: ray.x, y0: ray.y, x1, y1, power: ray.power, ends: hit && hit.t <= range ? hit.shape : null, bends: ray.bends });
    if (!hit || hit.t > range) continue;
    const it = matter(hit.shape), side = u * hit.nx + v * hit.ny > 0 ? 1 : -1, nx = side * hit.nx, ny = side * hit.ny, inside = min(1, u * nx + v * ny);
    const back = share => queue.push({ x: x1, y: y1, u: u - 2 * inside * nx, v: v - 2 * inside * ny, power: share, bends: ray.bends + 1 });
    if (it?.mirror) { back(ray.power); continue; }
    if (!it?.n) continue;
    const e = 1e-7, n1 = at(x1 - e * nx, y1 - e * ny), n2 = at(x1 + e * nx, y1 + e * ny);
    if (n1 === n2) { queue.push({ x: x1, y: y1, u, v, power: ray.power, bends: ray.bends }); continue; }
    const { beyond, reflected } = refract(n1, n2, inside);
    if (ray.power * reflected > faintest) back(ray.power * reflected);
    if (beyond !== null && ray.power * (1 - reflected) > faintest) {
      const k = n1 / n2, tx = k * u + (beyond - k * inside) * nx, ty = k * v + (beyond - k * inside) * ny, size = hypot(tx, ty);
      queue.push({ x: x1, y: y1, u: tx / size, v: ty / size, power: ray.power * (1 - reflected), bends: ray.bends + 1 });
    }
  }
  return pieces;
}

/** The direction of a piece, anticlockwise from the x axis. */
export const wayOfPiece = ({ x0, y0, x1, y1 }) => atan2(y1 - y0, x1 - x0);
