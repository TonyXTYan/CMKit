// For dr = q[j] − q[i], the force on i is U′(r) dr/r.
// A pair contributes its potential once. See docs/forces.md.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function positive(x) {
  if (finite(x) <= 0) throw new RangeError('Expected a positive number');
  return x;
}

function nonnegative(x) {
  if (finite(x) < 0) throw new RangeError('Expected a non-negative number');
  return x;
}

function vector(x, n = x?.length) {
  if (!(Array.isArray(x) || x instanceof Float64Array) || !n || x.length !== n) {
    throw new RangeError('Expected non-empty vectors of equal dimension');
  }
  return Array.from(x, finite);
}

const norm = x => finite(x.reduce((a, b) => Math.hypot(a, b), 0));
const scale = (x, a) => x.map(u => finite(u * a));

function radial(x, r, slope, energy) {
  finite(slope);
  finite(energy);
  if (r === 0 && slope !== 0) throw new RangeError('Undefined force direction at coincidence');
  return { force: r === 0 ? x.map(() => 0) : x.map(u => finite((u / r) * slope)), energy };
}

/** Newtonian attraction, optionally with Plummer softening length eps. */
export function gravity(dr, G, mi, mj, eps = 0) {
  const x = vector(dr), r = positive(Math.hypot(norm(x), nonnegative(eps)));
  const energy = -(positive(G) / r) * positive(mi) * positive(mj);
  return radial(x, r, -energy / r, energy);
}

/** Electrostatic force, with signed charges and positive Coulomb constant. */
export function coulomb(dr, k, qi, qj) {
  const x = vector(dr), r = positive(norm(x));
  const energy = positive(k) * finite(qi) * finite(qj) / r;
  return radial(x, r, -energy / r, energy);
}

/** Linear and cubic tension at extension r − rest. */
export function spring(dr, k, rest = 0, cubic = 0) {
  const x = vector(dr), r = norm(x), d = r - nonnegative(rest);
  const extra = nonnegative(cubic) * d * d;
  return radial(x, r, (positive(k) + extra) * d, (k / 2 + extra / 4) * d * d);
}

export function lennardJones(dr, epsilon, sigma) {
  const x = vector(dr), r = positive(norm(x));
  const z = (positive(sigma) / r) ** 6, c = 4 * positive(epsilon) * z;
  return radial(x, r, 6 * c * (1 - 2 * z) / r, c * (z - 1));
}

/** Morse potential with zero at infinite separation. */
export function morse(dr, depth, width, rest) {
  const x = vector(dr), r = positive(norm(x));
  const z = Math.exp(-positive(width) * (r - positive(rest)));
  const c = positive(depth) * z;
  return radial(x, r, 2 * width * c * (1 - z), c * (z - 2));
}

export function uniformForce(mass, acceleration) {
  return scale(vector(acceleration), positive(mass));
}

/** v is the velocity relative to the medium. */
export function drag(v, linear, quadratic = 0) {
  const x = vector(v);
  return scale(x, -nonnegative(linear) - nonnegative(quadratic) * norm(x));
}

/** Three-dimensional Lorentz force q(E + v × B). */
export function lorentz(v, charge, electric, magnetic) {
  const [a, b, c] = vector(v, 3), [x, y, z] = vector(electric, 3), [u, w, s] = vector(magnetic, 3);
  return scale([x + b*s - c*w, y + c*u - a*s, z + a*w - b*u], finite(charge));
}
