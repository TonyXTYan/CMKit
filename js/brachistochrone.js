// Two frictionless beads released from rest at (0, 0). Metres right and down, seconds, m/s².

// (a − sin a)/a³, with a series at the cusp to retain small horizontal displacements.
function horizontal(a) {
  const z = a * a;
  if (a >= 0.25) return (a - Math.sin(a)) / (a * z);
  return 1/6 - z*(1/120 - z*(1/5040 - z*(1/362880 - z*(1/39916800 - z/6227020800))));
}

function sinc(x) {
  return x === 0 ? 1 : Math.sin(x) / x;
}

// Bisect the angle for a steep track and its distance from 2π for a shallow track.
// Both ratios increase on [0, π]. Scaling the bracket preserves relative resolution.
function endpoint(x, y) {
  const steep = x / y <= Math.PI / 2;
  const ratio = steep ? x / y : Math.sqrt(y) / Math.sqrt(x);
  let lo = 0, hi = Math.min(Math.PI, (steep ? 3 : 6) * ratio);
  for (let i = 0; i < 56; i++) {
    const a = (lo + hi) / 2;
    const value = steep
      ? 2 * a * horizontal(a) / sinc(a / 2) ** 2
      : Math.sin(a / 2) / Math.sqrt(Math.PI - (a - Math.sin(a)) / 2);
    if (value < ratio) lo = a;
    else hi = a;
  }
  const angle = steep ? hi : 2 * Math.PI - hi;
  // R angle² = scale / norm, avoiding the very large radius of a near-vertical track.
  const norm = steep ? sinc(angle / 2) ** 2 / 2 : angle * horizontal(angle);
  return { angle, tail: hi, scale: steep ? y : x, norm };
}

/** Arrival times and [x, y] at elapsed seconds on a cycloid and its chord. Hold each bead at arrival. */
export function brachistochroneRace(run, drop, gravity, elapsed) {
  if (![run, drop, gravity, elapsed].every(Number.isFinite) ||
      run < 0 || drop <= 0 || gravity <= 0 || elapsed < 0) {
    throw new RangeError('Expected non-negative run and elapsed time, positive drop and gravity, all finite');
  }
  const m = Math.max(run, drop);
  const straightTime = Math.sqrt(m) / Math.sqrt(gravity) * (Math.sqrt(m) / Math.sqrt(drop))
    * (Math.SQRT2 * Math.hypot(run / m, drop / m));
  if (!Number.isFinite(straightTime)) throw new RangeError('Arrival time exceeds the numerical range');
  const v = elapsed >= straightTime ? 1 : elapsed / straightTime;
  const straight = [run * v * v, drop * v * v];
  if (run === 0) return { cycloidTime: straightTime, straightTime, cycloid: [...straight], straight };

  const { angle, tail, scale, norm } = endpoint(run, drop);
  const cycloidTime = Math.sqrt(scale) / Math.sqrt(norm) / Math.sqrt(gravity);
  if (elapsed >= cycloidTime) return { cycloidTime, straightTime, cycloid: [run, drop], straight };
  const u = elapsed / cycloidTime;
  const a = u * angle;
  const x = run * u * u * u * (horizontal(a) / horizontal(angle));
  // Retain the small height on the rising branch by measuring back from the final cusp.
  const s = a <= Math.PI ? u * sinc(a / 2)
    : 2 * Math.sin((tail + angle * ((cycloidTime - elapsed) / cycloidTime)) / 2) / angle;
  const y = scale * s * s / (2 * norm);
  return { cycloidTime, straightTime, cycloid: [Math.min(run, x), y], straight };
}
