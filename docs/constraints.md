# Fixed distances with SHAKE and RATTLE

Two masses joined by a rigid rod can translate and rotate while keeping their
separation fixed. A free trial step would stretch the rod. SHAKE corrects
positions, and RATTLE also keeps the velocities tangent to the constraint.

```js
import { shake, rattle } from './js/constraints.js';

const m = [1, 1];
const q = [[-0.5, 0], [0.5, 0]];
const v = [[0, -0.5], [0, 0.5]];
const bonds = [[0, 1, 1]];
const force = x => x.map(row => row.map(() => 0));

shake(m, q, [[-0.5, -0.1], [0.5, 0.1]], bonds);
const next = rattle(m, q, v, 0.2, force, bonds);
```

The second mass reaches (√0.96/2, 0.1) m with velocity (−0.1, √0.96/2)
m/s. In this step the vertical displacement stays at 0.1 m and the
horizontal correction restores the one-metre bond. The numerical rotation
angle is arcsin(0.2). The exact continuous angle is 0.2 radians.

## Inputs

Use the [N-body](nbody.md) convention of a positive mass vector in kg and
one row per body in q (m) and v (m/s), in a common inertial frame. Each
bond is a triple (i, j, length) with distinct body indices and positive
length in metres. Supply each undirected pair once. Bonds may share bodies.
Use zero-based indices for JavaScript, Python, Rust and SymPy and one-based
indices for Julia and the Wolfram Language.

- `shake(m, q, trial, bonds)` takes valid old positions q and trial positions.
  It returns corrected positions. Use it after an unconstrained drift.
- `rattle(m, q, v, h, force, bonds)` takes a signed step h in seconds. The
  callback `force(q)` returns one vector of forces in newtons per body. The
  initial velocities must be tangent. The result contains corrected q and v.
  With no bonds it reduces to velocity Verlet. A zero step copies the state.

## How the corrections work

For one bond let d be the old separation vector qᵢ − qⱼ, r the current
trial separation, ℓ the required length, and w = 1/mᵢ + 1/mⱼ. A SHAKE
update adds λd/mᵢ to the first position and subtracts λd/mⱼ from the second,
so their mass-weighted centre is unchanged. The first-order correction is

$$
\lambda = \frac{\ell^2-r\cdot r}{2w\,r\cdot d}.
$$

The remaining squared-length error for this pair is quadratic in λ.
An update to one bond can disturb a neighbour. Sweep over the list in the
supplied order until an entire pass needs no changes.

RATTLE applies a half step of force, drifts to trial positions and runs
SHAKE. Add (corrected − trial)/h to the half-step velocities and apply the
remaining half step of force at the corrected positions. Finally, with d
now the **new** separation, apply the same mass-weighted correction to the
velocities using

$$
\lambda = -\frac{d\cdot (v_i-v_j)}{w\,d\cdot d}.
$$

This cancels relative motion along the bond. These paired impulses conserve
total momentum in exact arithmetic. External forces can change it.

## Tolerances and limitations

The iterative solvers check the relative squared-length residual
$|r\cdot r/\ell^2-1|$ and the relative velocity along d divided by the larger
of 1 m/s and the largest absolute component of the relative velocity. The
initial tolerance is 10⁻¹⁰ and the target is 10⁻¹². Each projection allows
128 sweeps. For a position correction, $r\cdot d/\ell^2$ must exceed 10⁻¹².
This selects the nearby orientation and rejects a degenerate projection.

Use short steps compared with rotation and vibration times. Large steps can
make the local constraint equations insoluble. Strongly coupled or redundant
bonds may converge slowly or fail. Each sweep passes a correction only to the
next bond, so a long chain can run out of sweeps at any step: `rattle` refuses
ten equal masses in a straight chain that rotates, for steps from 0.1 s down to
10⁻⁴ s. Otherwise inspect the constraints and reduce the step before retrying.
A fitted distance alone does not establish trajectory accuracy.

## Entry points and checks

Use `python.constraints`, Julia module `Constraints` in `julia/constraints.jl`,
or Rust module `rust/constraints.rs`. Function names and argument order follow
the example. Rust uses `(usize, usize, f64)` bond tuples and returns a
`Result` containing rows for SHAKE or a pair of row matrices for RATTLE.
The callback also returns a `Result`. Julia takes matrices and a list of
triples. In `wolfram/Constraints.wl` use `Shake` and `Rattle` with lists.
The latter returns an association with keys `"q"` and `"v"`.

[SymPy](../symbolic/constraints.py) gives the forward square root for
disjoint bonds with exact inputs. For shared bodies, `shake_equations`
returns the multipliers, candidate positions and residuals. The numerical
branch of `shake` solves these equations together with `nsolve` starting
from zero multipliers. The velocity correction uses a linear solve.

```sh
node --test tests/constraints.test.mjs
python3 -m unittest discover -s tests -p 'test_constraints.py'
rustc --test rust/constraints.rs -o /tmp/cmkit-constraints-tests && /tmp/cmkit-constraints-tests
julia tests/constraints.jl
wolframscript -file tests/constraints.wl
python3 symbolic/constraints.py
lean lean/Constraints.lean
```

The numerical suites check unequal masses and the rotating pair above to
absolute tolerance 10⁻¹¹. JavaScript also checks a three-body chain with an
external force. [Lean](../lean/Constraints.lean) checks the single-bond
residual, tangency, momentum, torque and corrected drift identities. Those
identities do not guarantee convergence of the coupled iteration.
