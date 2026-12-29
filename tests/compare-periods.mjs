import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { analyticalPeriod, numericalPeriod, smallAnglePeriod } from '../js/cmkit.js';

if (process.argv.length !== 3) {
  console.error('Usage: node tests/compare-periods.mjs <MathKit checkout>');
  process.exit(1);
}
const entry = resolve(process.argv[2], 'js/special-functions/index.js');
const { ellipticK, ellipticKFromComplement } = await import(pathToFileURL(entry));

// Independent reference periods in units of sqrt(L/g), rounded to doubles.
// For each angle A in degrees, integrate with mpmath (80 decimal digits):
// k = mp.sin(mp.radians(A)/2)
// 4*mp.quad(lambda x: 1/mp.sqrt(1-k**2*mp.sin(x)**2), [0, mp.pi/2])
const reference = [
  [0, 6.283185307179586],
  [1, 6.2833049322483125],
  [30, 6.39256800845016],
  [60, 6.743001419250384],
  [90, 7.4162987092054875],
  [120, 8.626062589998574],
  [150, 11.07225258147507],
  [170, 15.326967999136585],
  [179, 24.51111529810688],
];

const relativeError = (value, target) => Math.abs(value - target) / target;

function compare(amplitude, length, gravity, expected) {
  const context = `A = ${amplitude} rad, L = ${length} m, g = ${gravity} m/s²`;
  const scale = Math.sqrt(length / gravity);
  const exact = analyticalPeriod(amplitude, length, gravity, ellipticKFromComplement);
  const integrated = numericalPeriod(amplitude, length, gravity);
  const error = relativeError(integrated, exact);
  assert.ok(relativeError(exact, expected * scale) < 2e-14, `analytical period at ${context}`);
  assert.ok(error < 1e-10, `relative error ${error} at ${context}`);
  return { exact, integrated, error };
}

let worst = 0;
console.log('Release from rest, L = 1 m, g = 9.81 m/s² (0° denotes the limit)');
console.log('Angle   Analytical (s)   Numerical (s)   Small-angle shortfall');
for (const [degrees, period] of reference) {
  const angle = degrees * Math.PI / 180;
  // Near 179° rounding sin(A/2) affects K more than rounding cos(A/2).
  assert.ok(relativeError(4 * ellipticK(Math.sin(angle / 2)), period) < 2e-12, `K at ${degrees}°`);
  for (const [length, gravity] of [[1, 9.81], [0.25, 9.81], [1, 1.62]]) {
    const { exact, integrated, error } = compare(angle, length, gravity, period);
    worst = Math.max(worst, error);
    if (angle > 0) worst = Math.max(worst, compare(-angle, length, gravity, period).error);
    if (length === 1 && gravity === 9.81) {
      const shortfall = 100 * (exact - smallAnglePeriod(length, gravity)) / exact;
      console.log(`${String(degrees).padStart(4)}°   ${exact.toFixed(10)}     ${integrated.toFixed(10)}` +
        `    ${shortfall.toFixed(4).padStart(7)}%`);
    }
  }
}
console.log(`Largest relative error across both signs and all three systems: ${worst.toExponential(3)}`);

// One double below Math.PI, sin(A/2) rounds to 1. Repeat the quadrature
// above with k = mp.sin(mp.mpf(math.pi - 2**-51)/2) for the actual input.
const upright = compare(Math.PI - 2 ** -51, 1, 1, 148.7456040482612);
console.log(`Relative error one floating-point step below Math.PI: ${upright.error.toExponential(3)}`);

// Fourth-order integration predicts an error reduction of 2^4 on halving
// the time step. Allow for higher-order terms on this coarse grid.
const angle = 179 * Math.PI / 180;
const exact = analyticalPeriod(angle, 1, 9.81, ellipticKFromComplement);
const errors = [64, 128, 256].map(n => relativeError(numericalPeriod(angle, 1, 9.81, n), exact));
for (const ratio of [errors[0] / errors[1], errors[1] / errors[2]]) {
  assert.ok(ratio > 12 && ratio < 20, `unexpected error reduction at 179°: ${ratio}`);
}
console.log('Relative errors at 179° for 64, 128 and 256 steps per small-angle period:',
  errors.map(e => e.toExponential(3)).join(', '));
