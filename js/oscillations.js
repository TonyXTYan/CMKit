import { numericalPeriod } from './pendulum.js';

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function positive(x) {
  if (finite(x) <= 0) throw new RangeError('Expected a positive number');
  return x;
}

/**
 * Two equal masses (kg), each attached to a wall by a spring of stiffness spring (N/m).
 * A third spring of stiffness coupling joins the masses. Both displacements increase rightwards.
 * Return the exact normal-mode solution at time t (s) and mechanical energies (J).
 */
export function coupledMotion({ mass, spring, coupling }, { x1, x2, v1, v2 }, t) {
  positive(mass);
  positive(spring);
  if (finite(coupling) < 0) throw new RangeError('Coupling must be non-negative');
  [x1, x2, v1, v2, t].forEach(finite);

  // Half-sum and half-difference decouple. Only the latter stretches the middle spring.
  function mode(sign, stiffness) {
    const omega = positive(Math.sqrt(stiffness / mass));
    const x = (x1 + sign * x2) / 2, v = (v1 + sign * v2) / 2;
    const c = Math.cos(omega * t), s = Math.sin(omega * t);
    return { x: x * c + v * s / omega, v: v * c - x * omega * s };
  }
  const even = mode(1, spring), odd = mode(-1, spring + 2 * coupling);
  const left = even.x + odd.x, right = even.x - odd.x;
  const u = even.v + odd.v, v = even.v - odd.v;
  // Multiply from the coefficient outwards: squaring first can underflow or overflow.
  const energy = (x, speed) => finite((mass * speed * speed + spring * x * x) / 2);
  return {
    x1: left, x2: right, v1: u, v2: v,
    energy1: energy(left, u), energy2: energy(right, v),
    couplingEnergy: finite(coupling * (right - left) * (right - left) / 2),
  };
}

/**
 * Lengths (m) for independent pendulums released together from rest at amplitude (rad).
 * During duration (s), each successive bob completes one more cycle than its predecessor.
 * The period scales as √L at fixed amplitude and gravity (m/s²).
 */
export function pendulumWave({ count, firstCycles, duration, amplitude, gravity }) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 10000 ||
      !Number.isSafeInteger(firstCycles) || firstCycles < 1 || !Number.isSafeInteger(firstCycles + (count - 1))) {
    throw new RangeError('Expected 1 to 10000 pendulums and positive safe integer cycle counts');
  }
  positive(duration);
  if (amplitude === 0) throw new RangeError('A stationary bob cannot complete a cycle');
  const unitPeriod = numericalPeriod(amplitude, 1, gravity);
  return Array.from({ length: count }, (_, i) => {
    const cycles = firstCycles + i;
    const period = duration / cycles;
    const length = positive((period / unitPeriod) ** 2);
    return { cycles, period, length };
  });
}
