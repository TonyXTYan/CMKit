# Two experiments with synchronisation

Run these examples from the CMKit root. Both models neglect friction and external driving.
For unequal damping or independent cross couplings, use the
[coupled stability test](coupled-stability.md).

## Can a spring pass a motion from one mass to another?

Two equal masses move horizontally between fixed walls. Each outer spring has stiffness k,
and the spring between the masses has stiffness c. Displacements from equilibrium increase
to the right. Use metres, kg, seconds and N/m.

```js
import { coupledMotion } from './js/oscillations.js';

const pair = { mass: 1, spring: 1, coupling: 0.105 };
const release = { x1: 1, x2: 0, v1: 0, v2: 0 };
const halfway = coupledMotion(pair, release, 10 * Math.PI);
const returned = coupledMotion(pair, release, 20 * Math.PI);
```

The half-sum and half-difference oscillate at √(k/m) and √((k + 2c)/m) rad/s.
Here the frequencies are 1 and 1.1. After 10π seconds the modes have completed five
and five and a half cycles, so only the second mass is displaced. Try changing c to
see when transfer becomes incomplete. The returned state includes each mass's kinetic
and outer spring energy in joules (`energy1`, `energy2`). Add `couplingEnergy` once
to get the conserved total.

## Can an entire row of pendulums meet again?

Release every bob from the same nonzero angle strictly between −π and π. Choose a common
return time in seconds and consecutive positive integer cycle counts. At half time,
odd counts put the bob on the opposite side and even counts bring it back to release.

```js
import { pendulumWave, pendulumStep } from './js/cmkit.js';

const settings = { count: 5, firstCycles: 8, duration: 12, amplitude: Math.PI / 2, gravity: 9.81 };
const bobs = pendulumWave(settings);
const states = bobs.map(({ length }) => {
  let state = { angle: settings.amplitude, angularVelocity: 0 };
  for (let i = 0; i < 6000; i++) state = pendulumStep(state, 0.001, length, settings.gravity);
  return state;
});
```

For each bob the target period is duration divided by cycles. At fixed amplitude and
gravity the [nonlinear period](pendulum.md) scales as √L. Squaring the ratio of the
target period to the computed one-metre period gives the required length in metres.
The function returns up to 10,000 records of `{ cycles, period, length }`. Retune the
lengths after changing amplitude. Try keeping the old lengths to measure the timing error.
Use a time step short compared with the shortest swing and check it by halving the step.

## Other backends

Use the same SI units and initial conditions as above. In these implementations
`system` is (mass, spring, coupling) and `state` is (x₁, x₂, v₁, v₂).

| Language | Load from the CMKit root | Functions |
| --- | --- | --- |
| Python | `from python.oscillations import coupled_motion, pendulum_wave` | `coupled_motion(system, state, t)`, `pendulum_wave(count, first_cycles, duration, amplitude, gravity)` |
| Julia | `include("julia/oscillations.jl")` then `using .Oscillations` | Same names and order as Python |
| Rust | Include `rust/oscillations.rs` as a module | Same functions, fixed arrays for system and state, `usize` count and `u64` first cycle count |
| Wolfram Language | `Get["wolfram/Oscillations.wl"]` | `CoupledMotion[system,state,t]`, `PendulumWave[count,first,duration,amplitude,gravity,steps]` |
| SymPy | `from symbolic.oscillations import coupled_motion, pendulum_wave` | Same names and order as Python, with exact expressions for the normal modes and elliptic period |

The motion result contains `state`, `energy1`, `energy2` and `coupling_energy`
(`couplingEnergy` in Wolfram Language). Each bob has `cycles`, `period` and `length`.
Use positive m and k, non-negative c, positive duration and gravity, and a nonzero
amplitude with magnitude below π. Cycle counts must be positive integers below 2⁵³.
Rust returns `Result`, Wolfram Language returns `$Failed` for invalid inputs, and
the other numerical ports raise exceptions.

The numerical wave calculation uses 1,024 steps per small-angle period for the
one-metre reference. Wolfram Language allows an optional final step count.
For example, in Python the following gives lengths for 8, 9 and 10 cycles.

```python
from math import pi
from python.oscillations import pendulum_wave

bobs = pendulum_wave(3, 8, 12, pi/2, 9.81)
print([bob.length for bob in bobs])
```

## Checks and proofs

Run each check independently from the repository root.

```sh
node --test tests/oscillations.test.mjs
python3 -m unittest discover -s tests -p 'test_oscillations.py'
rustc --test rust/oscillations.rs -o /tmp/cmkit-waves && /tmp/cmkit-waves
julia tests/oscillations.jl
wolframscript -file tests/oscillations.wl
python3 symbolic/oscillations.py
lean lean/Oscillations.lean
```

For a horizontal release, the energy integral gives T/√(L/g) ≈ 7.416298709205488
by the [independent quadrature](../tests/compare-periods.mjs). Python, Julia and
Rust check the tuned periods against this value to within 10⁻¹⁰ s. The Wolfram
test uses 32 steps and allows 10⁻⁴ s. The JavaScript test follows the full
trajectories. SymPy differentiates the normal modes to check both equations of
motion and substitutes the tuned lengths into the analytical period.

[Lean](../lean/Oscillations.lean) verifies reconstruction, reversal of each
mode and conservation of total energy given the two frequency equations
and unit sine–cosine pairs. It proves the exchange of displacements when
only the difference mode changes sign. For wave tuning it verifies the
squared length–period relation, the common return time and the half-cycle
offset of consecutive bobs halfway through the run. These identities assume
exact arithmetic and give no bound on the numerical one-metre period.
