# Lagrangian and Hamiltonian mechanics

Give the solver a scalar Lagrangian L(t, q, v) in generalised coordinates.
It can compute the equations of motion directly, invert the momentum relation
or advance the system using a discrete action. For a Hamiltonian H(t, q, p)
it also gives the canonical vector field.

## Time-dependent inertia

Consider a one-dimensional oscillator with inertia 1 + t and stiffness 3 in
scaled units. An applied force Q changes the equation to
(1 + t)q″ + q′ + 3q = Q. The extra q′ comes from differentiating the inertia.

```js
import { eulerLagrange, legendreTransform, hamiltonianField } from './js/mechanics.js';

const L = (t, [q], [v]) => ((1 + t) * v**2 - 3 * q**2) / 2;
const H = (t, [q], [p]) => p**2 / (2 * (1 + t)) + 1.5 * q**2;

eulerLagrange(L, 1, [2], [3], [1]);     // mass [[2]], rhs [-8], acceleration [-4]
legendreTransform(L, 1, [2], [6], [1]); // v ≈ [3], energy ≈ 15
hamiltonianField(H, 1, [2], [6]);        // q′ ≈ [3], p′ ≈ [-6] without the applied force
```

Use nonempty vectors q, v and p of the same dimension, with v = dq/dt and
p the canonical momentum. Use a consistent system of units. A generalised
force has units of energy divided by its coordinate, for example torque for
an angular coordinate. Callbacks must accept separate time and vector
arguments and return a scalar. Treat inputs as read-only.

## Equations and momentum

- `eulerLagrange(L, t, q, v, Q)` returns `mass`, `rhs` and `acceleration`.
  Q is a vector evaluated at the current state. It defaults to zero. The
  solver expands $d(L_v)/dt - L_q = Q$ and solves
  $L_{vv} a = L_q + Q - L_{vt} - L_{vq} v$. Row i of $L_{vq}$ contains the
  position derivatives of the ith momentum component.
- `legendreTransform(L, t, q, p, guess)` takes a velocity guess, solves
  $L_v=p$ locally and returns `v` and `energy` = p · v − L. This requires an
  invertible velocity Hessian. Distinct starting guesses can select different
  branches. Explicit time dependence can change the energy.
- `hamiltonianField(H, t, q, p)` returns the derivatives in fields `q` and
  `p`, namely $H_p$ and $-H_q$. Add any non-Hamiltonian generalised force
  to the momentum derivative separately.

## Midpoint variational step

`variationalStep(L, t, q, p, h, guess)` returns the next q and p for a signed
step h. The guess estimates the velocity over the interval. For a unit
oscillator the initial momentum is a useful choice.

```js
import { variationalStep } from './js/mechanics.js';

const oscillator = (t, [q], [v]) => (v*v - q*q) / 2;
variationalStep(oscillator, 0, [1], [0], 0.2, [0]); // q ≈ [99/101], p ≈ [-20/101]
```

The discrete action for one interval is

$$
L_d(t,q,Q;h) = h L\left(t+h/2,(q+Q)/2,(Q-q)/h\right).
$$

Write s = h/2 and evaluate the derivatives of L at (t+s, q+sv, v).
The two boundary momenta are $p=-D_qL_d=L_v-sL_q$ and
$P=D_QL_d=L_v+sL_q$. Solve the first equation for v, then set
$Q=q+hv$ and $P=p+hL_q$. Matching momenta on adjacent intervals gives
the discrete Euler–Lagrange equation. The Newton matrix is

$$
L_{vv}+s(L_{vq}-L_{qv})-s^2 L_{qq}.
$$

The midpoint rule is second order for smooth regular problems with accurately
solved implicit steps. The unit oscillator preserves its quadratic energy
in exact arithmetic. A general nonlinear system need not preserve energy
exactly. This step takes an unforced Lagrangian. A zero step copies the state.

## Numerical scope

