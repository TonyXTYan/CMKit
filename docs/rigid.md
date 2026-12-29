# Rotating bodies and charged particles

## A spinning rigid body

Resolve angular velocity ω in right-handed principal axes fixed to the body.
Use the state `[wx, wy, wz, qw, qx, qy, qz]`. The scalar-first Hamilton
quaternion Q = (s, u) rotates body vectors into the inertial frame. The identity
orientation is (1, 0, 0, 0). Both Q and −Q describe the same orientation.

Supply three positive principal moments in kg m², angular velocity in rad/s,
body-axis torque in N m and elapsed time in seconds. For a free body take zero
torque. All rotations and torques are about the centre of mass.

```js
import { rigidInvariants, rigidStep } from './js/rigid.js';

const inertia = [2, 3, 4];
let state = [0.5, 1, -0.7, 1, 0, 0, 0];
const initial = rigidInvariants(state, inertia);
for (let i = 0; i < 100; i++) state = rigidStep(state, 0.01, inertia);
const after = rigidInvariants(state, inertia);
```

Let I be the diagonal inertia matrix and L = Iω. The body components obey
Iω′ = τ − ω × L. The quaternion evolves by Q′ = Q (0, ω)/2, with scalar
part −u·ω/2 and vector part (sω + u × ω)/2. The derivative accepts the
supplied nonzero quaternion without rescaling. The step uses classical RK4
on all seven variables and normalises the quaternion before and after the
step, including for zero duration. The torque is constant in body axes
over a step.

Rotational energy is ω·L/2. The world angular momentum is
L + 2u × (sL + u × L) for unit Q. With zero torque, the former is constant
because ω·(ω × L) = 0. In the inertial frame the rotation of the axes
contributes ω × L and cancels the body derivative of L. In the example the
initial values are 2.73 J and (1, 3, −2.8) kg m²/s. Use the drift of these
quantities and step halving to check accuracy. Normalising Q controls its
length alone.

## The Boris step

For a nonrelativistic particle in constant uniform fields, supply position
in metres, velocity in m/s, signed charge-to-mass ratio in C/kg, electric
field in V/m and magnetic field in T. Both input and output velocities
are at the same times as their corresponding positions.

```js
import { borisStep } from './js/rigid.js';

const result = borisStep([0, 0, 0], [1, 0, 0], 2, 1, [0, 0, 0], [0, 0, 1]);
```

The equation is v′ = (charge/mass)(E + v × B). Drift for half a step,
then set a = (charge/mass) Δt/2 and t = aB. Compute

1. v₋ = v + aE
2. v′′ = v₋ + v₋ × t
3. v₊ = v₋ + v′′ × (2t/(1 + t·t))
4. v₁ = v₊ + aE

Drift the remaining half step with v₁. In the example t = (0, 0, 1).
The discrete rotation gives velocity (0, −1, 0) and position (1, −1, 0).
The magnetic update preserves speed. Its rotation angle has magnitude
2 atan(|t|), so resolving the phase requires a small step compared with
the gyroperiod. In a pure electric field the constant-acceleration step is
exact in real arithmetic.

## Interfaces

| JavaScript | Python, Rust, Julia and SymPy | Result |
| --- | --- | --- |
| `rigidDerivative(state, inertia, torque)` | `rigid_derivative` | Seven rates in state order |
| `rigidStep(state, dt, inertia, torque)` | `rigid_step` | New seven-component state |
| `rigidInvariants(state, inertia)` | `rigid_invariants` | `energy`, `angularMomentum` (elsewhere `angular_momentum`) |
| `borisStep(x, v, dt, chargeToMass, electric, magnetic)` | `boris_step` | New position `x` and velocity `v` |

Use finite inputs with three components per vector unless a seven-component
state is specified. Torque defaults to zero except in Rust where it is
required. Use [Python](../python/rigid.py) via `python.rigid` and
[SymPy](../symbolic/rigid.py) via `symbolic.rigid`. SymPy returns column
matrices. Include [Rust](../rust/rigid.rs) as a module with arrays of
seven or three `f64` values by value and `Result` returns. In [Julia](../julia/rigid.jl)
run `include("julia/rigid.jl")` then `using .Rigid`. For [Wolfram Language](../wolfram/Rigid.wl)
use `Get["wolfram/Rigid.wl"]`, capitalise the first letter of the JavaScript
names and access result associations by their JavaScript field names.
Invalid data raise exceptions in JavaScript, Python and Julia. Rust returns
`Err` and Wolfram Language returns `$Failed`.

## Verification

The numerical tests compare a principal-axis spin of 2 rad/s to
(cos t, 0, 0, sin t) and the unit cyclotron velocity to (cos t, −sin t, 0).
At t = 1 the limits on Euclidean errors after 20 steps are 6 × 10⁻⁸ and
2.1 × 10⁻⁴ respectively. Error reduction factors from 10 to 20 steps
must lie within 0.1 of 16 and 0.01 of 4. For the asymmetric top above,
energy drift must stay below 10⁻¹⁰ J and final angular momentum error
below 3 × 10⁻¹⁰ kg m²/s.

[Lean](../lean/Rigid.lean) checks Euler power balance, torque-free squared
momentum, quaternion tangency and normalisation, preservation of length
under unit quaternion rotation and the magnetic Boris speed identity.
[SymPy](../symbolic/rigid.py) checks the torque-free derivatives and
magnetic rotation algebra. These identities give no floating-point error
bound.

```sh
node --test tests/rigid.test.mjs
python3 -m unittest discover -s tests -p 'test_rigid.py'
rustc --test rust/rigid.rs -o /tmp/cmkit-rigid-tests && /tmp/cmkit-rigid-tests
julia --startup-file=no tests/rigid.jl
wolframscript -file tests/rigid.wl
python3 symbolic/rigid.py
lean lean/Rigid.lean
```
