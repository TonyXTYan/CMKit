// Local equations for smooth scalar L(t,q,v) or H(t,q,p). See docs/mechanics.md.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function vector(x, n = x?.length) {
  if (!(Array.isArray(x) || x instanceof Float64Array) || !n || x.length !== n) {
    throw new RangeError('Expected nonempty vectors of equal length');
  }
  return Array.from(x, finite);
}

// Fourth-order central differences in coordinates (t,q,u). Indices start at t = 0.
function partials(f, t, q, u) {
  const n = q.length;
  const point = [finite(t), ...q, ...u];
  // Elapsed time only adds up, so its step stays put until |t| nears 2^20 and spacing matters.
  const step = (i, scale) => scale * Math.max(1, Math.abs(point[i]) / (i ? 1 : 2 ** 20));
  const at = (i, h, j, k) => {
    const x = point.slice();
    if (i !== undefined) x[i] = finite(x[i] + h);
    if (j !== undefined) x[j] = finite(x[j] + k);
    return finite(f(x[0], x.slice(1, n + 1), x.slice(n + 1)));
  };
  const value = at();
  function first(i) {
    const h = step(i, 2 ** -11);
    const delta = s => at(i, s) - at(i, -s);
    return finite((8 * delta(h) - delta(2*h)) / (12*h));
  }
  function second(i, j) {
    const h = step(i, 2 ** -9), k = step(j, 2 ** -9);
    if (i === j) {
      const delta = s => (at(i, s) - value) + (at(i, -s) - value);
      return finite((16 * delta(h) - delta(2*h)) / finite(12*h*h));
    }
    const cross = (s, r) => (at(i, s, j, r) - at(i, -s, j, r))
                           - (at(i, s, j, -r) - at(i, -s, j, -r));
    return finite((16 * cross(h, k) - cross(2*h, 2*k)) / finite(48*h*k));
  }
  return { value, first, second };
}

// Gaussian elimination with partial pivoting. Reject poorly resolved velocity Hessians.
function solve(a, b) {
  const n = a.length, x = b.slice();
  const threshold = 1e-9 * a.reduce((s, row) => row.reduce((v, y) => Math.max(v, Math.abs(y)), s), 1);
  const m = a.map(row => row.slice());
  for (let i = 0; i < n; i++) {
    let k = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[k][i])) k = j;
    if (Math.abs(m[k][i]) <= threshold) throw new RangeError('Singular or poorly scaled system');
    [m[k], m[i]] = [m[i], m[k]];
    [x[k], x[i]] = [x[i], x[k]];
    for (let j = i + 1; j < n; j++) {
      const r = m[j][i] / m[i][i];
      for (let l = i + 1; l < n; l++) m[j][l] = finite(m[j][l] - r * m[i][l]);
      x[j] = finite(x[j] - r * x[i]);
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) x[i] -= m[i][j] * x[j];
    x[i] = finite(x[i] / m[i][i]);
  }
  return x;
}

/** Solve L_vv a = L_q + Q − L_vt − L_vq v for the generalised acceleration. */
export function eulerLagrange(L, t, q, v, Q = null) {
  q = vector(q);
  const n = q.length;
  v = vector(v, n);
  const force = Q === null ? q.map(() => 0) : vector(Q, n);
  const { first, second } = partials(L, t, q, v);
  const mass = q.map((_, i) => q.map((_, j) => second(n+i+1, n+j+1)));
  const rhs = v.map((_, i) => finite(first(i+1) + force[i] - second(n+i+1, 0)
    - v.reduce((sum, x, j) => sum + second(n+i+1, j+1) * x, 0)));
  return { mass, rhs, acceleration: solve(mass, rhs) };
}

/** Canonical Hamiltonian vector field {q: H_p, p: −H_q}. */
export function hamiltonianField(H, t, q, p) {
  q = vector(q);
  const { first } = partials(H, t, q, vector(p, q.length));
  return { q: q.map((_, i) => first(q.length+i+1)), p: q.map((_, i) => -first(i+1)) };
}

// With s = h/2, invert p = L_v − s L_q at (t+s,q+s v,v).
// s = 0 gives the continuous Legendre transform.
function invert(L, t, q, p, s, v) {
  const n = q.length;
  const tolerance = 1e-10 * p.reduce((m, x) => Math.max(m, Math.abs(x)), 1);
  for (let iter = 0; iter < 20; iter++) {
    const x = q.map((y, i) => finite(y + s*v[i]));
    const { value, first, second } = partials(L, t+s, x, v);
    const grad = q.map((_, i) => s === 0 ? 0 : first(i+1));
    const residual = p.map((y, i) => finite(y + s*grad[i] - first(n+i+1)));
    const jac = q.map((_, i) => q.map((_, j) => {
      const a = i + 1, b = j + 1, mass = second(n+a, n+b);
      return s === 0 ? mass : finite(mass + s*(second(n+a,b) - second(a,n+b)) - s*s*second(a,b));
    }));
    const step = solve(jac, residual);
    if (residual.every(y => Math.abs(y) <= tolerance)) return { value, v, grad };
    v = v.map((y, i) => finite(y + step[i]));
  }
  throw new RangeError('Momentum inversion did not converge');
}

/** Local inverse of p = L_v and H = p·v − L on the branch selected by guess. */
export function legendreTransform(L, t, q, p, guess) {
  q = vector(q);
  p = vector(p, q.length);
  const { value, v } = invert(L, t, q, p, 0, vector(guess, q.length));
  return { v, energy: finite(p.reduce((sum, x, i) => sum + x*v[i], 0) - value) };
}

/** Implicit variational step from the midpoint discrete Lagrangian, with velocity guess. */
export function variationalStep(L, t, q, p, h, guess) {
  q = vector(q);
  p = vector(p, q.length);
  guess = vector(guess, q.length);
  finite(t);
  if (finite(h) === 0) return { q, p };
  if (t + h/2 === t || t + h/2 === finite(t+h)) throw new RangeError('Unresolvable midpoint');
  const { v, grad } = invert(L, t, q, p, h/2, guess);
  return { q: q.map((x, i) => finite(x + h*v[i])), p: p.map((x, i) => finite(x + h*grad[i])) };
}
