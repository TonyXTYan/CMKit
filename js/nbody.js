// Point masses in any Euclidean dimension. Each body occupies one row of q and v.
// Forces are in newtons. See docs/nbody.md for callback signatures and units.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function vector(row, d) {
  if ((!Array.isArray(row) && !(row instanceof Float64Array)) || !d || row.length !== d) {
    throw new RangeError('Expected a vector of the specified dimension');
  }
  return Array.from(row, finite);
}

function matrix(rows, n, d) {
  if (!Array.isArray(rows) || !n || rows.length !== n) throw new RangeError('Expected one row per body');
  return Array.from(rows, row => vector(row, d));
}

function system(m, q, v) {
  const n = q?.length, d = q?.[0]?.length;
  const masses = vector(m, n);
  if (masses.some(x => x <= 0)) throw new RangeError('Masses must be positive');
  return { masses, q: matrix(q, n, d), v: matrix(v, n, d) };
}

/**
 * Sum equal and opposite forces. pair(i, j, dr, dv) returns the force on i,
 * with dr = q[j] − q[i] and dv = v[j] − v[i] (null when v is null).
 * Supply edges to visit a sparse set of pairs in the given order.
 */
export function pairForces(q, v, pair, edges = null) {
  const n = q?.length, d = q?.[0]?.length;
  const positions = matrix(q, n, d);
  const velocities = v === null ? null : matrix(v, n, d);
  if (typeof pair !== 'function') throw new TypeError('Expected a pair force function');
  const forces = Array.from({ length: n }, () => Array(d).fill(0));
  function addPair(i, j) {
    const difference = rows => rows[j].map((x, k) => finite(x - rows[i][k]));
    const f = vector(pair(i, j, difference(positions), velocities && difference(velocities)), d);
    for (let k = 0; k < d; k++) {
      forces[i][k] = finite(forces[i][k] + f[k]);
      forces[j][k] = finite(forces[j][k] - f[k]);
    }
  }
  if (edges === null) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) addPair(i, j);
  } else {
    const seen = new Set();
    for (const edge of edges) {
      if (!Array.isArray(edge) || edge.length !== 2) throw new RangeError('Expected an edge [i, j]');
      const [i, j] = edge;
      if (![i, j].every(x => Number.isInteger(x) && x >= 0 && x < n) || i === j) {
        throw new RangeError('Expected two distinct body indices');
      }
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      if (seen.has(key)) throw new RangeError('Repeated undirected edge');
      seen.add(key);
      addPair(i, j);
    }
  }
  return forces;
}

const copy = rows => rows.map(row => row.slice());
const combine = (a, h, b) => a.map((row, i) => row.map((x, k) => finite(x + h * b[i][k])));

function acceleration(masses, forces, d) {
  return matrix(forces, masses.length, d).map((row, i) => row.map(x => finite(x / masses[i])));
}

function derivative(m, q, v, t, force) {
  const f = force(finite(t), copy(q), copy(v));
  return { q: v, v: acceleration(m, f, q[0].length) };
}

/** Return {q: dq/dt, v: dv/dt} for an external solver, using force(t, q, v). */
export function nbodyDerivative(m, q, v, t, force) {
  const s = system(m, q, v);
  return derivative(s.masses, s.q, s.v, t, force);
}

/** Classical fourth-order Runge–Kutta for an arbitrary force(t, q, v). */
export function nbodyRK4(m, q, v, t, dt, force) {
  const s = system(m, q, v);
  if (typeof force !== 'function') throw new TypeError('Expected a force function');
  finite(t);
  if (finite(dt) === 0) return { q: s.q, v: s.v };
  const mid = t + dt / 2, end = finite(t + dt);
  if (mid === t || mid === end) throw new RangeError('Time step is too small to resolve its midpoint');
  const stage = (k, h) => derivative(s.masses, combine(s.q, h, k.q), combine(s.v, h, k.v), t + h, force);
  const a = derivative(s.masses, s.q, s.v, t, force);
  const b = stage(a, dt / 2), c = stage(b, dt / 2), d = stage(c, dt);
  const advance = key => s[key].map((row, i) => row.map((x, j) =>
    finite(x + dt * (a[key][i][j] / 6 + b[key][i][j] / 3 + c[key][i][j] / 3 + d[key][i][j] / 6))));
  return { q: advance('q'), v: advance('v') };
}

/** Velocity Verlet for position-only force(q), evaluated before and after the drift. */
export function nbodyVerlet(m, q, v, dt, force) {
  const s = system(m, q, v);
  if (typeof force !== 'function') throw new TypeError('Expected a force function');
  if (dt === 0) return { q: s.q, v: s.v };
  const half = finite(dt) / 2;
  const accel = x => acceleration(s.masses, force(copy(x)), s.q[0].length);
  const mid = combine(s.v, half, accel(s.q));
  const next = combine(s.q, dt, mid);
  return { q: next, v: combine(mid, half, accel(next)) };
}

/** Kinetic energy, centre of mass, momentum and angular momentum about the origin. */
export function nbodyTotals(m, q, v) {
  const s = system(m, q, v);
  const d = s.q[0].length;
  const scale = s.masses.reduce((a, b) => Math.max(a, b));
  const weight = s.masses.reduce((sum, x) => sum + x / scale, 0);
  let kinetic = 0;
  const centre = Array(d).fill(0), momentum = Array(d).fill(0);
  const angular = Array.from({ length: d }, () => Array(d).fill(0));
  s.masses.forEach((mass, i) => {
    const p = s.v[i].map(x => finite(mass * x));
    const fraction = (mass / scale) / weight;
    for (let a = 0; a < d; a++) {
      kinetic = finite(kinetic + p[a] * (s.v[i][a] / 2));
      centre[a] = finite(centre[a] + fraction * s.q[i][a]);
      momentum[a] = finite(momentum[a] + p[a]);
      for (let b = a + 1; b < d; b++) {
        angular[a][b] = finite(angular[a][b] + (s.q[i][a] * p[b] - s.q[i][b] * p[a]));
        angular[b][a] = -angular[a][b];
      }
    }
  });
  return { kinetic, centre, momentum, angular };
}
