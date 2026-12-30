// The joints' share of a step. The rows G of all joints that hold give S = G M⁻¹ Gᵀ, which is factorised once for each
// position, S = L D Lᵀ. Bodies that hang together get neighbouring rows, so L stays close to the diagonal: a chain costs
// a time in proportion to its length.
const { max, min } = Math;

/** Puts joints in an order with their bodies close together, and splits them where nothing joins them. */
function order(joints) {
  const at = new Map();
  for (const joint of joints) for (const { bodies } of joint.rows) for (const b of bodies) {
    if (!b.im && !b.ii) continue;
    if (!at.has(b)) at.set(b, new Set());
    at.get(b).add(joint);
  }
  const degree = joint => joint.rows[0].bodies.reduce((sum, b) => sum + (at.get(b)?.size ?? 0), 0);
  const left = new Set(joints), groups = [];
  // Breadth first from a joint at one end, twice, so that it really is an end.
  const walk = (start, free) => {
    const list = [start];
    free.delete(start);
    for (let i = 0; i < list.length; i++) {
      const next = new Set(list[i].rows.flatMap(r => r.bodies).flatMap(b => [...at.get(b) ?? []]));
      for (const joint of [...next].filter(j => free.has(j)).sort((a, b) => degree(a) - degree(b))) {
        free.delete(joint);
        list.push(joint);
      }
    }
    return list;
  };
  while (left.size) {
    const start = [...left].reduce((a, b) => degree(b) < degree(a) ? b : a);
    const end = walk(start, new Set(left)).at(-1);
    groups.push(walk(end, left));
  }
  return groups;
}

/** The factorised system of joints. `solve(x)` overwrites a right-hand side by its solution. */
export function jointSystem(joints) {
  const groups = order(joints).map(list => ({ joints: list, bodies: [...new Set(list.flatMap(j => j.rows.flatMap(r => r.bodies)))].filter(b => b.im || b.ii) }));
  const rows = [], first = [], start = [];
  for (const group of groups) {
    group.from = rows.length;
    for (const joint of group.joints) for (const r of joint.rows) { r.index = rows.length; r.joint = joint; rows.push(r); }
    group.to = rows.length;
    for (const b of group.bodies) b.group = group;
  }
  // The entries of S come from pairs of rows with a body in common.
  const seen = new Map(), pairs = [];
  rows.forEach((r, i) => {
    first[i] = i;
    r.bodies.forEach((b, k) => {
      if (!b.im && !b.ii) return;
      if (!seen.has(b)) seen.set(b, []);
      seen.get(b).push([i, k]);
      for (const [j, l] of seen.get(b)) { first[i] = min(first[i], j); pairs.push([i, j, k, l, b]); }
    });
  });
  let size = 0;
  rows.forEach((_, i) => { start[i] = size - first[i]; size += i - first[i] + 1; });
  const S = new Float64Array(size), D = new Float64Array(rows.length), x = new Float64Array(rows.length);

  function factorise() {
    S.fill(0);
    for (const [i, j, k, l, b] of pairs) {
      const a = rows[i].J, c = rows[j].J, u = 3 * k, v = 3 * l;
      S[start[i] + j] += b.im * (a[u] * c[v] + a[u + 1] * c[v + 1]) + b.ii * a[u + 2] * c[v + 2];
    }
    for (let i = 0; i < rows.length; i++) {
      const whole = S[start[i] + i];
      for (let j = first[i]; j < i; j++) {
        let sum = S[start[i] + j];
        for (let k = max(first[i], first[j]); k < j; k++) sum -= S[start[i] + k] * S[start[j] + k];
        S[start[i] + j] = sum; // L D until the row is done
      }
      let d = whole;
      for (let j = first[i]; j < i; j++) {
        const ld = S[start[i] + j], l = ld * D[j];
        d -= ld * l;
        S[start[i] + j] = l;
      }
      // An equation that the ones before it already say gets no share of its own.
      D[i] = d > 1e-10 * whole ? 1 / d : 0;
    }
  }
  function solve(b, from = 0, to = rows.length) {
    for (let i = from; i < to; i++) {
      let sum = b[i];
      for (let k = first[i]; k < i; k++) sum -= S[start[i] + k] * b[k];
      b[i] = sum;
    }
    for (let i = from; i < to; i++) b[i] *= D[i];
    for (let i = to - 1; i >= from; i--) for (let k = first[i]; k < i; k++) b[k] -= S[start[i] + k] * b[i];
  }
  /** Adds the impulses x to the velocities. */
  function push(p, from = 0, to = rows.length) {
    for (let i = from; i < to; i++) {
      const { bodies, J } = rows[i], y = p[i];
      if (y === 0) continue;
      for (let k = 0; k < bodies.length; k++) {
        const b = bodies[k];
        b.vx += b.im * J[3 * k] * y;
        b.vy += b.im * J[3 * k + 1] * y;
        b.w += b.ii * J[3 * k + 2] * y;
      }
    }
  }
  return { joints, rows, groups, x, factorise, solve, push };
}

