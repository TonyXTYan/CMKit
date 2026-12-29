// n equal masses (kg) joined by n+1 equal springs (N/m) between fixed walls.
// Displacements in m and velocities in m/s increase rightwards. See docs/chain.md.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function positive(x) {
  if (finite(x) <= 0) throw new RangeError('Expected a positive number');
  return x;
}

function check(n, mass, spring) {
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new RangeError('Expected 1 to 10000 masses');
  positive(mass);
  positive(spring);
}

function shape(n, j) {
  const span = n + 1, scale = Math.sqrt(2 / span);
  return Array.from({ length: n }, (_, i) => {
    // Reduce in integer half-turns to keep nodes exact and mirror pairs symmetric.
    const index = (i + 1) * j % (2 * span);
    const r = index % span;
    if (r === 0) return 0;
    const value = scale * Math.sin(Math.PI * Math.min(r, span - r) / span);
    return index < span ? value : -value;
  });
}

/** Angular frequency (rad/s) and unit Euclidean mode shape, numbered j = 1 to n. */
export function chainMode(n, j, mass, spring) {
  check(n, mass, spring);
  if (!Number.isInteger(j) || j < 1 || j > n) throw new RangeError('Expected a mode from 1 to n');
  const factor = 2 * Math.sin(Math.PI * j / (2 * (n + 1)));
  const omega = positive(factor * Math.sqrt(spring) / Math.sqrt(mass));
  return { omega, shape: shape(n, j) };
}

function vector(values) {
  return Array.isArray(values) || values instanceof Float64Array;
}

/** Project onto all modes in increasing frequency order, returning energies in joules. */
export function chainProjection(x, v, mass, spring) {
  if (!vector(x) || !vector(v) || x.length !== v.length) throw new RangeError('Expected equal length vectors');
  const n = x.length;
  check(n, mass, spring);
  for (let i = 0; i < n; i++) {
    finite(x[i]);
    finite(v[i]);
  }
  const root = Math.sqrt(mass);
  return Array.from({ length: n }, (_, j) => {
    const { omega, shape: a } = chainMode(n, j + 1, mass, spring);
    const dot = z => finite(a.reduce((sum, w, i) => sum + w * z[i], 0));
    const q = dot(x), u = dot(v);
    const p = root * u, r = root * omega * q;
    const energy = finite(p / 2 * p + r / 2 * r);
    return { omega, q, u, energy };
  });
}

/** Propagate the initial displacements and velocities for t seconds by superposition. */
export function chainMotion(x, v, t, mass, spring) {
  finite(t);
  const modes = chainProjection(x, v, mass, spring);
  // A trip through the basis can lose a small component at zero elapsed time.
  if (t === 0) return { x: [...x], v: [...v] };
  const n = x.length, positions = Array(n).fill(0), speeds = Array(n).fill(0);
  modes.forEach(({ omega, q, u }, j) => {
    const a = shape(n, j + 1);
    const phase = finite(omega * t), c = Math.cos(phase), s = Math.sin(phase);
    const position = q * c + u * (s / omega);
    const speed = u * c - q * (omega * s);
    for (let i = 0; i < n; i++) {
      positions[i] += a[i] * position;
      speeds[i] += a[i] * speed;
    }
  });
  return { x: positions.map(finite), v: speeds.map(finite) };
}
