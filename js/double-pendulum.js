// Two point masses on massless rods. Both angles are measured from vertically down.
// State [θ1, θ2, ω1, ω2] in rad and rad/s, parameters [m1, m2, L1, L2, g] in SI.
function check(state, params) {
  if (!Array.isArray(state) || state.length !== 4 || !Array.from(state).every(Number.isFinite)) {
    throw new RangeError('Expected two finite angles and two finite angular velocities');
  }
  if (!Array.isArray(params) || params.length !== 5 ||
      !Array.from(params).every(x => Number.isFinite(x) && x > 0)) {
    throw new RangeError('Masses, lengths and gravity must be positive and finite');
  }
}

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Non-finite step or result');
  return x;
}

/** [ω1, ω2, α1, α2] from the equations of motion in docs/double-pendulum.md. */
export function doublePendulumDerivative(state, params) {
  check(state, params);
  const [a, b, w1, w2] = state;
  const [m1, m2, l1, l2, g] = params;
  const s = Math.sin(a - b), c = Math.cos(a - b);
  // Eliminate the second acceleration, using sin(a) − c sin(b) = s cos(b).
  const u = (-m1 * g * Math.sin(a) - m2 * s * (g * Math.cos(b) + l2 * w2 * w2 + c * l1 * w1 * w1))
    / (m1 + m2 * s * s);
  const v = -g * Math.sin(b) + l1 * w1 * w1 * s - c * u;
  return [w1, w2, finite(u / l1), finite(v / l2)];
}

/** One classical RK4 step of dt seconds. The returned angles are unwrapped. */
export function doublePendulumStep(state, dt, params) {
  finite(dt);
  const shift = (k, h) => state.map((x, i) => x + h * k[i]);
  const k1 = doublePendulumDerivative(state, params);
  const k2 = doublePendulumDerivative(shift(k1, dt / 2), params);
  const k3 = doublePendulumDerivative(shift(k2, dt / 2), params);
  const k4 = doublePendulumDerivative(shift(k3, dt), params);
  return state.map((x, i) => finite(x + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])));
}

/** Total energy in joules with zero potential at the lowest configuration. */
export function doublePendulumEnergy(state, params) {
  check(state, params);
  const [a, b, w1, w2] = state;
  const [m1, m2, l1, l2, g] = params;
  const v1 = l1 * w1, v2 = l2 * w2;
  const speed2 = Math.hypot(v1 + v2 * Math.cos(a - b), v2 * Math.sin(a - b));
  const kinetic = (m1 * v1 * v1 + m2 * speed2 * speed2) / 2;
  return finite(kinetic + 2 * g * ((m1 + m2) * l1 * Math.sin(a / 2) ** 2 + m2 * l2 * Math.sin(b / 2) ** 2));
}

function wrap(angle) {
  const turn = 2 * Math.PI;
  const r = angle % turn;
  return Math.abs(r) <= Math.PI ? r : r - Math.sign(r) * turn;
}

/** Natural log growth rate of a finite perturbation in s⁻¹ over the specified interval. */
export function doublePendulumSensitivity(state, nearby, dt, steps, params) {
  check(state, params);
  check(nearby, params);
  if (!(finite(dt) > 0 && Number.isSafeInteger(steps) && steps > 0)) {
    throw new RangeError('Expected positive dt and a positive integer step count');
  }
  const duration = finite(dt * steps);
  const [, , l1, l2, g] = params;
  const distance = () => finite(Math.hypot(
    wrap(state[0] - nearby[0]), wrap(state[1] - nearby[1]),
    Math.sqrt(l1 / g) * (state[2] - nearby[2]), Math.sqrt(l2 / g) * (state[3] - nearby[3]),
  ));
  const initial = distance();
  if (initial === 0) throw new RangeError('The initial states must be distinct modulo full turns');
  for (let i = 0; i < steps; i++) {
    state = doublePendulumStep(state, dt, params);
    nearby = doublePendulumStep(nearby, dt, params);
  }
  return finite((Math.log(distance()) - Math.log(initial)) / duration);
}
