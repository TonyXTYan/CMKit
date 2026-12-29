// Relative motion of two point masses. State [x, y, vx, vy] in m and m/s,
// gravitational parameter mu = G(m1 + m2) in m³/s². See docs/orbit.md.
function finite(value) {
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite number');
  return value;
}

function positive(value) {
  if (finite(value) <= 0) throw new RangeError('Expected a positive number');
  return value;
}

function check(state, mu) {
  positive(mu);
  if ((!Array.isArray(state) && !ArrayBuffer.isView(state)) || state.length !== 4) {
    throw new RangeError('Expected [x, y, vx, vy]');
  }
  for (const value of state) finite(value);
  return positive(Math.hypot(state[0], state[1]));
}

export function circularSpeed(radius, mu) {
  return positive(Math.sqrt(positive(mu)) / Math.sqrt(positive(radius)));
}

export function escapeSpeed(radius, mu) {
  return finite(Math.SQRT2 * circularSpeed(radius, mu));
}

/** Energy and signed angular momentum per unit reduced mass, eccentricity and orbit type. */
export function orbitInvariants(state, mu) {
  const r = check(state, mu);
  const [x, y, vx, vy] = state;
  const binding = positive(mu / r);
  const energy = finite(vx / 2 * vx + vy / 2 * vy - binding);
  const h = finite(x * vy - y * vx);
  // The eccentricity vector avoids loss of precision near a circle.
  const e = finite(Math.hypot(vy * (h / mu) - x / r, -vx * (h / mu) - y / r));
  const tol = 64 * Number.EPSILON;
  let kind;
  if (h === 0) kind = 'radial';
  else if (e <= tol) kind = 'circular';
  else if (Math.abs(energy) <= tol * binding) kind = 'parabolic';
  else kind = energy < 0 ? 'elliptic' : 'hyperbolic';
  return { energy, angularMomentum: h, eccentricity: e, kind };
}

/** One velocity Verlet step of dt seconds, returning a fresh state. */
export function orbitStep(state, dt, mu) {
  const r = check(state, mu);
  finite(dt);
  const [x, y, vx, vy] = state;
  if (dt === 0) return [...state];
  const kick = dt / 2 * positive(mu / r / r);
  const u = vx - kick * (x / r), v = vy - kick * (y / r);
  const X = x + dt * u, Y = y + dt * v;
  const R = positive(Math.hypot(X, Y));
  if (x * vy === y * vx && (x / r) * X + (y / r) * Y <= 0) {
    throw new RangeError('A radial step crosses the origin');
  }
  const finalKick = dt / 2 * positive(mu / R / R);
  return [X, Y, finite(u - finalKick * (X / R)), finite(v - finalKick * (Y / R))];
}
