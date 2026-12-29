# The double pendulum

Change the upper rod's initial angle by just 10⁻⁷ radians. Over eight seconds the
two motions in this example separate by a factor of about 3,700 in phase space.
Repeat with smaller starting angles and the separation barely changes.

```js
import { doublePendulumSensitivity } from './js/double-pendulum.js';

const p = [1, 2, 1, 0.75, 9.81];
for (const [a, b] of [[2, 1], [0.1, 0.05]]) {
  const x = [a, b, 0.3, -0.2];
  const y = [a + 1e-7, b, 0.3, -0.2];
  const rate = doublePendulumSensitivity(x, y, 0.0025, 3200, p);
  console.log(rate, Math.exp(8 * rate));
}
```

## Model and conventions

Two point masses hang in series from massless rigid rods. The upper pivot is fixed
in an inertial frame. Motion is planar in uniform gravity, with no friction or
driving force. Both angles increase anticlockwise from vertically down. The second
angle is measured in the same frame as the first.

- State `[θ1, θ2, ω1, ω2]` contains angles in radians and angular velocities in rad/s.
- Parameters `[m1, m2, L1, L2, g]` give the two masses in kg, rod lengths in m
  and gravity in m/s², in order from the upper rod to the lower rod. All five
  parameters must be positive. Keep inputs and intermediate values finite.

With δ = θ₁ − θ₂, c = cos δ, s = sin δ and M = m₁ + m₂, the energy is

$$
E = \tfrac12 M L_1^2\omega_1^2 + \tfrac12 m_2 L_2^2\omega_2^2
  + m_2 L_1 L_2\omega_1\omega_2 c
  + M g L_1 (1-\cos\theta_1) + m_2 g L_2 (1-\cos\theta_2).
$$

The cross term comes from adding the two tangential velocities of the lower
mass. Applying the Euler–Lagrange equations to kinetic minus potential energy
gives two equations for u = L₁θ₁″ and v = L₂θ₂″.

$$
\begin{aligned}
M u + m_2 c v &= -M g\sin\theta_1 - m_2 L_2\omega_2^2 s, \\
c u + v &= -g\sin\theta_2 + L_1\omega_1^2 s.
\end{aligned}
$$

Eliminating v gives a positive denominator M − m₂c² = m₁ + m₂s². The
implementations use sin θ₁ − c sin θ₂ = s cos θ₂ in the numerator.

## Functions

| JavaScript | Python, Rust and Julia | Result |
| --- | --- | --- |
| `doublePendulumDerivative(x, p)` | `double_pendulum_derivative(x, p)` | [ω₁, ω₂, θ₁″, θ₂″] |
| `doublePendulumStep(x, dt, p)` | `double_pendulum_step(x, dt, p)` | New state after one classical RK4 step of dt seconds, angles unwrapped |
| `doublePendulumEnergy(x, p)` | `double_pendulum_energy(x, p)` | Energy in joules with zero potential at the bottom |
| `doublePendulumSensitivity(x, y, dt, n, p)` | `double_pendulum_sensitivity(x, y, dt, n, p)` | Logarithmic separation growth per second for two trajectories |

From the project root, import `python.double_pendulum` in Python. In Julia,
`include("julia/double_pendulum.jl")` and use `using .DoublePendulum` with vectors.
Include `rust/double_pendulum.rs` as a Rust module. It takes arrays of four and
five `f64` values and returns `Result<_, &'static str>`. In the Wolfram Language,
`Get["wolfram/DoublePendulum.wl"]` loads the functions with capitalised initials,
such as `DoublePendulumStep[x, dt, p]`.

## Interpreting sensitivity

For each angle take the shortest signed difference modulo a full turn. Scale
each velocity difference by √(Lᵢ/g) so the terms in the distance have the same units.

$$
d^2 = \sum_{i=1}^2 \left((\Delta\theta_i)^2 + (L_i/g)(\Delta\omega_i)^2\right),
\qquad r = \frac{\log d(T)-\log d(0)}{T}, \quad T = n\,dt.
$$

The sensitivity calculation requires a positive integer n, positive dt and
nonzero initial and final distances. There is no rescaling between steps.
A positive rate over one interval is a sign of sensitivity. It cannot establish
chaos by itself. The result depends on direction, perturbation size, duration and
the chosen distance. Separation can saturate, and roundoff can dominate a very
small perturbation.

In the example above the rates are about 1.02811 s⁻¹ and −0.00660 s⁻¹. Halving
the step at fixed duration changes the first rate by less than 10⁻⁶ s⁻¹.
RK4 can drift in energy. Check both energy and step convergence before
interpreting a trajectory, particularly after fast turns.

## Checks

Run these independently from the project root with the corresponding tools.

```sh
node --test tests/double-pendulum.test.mjs
python3 -m unittest discover -s tests -p 'test_double_pendulum.py'
rustc --test rust/double_pendulum.rs -o /tmp/cmkit-double-tests && /tmp/cmkit-double-tests
julia tests/double_pendulum.jl
wolframscript -file tests/dynamics.wl
```

The first four suites check a right-angle configuration where the cross terms
in the inertia matrix and energy vanish. They also check the example's first
growth rate under step halving and require relative energy drift below 10⁻⁶
throughout the 3,200 steps. The JavaScript suite checks the smaller release
and an energy drift limit of 6 × 10⁻⁸ at 6,400 steps. The optional Wolfram
checks cover one step, energy and a short perturbation run.

## Derivation and algorithm checks

[SymPy](../symbolic/double_pendulum.py) starts from the Cartesian bob positions.
`mechanics()` returns the inertia matrix, forcing and energy. The script checks
the reduced accelerations against both Euler–Lagrange equations and verifies
the continuous energy balance. For linearised perturbations, `tangent(delta)`
returns the Jacobian of the field applied to a four-component displacement.
The trajectory comparison above uses a finite perturbation.

[Lean](../lean/DoublePendulum.lean) checks positivity of the elimination pivot,
the solution of both equations assuming the sine and cosine identities, and
the rearranged numerator. Using odd sine and even cosine, it proves that
reflecting the state before an RK4 step gives the reflection of the resulting
state. For adjacent time intervals it checks the duration-weighted combination
of the two log growth rates, assuming shared endpoint data. These algebraic
results give no floating-point bound or proof of chaos.

```sh
python3 symbolic/double_pendulum.py
lean lean/DoublePendulum.lean
```

With a checkout of MathKit containing its ODE solvers, run
`node tests/compare-dynamics.mjs ../MathKit`. It independently solves the
inertia system by Cramer's rule and uses MathKit's RK4. Across the first
400 steps of the example, the Euclidean difference of the four state
components in the stated units must stay below 10⁻¹¹.
