// Point particle in [−1,1]² with a central circular obstacle. SI units.
// A state [x, y, vx, vy] at a boundary always describes the outgoing flight.
const tol = 64 * Number.EPSILON;

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function check(state, radius) {
  if (!Array.isArray(state) || state.length !== 4) throw new RangeError('Expected [x, y, vx, vy]');
  const [x, y, u, v] = state;
  for (const value of state) finite(value);
  const speed = finite(Math.hypot(u, v)), q = Math.hypot(x, y);
  if (finite(radius) < 0 || radius >= 1 || speed === 0) throw new RangeError('Invalid radius or speed');
  if (Math.abs(x) > 1 || Math.abs(y) > 1 || q < radius * (1 - tol)) {
    throw new RangeError('Position outside the table');
  }
  if ((Math.abs(x) === 1 && x * u > 0) || (Math.abs(y) === 1 && y * v > 0) ||
      (q <= radius && x * (u / speed) + y * (v / speed) < -tol * radius)) {
    throw new RangeError('Boundary states must point into free space');
  }
  return speed;
}

function event(distance, speed, state, kind) {
  const time = finite(distance / speed);
  if (time <= 0) throw new RangeError('Collision time is too small to resolve');
  return { time, state: state.map(finite), kind };
}

/** First positive collision time, outgoing state and kind (disc, x, y, corner). */
export function nextCollision(state, radius) {
  const speed = check(state, radius);
  const [x, y, u, v] = state;
  const a = u / speed, b = v / speed;
  const dx = a === 0 ? Infinity : (Math.sign(a) - x) / a;
  const dy = b === 0 ? Infinity : (Math.sign(b) - y) / b;
  const wall = Math.min(dx, dy);
  // In a frame aligned with the ray, the centre projects a distance p ahead.
  // The signed transverse offset is constant. A tangent causes no impulse.
  const p = -x * a - y * b, offset = y * a - x * b;
  if (p > 0 && Math.abs(offset) < radius * (1 - tol)) {
    const z = offset / radius;
    const c = Math.sqrt((1 - z) * (1 + z)), q = Math.hypot(x, y);
    // Rationalise p − r c to keep short flights accurate.
    const distance = (q - radius) * ((q + radius) / (p + radius * c));
    if (distance < wall) {
      const nx = -c * a - z * b, ny = -c * b + z * a;
      return event(distance, speed, [radius * nx, radius * ny,
        speed * (a + 2 * c * nx), speed * (b + 2 * c * ny)], 'disc');
    }
  }
  const corner = Math.abs(dx - dy) <= tol * Math.max(1, wall);
  const hitX = dx === wall || corner, hitY = dy === wall || corner;
  const outgoing = [hitX ? Math.sign(a) : x + wall * a, hitY ? Math.sign(b) : y + wall * b,
    hitX ? -u : u, hitY ? -v : v];
  return event(wall, speed, outgoing, corner ? 'corner' : hitX ? 'x' : 'y');
}

/** State after a non-negative time. Impacts at the endpoint are included. */
export function billiardAt(state, time, radius) {
  check(state, radius);
  if (finite(time) < 0) throw new RangeError('Time must be non-negative');
  for (let i = 0; time > 0; i++) {
    const hit = nextCollision(state, radius);
    if (time < hit.time * (1 - tol)) {
      const [x, y, u, v] = state;
      return [x + time * u, y + time * v, u, v];
    }
    if (i >= 100000 || time - hit.time === time) throw new RangeError('Reduce the time interval');
    state = hit.state;
    time -= hit.time;
  }
  return [...state];
}

/** Finite-time log separation growth (s⁻¹), comparing at equal physical time. */
export function billiardSensitivity(state, nearby, time, radius) {
  check(state, radius);
  check(nearby, radius);
  const distance = (x, y) => finite(Math.hypot(...x.map((value, i) => value - y[i])));
  const initial = distance(state, nearby);
  if (initial === 0 || finite(time) <= 0) throw new RangeError('Need distinct states and positive time');
  const final = distance(billiardAt(state, time, radius), billiardAt(nearby, time, radius));
  return finite((Math.log(final) - Math.log(initial)) / time);
}