/** J v for one row. */
export function rate({ bodies, J }) {
  if (bodies.length === 2) { // most of them, so written out
    const a = bodies[0], b = bodies[1];
    return J[0] * a.vx + J[1] * a.vy + J[2] * a.w + J[3] * b.vx + J[4] * b.vy + J[5] * b.w;
  }
  let sum = 0;
  for (let k = 0; k < bodies.length; k++) {
    const b = bodies[k];
    sum += J[3 * k] * b.vx + J[3 * k + 1] * b.vy + J[3 * k + 2] * b.w;
  }
  return sum;
}

/**
 * How the velocities answer to a unit impulse along a row, with the joints of its bodies holding all the while. So a blow to one link of
 * a chain moves the whole chain at once, as it must. Leaves `reply` (bodies and their changes), `mass`, the inverse of J reply, and `holds`,
 * what the joints themselves then have to give.
 */
export function prepareRow(row, system) {
  const { bodies, J } = row, groups = [], holds = row.holds = [];
  for (const b of bodies) if (b.group && (b.im || b.ii) && !groups.includes(b.group)) groups.push(b.group);
  if (!groups.length) {
    const reply = row.reply = new Float64Array(3 * bodies.length);
    for (let k = 0; k < bodies.length; k++) {
      const b = bodies[k];
      reply[3 * k] = b.im * J[3 * k];
      reply[3 * k + 1] = b.im * J[3 * k + 1];
      reply[3 * k + 2] = b.ii * J[3 * k + 2];
    }
    row.moved = bodies;
  } else {
    const moved = row.moved = [...new Set([...groups.flatMap(g => g.bodies), ...bodies])];
    const before = moved.map(b => [b.vx, b.vy, b.w]);
    for (const b of moved) b.vx = b.vy = b.w = 0;
    bodies.forEach((b, k) => { b.vx += b.im * J[3 * k]; b.vy += b.im * J[3 * k + 1]; b.w += b.ii * J[3 * k + 2]; });
    for (const { from, to } of groups) {
      for (let i = from; i < to; i++) system.x[i] = -rate(system.rows[i]);
      system.solve(system.x, from, to);
      system.push(system.x, from, to);
      holds.push({ from, x: system.x.slice(from, to) });
    }
    row.reply = new Float64Array(moved.flatMap(b => [b.vx, b.vy, b.w]));
    moved.forEach((b, i) => { [b.vx, b.vy, b.w] = before[i]; });
  }
  let whole = 0;
  bodies.forEach((b, k) => {
    const i = 3 * row.moved.indexOf(b);
    whole += J[3 * k] * row.reply[i] + J[3 * k + 1] * row.reply[i + 1] + J[3 * k + 2] * row.reply[i + 2];
  });
  let bare = 0;
  bodies.forEach((b, k) => { bare += b.im * (J[3 * k] ** 2 + J[3 * k + 1] ** 2) + b.ii * J[3 * k + 2] ** 2; });
  row.mass = whole > 1e-9 * bare && whole > 0 ? 1 / whole : 0; // zero where the joints let nothing move that way
  return row;
}
export function strike({ moved, reply }, p) {
  if (moved.length === 2) {
    const a = moved[0], b = moved[1];
    a.vx += p * reply[0]; a.vy += p * reply[1]; a.w += p * reply[2];
    b.vx += p * reply[3]; b.vy += p * reply[4]; b.w += p * reply[5];
    return;
  }
  for (let k = 0; k < moved.length; k++) {
    const b = moved[k];
    b.vx += p * reply[3 * k];
    b.vy += p * reply[3 * k + 1];
    b.w += p * reply[3 * k + 2];
  }
}
/** Adds to `sums`, one for each row of the joints, what the joints give when `p` acts along a row. */
export function shareOut({ holds }, p, sums) {
  if (p) for (const { from, x } of holds) for (let i = 0; i < x.length; i++) sums[from + i] += p * x[i];
}
