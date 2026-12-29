import { ball, bounds, duration, finite, snap } from './contact-utils.js';

function wrap(x, lo, hi) {
  if (lo <= x && x < hi) return x;
  const offset = finite(x - lo) % finite(hi - lo);
  const y = offset < 0 ? hi + offset : lo + offset;
  return y >= hi ? lo : Math.max(lo, y);
}

function reflect(x, v, dt, lo, hi, restitution) {
  if (x < lo || x > hi) throw new RangeError('Ball starts beyond a reflecting wall');
  if (v === 0) return [x, v];

  // A round trip restores both position and velocity for elastic walls.
  let distance = finite(Math.abs(v) * dt);
  if (restitution === 1) distance %= 2 * finite(hi - lo);
  for (let hits = 0; ; hits++) {
    const wall = v > 0 ? hi : lo;
    const gap = finite(Math.abs(wall - x));
    distance = snap(distance, gap);
    if (distance < gap) return [x + Math.sign(v) * distance, v];
    if (hits === 10000) throw new RangeError('More than 10000 reflections on one axis, reduce dt');

    // The time left stays the same across an impact. Speed and remaining
    // travel therefore decrease by the same factor.
    x = wall;
    v *= -restitution;
    if (v === 0) return [wall, 0];
    distance = (distance - gap) * restitution;
  }
}

/**
 * Free flight in the rest frame of an axis-aligned box, in consistent units.
 * Set mode for all axes or give one entry per axis. Frictionless walls act
 * independently, so a corner hit changes both normal velocities at once.
 *
 * 'reflect' requires the ball to start inside or touching. Outward impacts
 * count at both ends of [0, dt]. At most 10000 inelastic hits per axis per call.
 * 'absorb' returns null on any touch, including initial touch or overlap.
 * 'periodic' wraps the centre into [min, max). 'open' ignores the walls.
 */
export function advanceInBox(a, box, dt, options = {}) {
  const d = ball(a, true);
  bounds(box, d);
  duration(dt);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('Invalid options');
  const { mode = 'reflect', restitution = 1 } = options;
  if (finite(restitution) < 0 || restitution > 1) throw new RangeError('Restitution must be in [0, 1]');
  const modes = typeof mode === 'string' ? Array(d).fill(mode) : mode;
  if (!Array.isArray(modes) || modes.length !== d) throw new RangeError('Expected one mode per axis');

  const x = [...a.x], v = [...a.v];
  let absorbed = false;
  for (let i = 0; i < d; i++) {
    const min = box.min[i], max = box.max[i];
    const kind = modes[i];
    if (kind === 'open') {
      x[i] = finite(x[i] + v[i] * dt);
    } else if (kind === 'periodic') {
      const shift = finite(v[i] * dt) % finite(max - min);
      x[i] = wrap(wrap(x[i], min, max) + shift, min, max);
    } else if (kind === 'reflect' || kind === 'absorb') {
      const lo = min + a.r, hi = max - a.r;
      if (!(lo < hi)) throw new RangeError('Ball needs room between walls');
      // A decimal centre such as 0.3 can round just below 0.1 + 0.2.
      if (snap(x[i] - min, a.r) === a.r) x[i] = lo;
      else if (snap(max - x[i], a.r) === a.r) x[i] = hi;
      if (kind === 'reflect') {
        [x[i], v[i]] = reflect(x[i], v[i], dt, lo, hi, restitution);
      } else {
        const gap = finite(v[i] < 0 ? x[i] - lo : hi - x[i]);
        const distance = Math.abs(v[i]) * dt;
        if (x[i] <= lo || x[i] >= hi || snap(distance, gap) >= gap) absorbed = true;
        x[i] += v[i] * dt;
      }
    } else {
      throw new RangeError('Unknown boundary mode');
    }
  }
  return absorbed ? null : { ...a, x, v };
}
