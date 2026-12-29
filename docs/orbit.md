# Planar two-body orbits

Two isolated point masses attract each other according to Newton's inverse-square law.
Use their relative position and velocity in non-rotating axes, measured from body 1 to
body 2. The state is `[x, y, vx, vy]` in metres and metres per second. Set
`mu = G (m1 + m2)` in m³/s². Positive angular momentum means anticlockwise motion.

## A launch below circular speed

At a separation of 1 m with μ = 1 m³/s², the circular speed is 1 m/s. Launch
tangentially at 0.8 m/s and the starting point is the furthest point of an ellipse.

```js
import { orbitInvariants, orbitStep } from './js/orbit.js';

const state = [1, 0, 0, 0.8];
const orbit = orbitInvariants(state, 1);
const next = orbitStep(state, 0.1, 1);
```

The energy per unit reduced mass is 0.8²/2 − 1 = −0.68 J/kg. The signed angular
momentum per unit reduced mass is 0.8 m²/s. The eccentricity is |0.8² − 1| = 0.36.

## Functions

| JavaScript | Python, Rust and Julia | Result |
| --- | --- | --- |
| `orbitStep(state, dt, mu)` | `orbit_step(state, dt, mu)` | New state after `dt` seconds, including negative steps |
| `orbitInvariants(state, mu)` | `orbit_invariants(state, mu)` | `energy`, `angularMomentum` (`angular_momentum`), `eccentricity`, `kind` |
| `circularSpeed(radius, mu)` | `circular_speed(radius, mu)` | Tangential speed for a circle, √(μ/r) |
| `escapeSpeed(radius, mu)` | `escape_speed(radius, mu)` | Zero-energy speed, √(2μ/r) |

Import `python.orbit` from the project root. In Julia, run `include("julia/orbit.jl")`
and then `using .Orbit`.
In Rust, include `rust/orbit.rs` as a module. The state is `[f64; 4]` and each
function returns `Result<_, &'static str>`. The other languages raise exceptions for
invalid inputs. Use finite values with strictly positive μ and separation. Choose
units that keep intermediate calculations within the range of floating-point arithmetic.

For separation r = √(x² + y²), the specific energy is E = (vx² + vy²)/2 − μ/r
and the specific angular momentum is h = x vy − y vx. The eccentricity is the norm
of the vector (vy h/μ − x/r, −vx h/μ − y/r). This avoids subtracting almost equal
numbers in the formula for eccentricity squared near a circle.

When h is zero, `kind` is `radial` regardless of energy. Otherwise, eccentricity
at most δ gives `circular` and |E| ≤ δ μ/r gives `parabolic`. Negative energies
outside these cases give `elliptic`, positive energies give `hyperbolic`.
Here δ = 64 × 2⁻⁵² allows for floating-point roundoff. Numerical integration
error can exceed this tolerance, so classify the initial state.

## Stepping and checks

The relative acceleration is −μ (x, y)/r³. Velocity Verlet adds half a time
step of acceleration to the velocity, moves the position with that velocity and
applies the second half step using the new acceleration. Each velocity change
is radial, and the position change is parallel to the intermediate velocity.
Both preserve angular momentum in exact arithmetic. Energy varies slightly.

Choose steps small compared with √(r³/μ) and the time to travel one radius,
especially at closest approach. Halve the step to check convergence. The method
rejects zero separation and radial drift through the origin. It does not resolve
collisions or adapt the step during a close approach.

Run any suite from the CMKit root. Each uses its language's standard library.

```sh
node --test tests/orbit.test.mjs
python3 -m unittest discover -s tests -p 'test_orbit.py'
rustc --test rust/orbit.rs -o /tmp/cmkit-orbit-tests && /tmp/cmkit-orbit-tests
julia tests/orbit.jl
```

For the unit circular orbit starting at (1, 0) with velocity (0, 1) and μ = 1,
the exact position after π/2 seconds is (0, 1). The suites require less than
0.0002 m position error in 64 steps and an error reduction factor of 4 ± 0.05
from 32 to 64 steps, as expected for a second-order method. On the example
ellipse they check 2,000 steps of 0.005 s, with absolute errors bounded by
4 × 10⁻⁵ J/kg in energy and 10⁻¹² m²/s in angular momentum for that run.

## Symbolic and algorithm checks

[Wolfram Language](../wolfram/Orbit.wl) provides `OrbitStep`, `OrbitInvariants`,
`CircularSpeed` and `EscapeSpeed` with the same argument order as JavaScript.
Load `Get["wolfram/Orbit.wl"]` first. Invalid inputs give `$Failed`.

[SymPy](../symbolic/orbit.py) gives a symbolic Verlet step and the eccentricity
vector. It checks the identity e² = 1 + 2Eh²/μ² and differentiates the invariants
along the continuous equations of motion. Use real symbols, positive μ and
nonzero radii. The caller must exclude collisions when a symbolic comparison
cannot decide the sign.

[Lean](../lean/Orbit.lean) models the discrete step as two radial velocity changes
around a position update. It proves that stepping with −dt undoes the step and
that angular momentum is preserved over any finite list of step sizes. It also
verifies the eccentricity identity after clearing denominators. These exact
identities assume valid force evaluations. They give no rounding or energy bound.

```sh
python3 symbolic/orbit.py
lean lean/Orbit.lean
wolframscript -file tests/dynamics.wl
```

With the MathKit ODE solvers available, `node tests/compare-dynamics.mjs ../MathKit`
compares all three methods with the exact circular state after a quarter turn.
At 128 steps the absolute state error must be below 3 × 10⁻⁴ for midpoint
and Verlet and 10⁻⁸ for RK4. The factor of improvement from 64 steps must be
within 5% of 4, 4 and 16 respectively.