JavaScript, Python, Rust and Julia differentiate the scalar callback with
fourth-order centred differences. The first derivative uses offsets ±δ and
±2δ with δ = max(1, |x|)/2048 for each coordinate x. Second and mixed
derivatives use max(1, |x|)/512. For time, which only adds up in a long run,
|t|/2²⁰ takes the place of |x|, so the step is the same at every time up to
about 10⁶. The callback must be smooth and defined
throughout the stencil, including nearby times for the time derivative.
Scale the problem so the coordinates and derivatives are of order one.
Large additive constants can obscure the differences.

The numerical linear solves use partial pivoting. Pivots at or below
10⁻⁹ times the larger of one and the largest absolute matrix entry are
rejected. Both inversions check up to 20 Newton iterates, requiring maximum
absolute residual at most 10⁻¹⁰ max(1, ‖p‖∞). If the solve fails, check
regularity, units and the velocity guess. For a discrete step try reducing
|h|. A small residual alone gives no bound on the solution error.

## Entry points and checks

| JavaScript | Python, Julia, Rust and SymPy | Wolfram Language |
| --- | --- | --- |
| `eulerLagrange` | `euler_lagrange` | `EulerLagrange` |
| `hamiltonianField` | `hamiltonian_field` | `HamiltonianField` |
| `legendreTransform` | `legendre_transform` | `LegendreTransform` |
| `variationalStep` | `variational_step` | `VariationalStep` |

Use `python.mechanics`, Julia module `Mechanics` in `julia/mechanics.jl`,
or Rust module `rust/mechanics.rs`. Rust takes slices, `Option<&[f64]>` for Q,
and callbacks returning `Result<f64, &'static str>`. The field and step return
a pair of vectors inside `Result`. In `wolfram/Mechanics.wl`, callbacks must
allow symbolic differentiation. Wolfram uses numerical Newton inversion and
returns associations or `$Failed`. [SymPy](../symbolic/mechanics.py) works
with column matrices. Omit the guess for an exact single-valued inverse or
provide a numerical guess to select a branch with `nsolve`.

Run the checks from the CMKit root.

```sh
node --test tests/mechanics.test.mjs
python3 -m unittest discover -s tests -p 'test_mechanics.py'
rustc --test rust/mechanics.rs -o /tmp/cmkit-mechanics-tests && /tmp/cmkit-mechanics-tests
julia tests/mechanics.jl
wolframscript -file tests/mechanics.wl
python3 symbolic/mechanics.py
lean lean/Mechanics.lean
```

The four finite-difference suites compare the examples and a velocity-dependent
coupling to closed forms with absolute tolerance 10⁻⁸. SymPy checks energy and
area preservation for the oscillator. [Lean](../lean/Mechanics.lean) checks
algebraic identities for the field, momentum map, finite-difference stencils
on polynomials, discrete momenta and midpoint Jacobian. Floating-point error
and Newton convergence remain numerical concerns.

## Cross-check with MathKit

Optionally run `node tests/compare-formulations.mjs ../MathKit` from CMKit
with both backends checked out. No sibling checkout is needed for the
ordinary test suite.

For two masses of 2 kg with three springs of 3 N/m, the test compares
Newtonian, Lagrangian and Hamiltonian RK4 trajectories using the same grid
and converts canonical momenta back to velocities. Over 50 steps of 0.02 s
the state difference must stay below 10⁻⁸. The independent fixed-wall
normal-mode solution sets a final error limit of 3 × 10⁻⁷. The midpoint
variational step and implicit midpoint on the canonical system must agree
within 10⁻⁸. The finite-difference estimate of the step's symplectic defect
must stay below 2 × 10⁻⁶ at the initial state. These error norms use the
numerical components in SI units and apply to this test case.

A second comparison derives the double-pendulum accelerations from L and
compares against the dedicated equations over 0.2 s within 10⁻⁷. A unit
oscillator provides a zero-growth control for the tangent diagnostic. Its
section crossings have unit speed within 0.002 after linear interpolation.
