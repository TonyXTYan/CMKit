// A point mass on a massless rigid rod, with a fixed pivot in a uniform gravitational field.
// Angles in radians increase anticlockwise from vertically down in the plane of motion.
// Length is in metres, gravity in m/s², time in seconds and angular velocity in rad/s.

function checkSystem(length, gravity) {
  if (!(Number.isFinite(length) && length > 0 && Number.isFinite(gravity) && gravity > 0)) {
    throw new RangeError('Length and gravity must be positive and finite');
  }
}

function checkAmplitude(amplitude) {
  if (!(Number.isFinite(amplitude) && Math.abs(amplitude) < Math.PI)) {
    throw new RangeError('Libration requires an amplitude strictly between −π and π');
  }
}

function finite(value) {
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite number');
  return value;
}

function accelerationAt(angle, length, gravity) {
  const ratio = gravity / length;
  const restoring = -Math.sin(angle);
  // Even if g/L overflows, a small sine can still give a finite acceleration.
  return Number.isFinite(ratio) ? restoring * ratio : restoring * gravity / length;
}

/** Angular acceleration in rad/s² from the torque about the pivot, mL² θ″ = −mgL sin θ. */
export function pendulumAcceleration(angle, length, gravity) {
  checkSystem(length, gravity);
  return finite(accelerationAt(finite(angle), length, gravity));
}

/** Mechanical energy per unit mass in J/kg, with zero potential at the bottom. */
export function specificEnergy({ angle, angularVelocity }, length, gravity) {
  checkSystem(length, gravity);
  const speed = length * finite(angularVelocity);
  // 1 − cos θ = 2 sin²(θ/2) avoids cancellation for small angles.
  const u = Math.sin(finite(angle) / 2) * Math.sqrt(gravity) * Math.sqrt(length);
  return finite(speed * (speed / 2) + 2 * u * u);
}

// Classical fourth-order Runge–Kutta for θ′ = ω, ω′ = a(θ).
function advance({ angle, angularVelocity: v1 }, dt, acceleration) {
  const a1 = acceleration(angle);
  const v2 = v1 + dt / 2 * a1;
  const a2 = acceleration(angle + dt / 2 * v1);
  const v3 = v1 + dt / 2 * a2;
  const a3 = acceleration(angle + dt / 2 * v2);
  const v4 = v1 + dt * a3;
  const a4 = acceleration(angle + dt * v3);
  return {
    angle: finite(angle + dt / 6 * (v1 + 2 * v2 + 2 * v3 + v4)),
    angularVelocity: finite(v1 + dt / 6 * (a1 + 2 * a2 + 2 * a3 + a4)),
  };
}

/**
 * Advance { angle, angularVelocity } by dt seconds, without mutating the state or wrapping angles.
 * Use steps short compared with both the small-angle period and the time to turn one radian.
 * RK4 does not conserve energy exactly. Check convergence by reducing |dt|.
 */
export function pendulumStep(state, dt, length, gravity) {
  checkSystem(length, gravity);
  finite(state.angle);
  finite(state.angularVelocity);
  finite(dt);
  if (dt === 0) return { angle: state.angle, angularVelocity: state.angularVelocity };
  return advance(state, dt, angle => accelerationAt(angle, length, gravity));
}

// Taking the square roots separately keeps L/g from overflowing or underflowing.
function timeScale(length, gravity) {
  checkSystem(length, gravity);
  return Math.sqrt(length) / Math.sqrt(gravity);
}

/** Period in seconds after linearising sin θ ≈ θ. The leading relative correction is amplitude²/16. */
export function smallAnglePeriod(length, gravity) {
  return finite(2 * Math.PI * timeScale(length, gravity));
}

/**
 * Exact period formula for release from rest, with the limiting period at zero amplitude.
 * Supply K as a function of the complementary modulus k′ = cos(amplitude/2).
 * This retains the distance from the upright even when k = sin(|amplitude|/2) rounds to 1.
 */
export function analyticalPeriod(amplitude, length, gravity, ellipticKFromComplement) {
  checkAmplitude(amplitude);
  const scale = timeScale(length, gravity);
  if (typeof ellipticKFromComplement !== 'function') throw new TypeError('Expected a function for K');
  const K = finite(ellipticKFromComplement(Math.cos(amplitude / 2)));
  if (K <= 0) throw new RangeError('K must be positive');
  return finite(4 * scale * K);
}

/**
 * Period in seconds from a numerical swing, starting at rest. Symmetry gives four times
 * the time to the first bottom crossing. The step is the small-angle period / stepsPerPeriod.
 */
export function numericalPeriod(amplitude, length, gravity, stepsPerPeriod = 1024) {
  checkAmplitude(amplitude);
  if (!Number.isInteger(stepsPerPeriod) || stepsPerPeriod < 16 || stepsPerPeriod > 2 ** 20) {
    throw new RangeError('Use an integer from 16 to 1048576 steps per small-angle period');
  }
  const period = smallAnglePeriod(length, gravity);
  const A = Math.abs(amplitude);
  if (A < Math.sqrt(Number.EPSILON)) return period; // A²/16 is below double precision.

  // In time units √(L/g), the displacement x from release obeys x″ = sin(A − x).
  // Expand the sine to retain tiny initial displacements near the unstable upright.
  const sinA = Math.sin(A), cosA = Math.cos(A);
  const acceleration = x => sinA * Math.cos(x) - cosA * Math.sin(x);
  const h = 2 * Math.PI / stepsPerPeriod;
  let state = { angle: 0, angularVelocity: 0 };
  // Even the closest representable release below π reaches the bottom in under eight
  // small-angle periods. Bound the work in case the integration fails.
  for (let i = 0; i < 8 * stepsPerPeriod; i++) {
    const next = advance(state, h, acceleration);
    if (next.angle >= A) {
      // Bisect the last step with RK4 substeps so timing retains fourth-order accuracy.
      let lo = 0, hi = 1;
      for (let j = 0; j < 48; j++) {
        const mid = (lo + hi) / 2;
        if (advance(state, mid * h, acceleration).angle < A) lo = mid;
        else hi = mid;
      }
      return finite(period * (4 * (i + hi) / stepsPerPeriod));
    }
    state = next;
  }
  throw new RangeError('Failed to locate the first bottom crossing');
}
