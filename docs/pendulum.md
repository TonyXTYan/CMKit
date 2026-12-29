# The nonlinear pendulum

A one-metre pendulum in gravity of 9.81 m/s² takes about 2.006 s for one small oscillation.
Release it from the horizontal and the period rises to 2.368 s. The small-angle estimate
then falls short by 15.28% of the true period.

## Follow a swing

The bob is a point mass at the end of a massless rigid rod of length L. The pivot is fixed in an
inertial frame, gravity is uniform, and there is no friction or driving torque. The angle θ increases
anticlockwise from vertically down. Use metres, seconds and radians, with positive finite L and g.

```js
import { pendulumStep, smallAnglePeriod, specificEnergy } from './js/cmkit.js';

const length = 1, gravity = 9.81;
let state = { angle: Math.PI / 2, angularVelocity: 0 };
const dt = smallAnglePeriod(length, gravity) / 512;
const initialEnergy = specificEnergy(state, length, gravity);
for (let i = 0; i < 512; i++) state = pendulumStep(state, dt, length, gravity);
const drift = specificEnergy(state, length, gravity) - initialEnergy;
```

- `pendulumAcceleration(angle, length, gravity)` gives θ″ = −(g/L) sin θ in rad/s².
- `pendulumStep(state, dt, length, gravity)` returns a new state after one fourth-order Runge–Kutta
  step. Angles stay unwrapped. Keep |dt| small compared with the time for one swing or one radian
  of rotation. Check the result by halving the step. Energy can drift over long runs.
- `specificEnergy(state, length, gravity)` gives (Lθ′)²/2 + 2gL sin²(θ/2) in J/kg, with zero
  potential energy at the bottom.

## Measure the period

The two nonlinear period functions take a release angle A strictly between −π and π, with zero
initial velocity. Either direction gives the same period. At zero the bob stays still and the
functions return the limiting period. As the release approaches the upright equilibrium,
the period tends to infinity.

**Small angles.** Linearising sin θ gives `smallAnglePeriod(length, gravity)`, or T₀ = 2π√(L/g).
The leading relative correction is A²/16. For example, at 30° the true period already exceeds
T₀ by about 1.74%.

**Numerical integration.** `numericalPeriod(A, length, gravity, stepsPerPeriod = 1024)` times
the first crossing of the bottom and multiplies by four. It integrates displacement from release
in units of time √(L/g), then bisects the crossing step. The step size is T₀ divided by the
requested integer count (16 to 1,048,576). For |A| below √(Number.EPSILON) it returns T₀.

**Energy integral.** Conservation of energy gives θ′² = 2(g/L)(cos θ − cos A). Substituting
sin(θ/2) = k sin u in the quarter-period integral, with k = sin(|A|/2), gives

$$
T = 4\sqrt{L/g}\int_0^{\pi/2}\frac{du}{\sqrt{1-k^2\sin^2 u}}
  = 4\sqrt{L/g}\,K(k).
$$

This also gives the small-angle correction by expanding the integrand to first order in k².
Near the upright, k can round to 1. The analytical calculation passes the complementary modulus
k′ = cos(A/2) directly to the supplied function for K. With adjacent checkouts, run this from CMKit.

```js
import { analyticalPeriod } from './js/cmkit.js';
import { ellipticKFromComplement } from '../MathKit/js/special-functions/index.js';

analyticalPeriod(Math.PI / 2, 1, 9.81, ellipticKFromComplement); // ≈ 2.367842 s
```

## Reproduce the comparison

Run `npm test` for the standalone tests. For the joint check, pass the path to a
[MathKit](https://github.com/TonyXTYan/MathKit) checkout containing the elliptic integrals.

```sh
node tests/compare-periods.mjs ../MathKit
```

The [comparison](../tests/compare-periods.mjs) uses reference values obtained by high-precision
quadrature. It requires relative errors below 2 × 10⁻¹⁴ for the analytical formula against those
values and below 10⁻¹⁰ for the default numerical period against the analytical formula. It also
checks that halving the step at 179° reduces the error by about a factor of 16. These tolerances
apply to the sampled cases.

For a row of pendulums with a common return time, see [experiments with synchronisation](oscillations.md).
