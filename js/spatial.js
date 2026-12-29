// Spatial force evaluation and a direct fourth-order gravitational predictor-corrector.
import { gravity } from './forces.js';
import { pairForces } from './nbody.js';

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function rows(q, n = q?.length, d = q?.[0]?.length) {
  if (!Array.isArray(q) || q.length !== n || !n || ![1, 2, 3].includes(d)) {
    throw new RangeError('Expected one to three coordinates per body');
  }
  return Array.from(q, row => {
    if (!(Array.isArray(row) || row instanceof Float64Array) || row.length !== d) {
      throw new RangeError('Inconsistent dimensions');
    }
    return Array.from(row, finite);
  });
}

function check(m, q, G, eps) {
  if (!(Array.isArray(m) || m instanceof Float64Array) || m.length !== q.length ||
      Array.from(m).some(x => finite(x) <= 0) || finite(G) <= 0 || finite(eps) < 0) {
    throw new RangeError('Expected positive masses and G and non-negative softening');
  }
}

const difference = (a, b) => a.map((x, k) => finite(x - b[k]));

function build(m, q, ids, depth = 0) {
  const lo = q[ids[0]].slice(), hi = lo.slice();
  for (const i of ids) q[i].forEach((x, k) => {
    lo[k] = Math.min(lo[k], x);
    hi[k] = Math.max(hi[k], x);
  });
  const width = Math.max(...difference(hi, lo));
  if (width === 0 || depth === 64) return { ids };
  const mid = lo.map((x, k) => x + (hi[k] - x)/2);
  const bins = new Map();
  for (const i of ids) {
    const code = q[i].reduce((c, x, k) => x < mid[k] ? c : c | (1 << k), 0);
    if (!bins.has(code)) bins.set(code, []);
    bins.get(code).push(i);
  }
  if (bins.size === 1) return { ids }; // No representable split.
  const mass = finite(ids.reduce((a, i) => a + m[i], 0));
  const centre = lo.map((_, k) => finite(ids.reduce((a, i) => a + (m[i]/mass)*q[i][k], 0)));
  const children = Array.from(bins.values(), group => build(m, q, group, depth+1));
  return { lo, hi, width, mass, centre, children };
}

/** Monopole forces, with the direct sum at theta = 0. No containing node is accepted. */
export function barnesHutForces(m, q, G, softening = 0, theta = 0.5) {
  q = rows(q);
  check(m, q, G, softening);
  if (finite(theta) < 0) throw new RangeError('Expected non-negative opening angle');
  if (theta === 0) {
    return pairForces(q, null, (i, j, dr) => gravity(dr, G, m[i], m[j], softening).force);
  }
  const root = build(m, q, q.map((_, i) => i));
  return q.map((x, i) => {
    const force = x.map(() => 0);
    function add(dr, mass) {
      const f = gravity(dr, G, m[i], mass, softening).force;
      f.forEach((v, k) => { force[k] = finite(force[k] + v); });
    }
    function visit(node) {
      if (node.ids) {
        for (const j of node.ids) if (j !== i) add(difference(q[j], x), m[j]);
        return;
      }
      const inside = x.every((a, k) => node.lo[k] <= a && a <= node.hi[k]);
      const dr = difference(node.centre, x);
      if (!inside && node.width < theta * Math.hypot(...dr)) add(dr, node.mass);
      else node.children.forEach(visit);
    }
    visit(root);
    return force;
  });
}

/** Unique i < j edges within the inclusive cutoff, suitable for pairForces. */
export function cutoffPairs(q, cutoff) {
  q = rows(q);
  if (finite(cutoff) <= 0) throw new RangeError('Expected a positive cutoff');
  const grid = new Map(), pairs = [];
  const offsets = q[0].reduce(list => list.flatMap(a => [-1, 0, 1].map(t => [...a, t])), [[]]);
  q.forEach((x, j) => {
    // Cells have twice the cutoff width to leave room for rounding at a boundary.
    const cell = x.map(a => Math.floor(a/cutoff/2));
    if (cell.some(a => Math.abs(a) >= 2**51)) throw new RangeError('Re-centre coordinates before binning');
    for (const delta of offsets) {
      const key = cell.map((a, k) => a + delta[k]).join(',');
      for (const i of grid.get(key) ?? []) {
        if (Math.hypot(...difference(x, q[i])) <= cutoff) pairs.push([i, j]);
      }
    }
    const key = cell.join(',');
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(j);
  });
  return pairs.sort(([i, j], [a, b]) => i - a || j - b);
}

// Acceleration and its time derivative (jerk) from the same softened potential.
function rates(m, q, v, G, eps) {
  const a = q.map(row => row.map(() => 0)), jerk = a.map(row => row.slice());
  for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
    const dr = difference(q[j], q[i]), dv = difference(v[j], v[i]);
    const r = finite(Math.hypot(...dr, eps));
    if (!r) throw new RangeError('Unsoftened coincidence');
    const u = dr.map(x => x/r), slope = 3*u.reduce((sum, x, k) => sum + x*dv[k], 0);
    for (const [body, scale] of [[i, m[j]], [j, -m[i]]]) {
      const g = G/r*scale/r;
      u.forEach((x, k) => {
        a[body][k] = finite(a[body][k] + g*x);
        jerk[body][k] = finite(jerk[body][k] + g*((dv[k] - x*slope)/r));
      });
    }
  }
  return [a, jerk];
}

/** Direct gravitational Hermite step, one prediction and one correction. */
export function gravityHermiteStep(m, q, v, dt, G, softening = 0) {
  q = rows(q);
  v = rows(v, q.length, q[0].length);
  check(m, q, G, softening);
  if (finite(dt) === 0) return { q, v };
  const map = f => q.map((row, i) => row.map((_, k) => finite(f(i, k))));
  const [a, j] = rates(m, q, v, G, softening);
  const qp = map((i,k) => q[i][k] + dt*(v[i][k] + dt*(a[i][k]/2 + dt*j[i][k]/6)));
  const vp = map((i,k) => v[i][k] + dt*(a[i][k] + dt*j[i][k]/2));
  const [b, l] = rates(m, qp, vp, G, softening);
  const next = map((i,k) => v[i][k] + dt*((a[i][k]+b[i][k])/2 + dt*(j[i][k]-l[i][k])/12));
  return {
    q: map((i,k) => q[i][k] + dt*((v[i][k]+next[i][k])/2 + dt*(a[i][k]-b[i][k])/12)),
    v: next,
  };
}
