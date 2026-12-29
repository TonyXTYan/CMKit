// Fixed distances in Cartesian coordinates, one body per row. See docs/constraints.md.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function rows(x, n, d) {
  if (!Array.isArray(x) || !n || !d || x.length !== n) throw new RangeError('Expected a nonempty matrix');
  return Array.from(x, row => {
    if (!(Array.isArray(row) || row instanceof Float64Array) || row.length !== d) {
      throw new RangeError('Expected a common spatial dimension');
    }
    return Array.from(row, finite);
  });
}

const dot = (a, b) => finite(a.reduce((sum, x, k) => sum + x*b[k], 0));
const direction = (q, i, j, l) => q[i].map((x, k) => finite((x - q[j][k]) / l));
const shift = (q, h, v) => q.map((row, i) => row.map((x, k) => finite(x + h*v[i][k])));

function prepare(m, q, bonds) {
  if (!(Array.isArray(m) || m instanceof Float64Array) || !Array.from(m).every(x => finite(x) > 0)) {
    throw new RangeError('Expected positive masses');
  }
  if (!Array.isArray(bonds)) throw new RangeError('Expected a list of bonds');
  const seen = new Set();
  return Array.from(bonds, edge => {
    if (!Array.isArray(edge) || edge.length !== 3) throw new RangeError('Expected [i,j,length]');
    const [i, j, l] = edge;
    const key = i < j ? `${i},${j}` : `${j},${i}`;
    if (![i,j].every(x => Number.isInteger(x) && x >= 0 && x < m.length) ||
        i === j || seen.has(key) || finite(l) <= 0) throw new RangeError('Invalid or duplicate bond');
    seen.add(key);
    const d = direction(q, i, j, l);
    if (Math.abs(dot(d, d) - 1) > 1e-10) throw new RangeError('Initial bond length violated');
    const scale = Math.max(m[i], m[j]), sum = m[i]/scale + m[j]/scale;
    return { i, j, l, d, a: (m[j]/scale)/sum, b: (m[i]/scale)/sum };
  });
}

// Gauss–Seidel sweeps. Use old directions for position corrections and new ones for velocities.
function project(x, links, velocity, checkOnly = false) {
  for (let sweep = 0; sweep < 128; sweep++) {
    let done = true;
    for (const { i, j, l, d, a, b } of links) {
      const r = direction(x, i, j, velocity ? 1 : l);
      const along = dot(r, d);
      if (!velocity && along <= 1e-12) throw new RangeError('Bond rotated too far. Reduce the step');
      const err = velocity ? -along : 1 - dot(r, r);
      const scale = velocity ? r.reduce((s, y) => Math.max(s, Math.abs(y)), 1) : 1;
      if (Math.abs(err) <= (checkOnly ? 1e-10 : 1e-12) * scale) continue;
      if (checkOnly) throw new RangeError('Initial velocities must be tangent to the bonds');
      done = false;
      const factor = velocity ? err / dot(d, d) : l * err / (2 * along);
      for (let k = 0; k < d.length; k++) {
        const delta = factor * d[k];
        x[i][k] = finite(x[i][k] + a*delta);
        x[j][k] = finite(x[j][k] - b*delta);
      }
    }
    if (done) return x;
  }
  throw new RangeError('Constraint projection did not converge');
}

/** Correct trial positions along mass-weighted bond directions at q. */
export function shake(m, q, trial, bonds) {
  const n = m.length, d = q?.[0]?.length;
  const links = prepare(m, rows(q, n, d), bonds);
  return project(rows(trial, n, d), links, false);
}

/** Position and velocity constrained Verlet step, with position-only force(q). */
export function rattle(m, q, v, h, force, bonds) {
  const n = m.length, d = q?.[0]?.length;
  q = rows(q, n, d);
  v = rows(v, n, d);
  const links = prepare(m, q, bonds);
  project(v, links, true, true);
  if (finite(h) === 0) return { q, v };
  const accel = x => rows(force(x.map(r => r.slice())), n, d).map((r, i) => r.map(y => finite(y/m[i])));
  const mid = shift(v, h/2, accel(q));
  const trial = shift(q, h, mid);
  const next = project(rows(trial, n, d), links, false);
  const corrected = mid.map((r, i) => r.map((x, k) => finite(x + (next[i][k] - trial[i][k])/h)));
  const end = shift(corrected, h/2, accel(next));
  return { q: next, v: project(end, prepare(m, next, bonds), true) };
}
