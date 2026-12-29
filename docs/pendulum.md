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

## Other languages

In Python, Julia, Rust and the Wolfram Language, the state is a pair
`[angle, angular velocity]` in rad and rad/s. The RK4 step returns a new pair.
The table uses x for this state, h for the step in seconds, n for steps per
small-angle period and K′ for the function that takes the complementary modulus.

| Python, Julia and Rust | Wolfram Language |
| --- | --- |
| `pendulum_acceleration(angle, L, g)` | `PendulumAcceleration[angle, L, g]` |
| `specific_energy(x, L, g)` | `SpecificEnergy[x, L, g]` |
| `pendulum_step(x, h, L, g)` | `PendulumStep[x, h, L, g]` |
| `small_angle_period(L, g)` | `SmallAnglePeriod[L, g]` |
| `numerical_period(A, L, g, n)` | `NumericalPeriod[A, L, g, n]` |
| `analytical_period(A, L, g, K′)` | `AnalyticalPeriod[A, L, g, K′]` |

From the CMKit root, import `python.pendulum`, include `julia/pendulum.jl`
and use `using .Pendulum`, or load `Get["wolfram/Pendulum.wl"]`. Use a list
in Python, a vector in Julia and a list such as `{0., 4.}` in the Wolfram
Language. The default n is 1024. In Rust, include `rust/pendulum.rs` as a
module and supply n explicitly as a `usize`. Rust takes `[f64; 2]` and returns
`Result<_, &'static str>`, including for the injected K′ function. Wolfram
functions return `$Failed` for invalid inputs. Python and Julia raise exceptions.

The analytical calculation accepts MathKit's `elliptic_k_from_complement` in
Python, Julia and Rust, or `KFromComplement` in the Wolfram Language. With
adjacent checkouts, run the following with `PYTHONPATH=../MathKit/python python3`.

```python
from math import pi
from python.pendulum import analytical_period, numerical_period
from elliptic import elliptic_k_from_complement

exact = analytical_period(pi/2, 1, 9.81, elliptic_k_from_complement)
integrated = numerical_period(pi/2, 1, 9.81)
print(exact, integrated)
```

[SymPy](../symbolic/pendulum.py) gives symbolic expressions for acceleration,
specific energy and the small-angle and analytical periods. Its default
`elliptic_k` uses the parameter m = sin²(A/2). The fourth argument of
`analytical_period` optionally accepts MathKit's symbolic complementary function.
Use exact inputs for algebra and enough precision near the upright to resolve
1 − m. The script checks the energy balance, the coefficient 1/16 in the
period expansion and the displacement equation used in numerical integration.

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

Run the other suites independently from the CMKit root.

```sh
python3 -m unittest discover -s tests -p 'test_pendulum.py'
rustc --test rust/pendulum.rs -o /tmp/cmkit-pendulum-tests && /tmp/cmkit-pendulum-tests
julia tests/pendulum.jl
python3 symbolic/pendulum.py
lean lean/Pendulum.lean
wolframscript -file tests/pendulum.wl
```

The first three compare the numerical period with the same quadratures to within
2 × 10⁻¹¹ relative error, including the closest double below π. They also check
the separatrix solution θ(t) = 2 atan(sinh(2t)) for g/L = 4 s⁻². The Wolfram
suite uses coarse grids so it also runs with `mathics -q -f tests/pendulum.wl`.
It allows 10⁻⁵ relative error at 90° with n = 32 and 2 × 10⁻⁴ near the upright
with n = 16.

[Lean](../lean/Pendulum.lean) shows that an RK4 step preserves equilibrium and
commutes with the change from angle to displacement from release, given the
corresponding relation between the accelerations. Once the two trial endpoints
straddle the crossing predicate, bisection retains their opposite outcomes.
After n refinements the width is 2⁻ⁿ of the step. For a step of duration h
the interval between the two full-period estimates is therefore 4h/2ⁿ.
This exact identity concerns the discrete crossing search. It leaves the
integration error and floating-point rounding separate.

For a row of pendulums with a common return time, see [experiments with synchronisation](oscillations.md).
