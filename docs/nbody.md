# N-body dynamics

Use one row per point mass, with any positive number of spatial coordinates.
For example, two masses joined by a spring of zero natural length have equal
and opposite forces. Each acceleration is the force divided by that body's mass.

```js
import { pairForces, nbodyDerivative, nbodyVerlet } from './js/nbody.js';

const m = [2, 1];          // kg
const q = [[0], [3]];      // m
const v = [[0], [0]];      // m/s
const spring = (i, j, dr) => dr.map(x => 4 * x);  // stiffness 4 N/m
const forces = positions => pairForces(positions, null, spring);

forces(q);  // [[12], [-12]] in N
nbodyDerivative(m, q, v, 0, (t, x, u) => forces(x)).v;  // [[6], [-12]] in m/s²
const next = nbodyVerlet(m, q, v, 0.1, forces);
```

The [force library](forces.md) provides pair potentials and external forces.
You can also supply your own functions.

## State and forces

Use one inertial frame. The mass vector m has N positive entries. Positions q
and velocities v are N × D matrices with N ≥ 1 and D ≥ 1. Times t and signed
steps h are in seconds. Numerical inputs, force components and results must be
finite. Functions return new arrays and leave the supplied state unchanged.

A whole-system callback `force(t, q, v)` returns an N × D matrix of **forces in
newtons**. It can read every body, combine external and internal forces and
capture masses or other parameters. Treat callback arguments as read-only.
The solver evaluates the callback at intermediate states. Keep it independent
of the number and order of calls.

For pair interactions, `pairForces(q, v, pair, edges)` calls
`pair(i, j, dr, dv)` with dr = qⱼ − qᵢ and dv = vⱼ − vᵢ. Return a vector of
D force components acting on i. The sum adds this vector to row i and subtracts
it from row j. This enforces Newton's third law. Include any forces that lack
an equal and opposite partner separately in the whole-system callback.

- By default the sum visits each pair i < j once, giving N(N − 1)/2 calls.
- With an explicit list of edges it visits only the specified pairs, preserving
  their order and orientation. Use a reusable list for repeated evaluations.
  The empty list gives zero forces. Self-pairs, indices outside the system and
  repeated undirected edges, including a pair and its reverse, are invalid.
- For position-only interactions, supply the language's absent value for v.
  The callback receives that value for dv.

## Choose a solver

**External solver.** `nbodyDerivative(m, q, v, t, force)` returns the two
matrices dq/dt = v and dvᵢ/dt = Fᵢ/mᵢ. In JavaScript and Julia, the result
fields `q` and `v` hold those derivatives. For a solver that expects a flat
vector, flatten q followed by v in body order and use the same ordering for
their derivatives.

**General forces.** `nbodyRK4(m, q, v, t, h, force)` advances the whole
system by classical fourth-order Runge–Kutta. It uses four force evaluations
at t, t + h/2, t + h/2 and t + h. For example, a driven particle with linear
drag and mass 2 kg obeys x″ = 2 + 2t − x′. The solution x = t² passes through
x = 1 m at t = 1 s with speed 2 m/s.

```js
import { nbodyRK4 } from './js/nbody.js';

const drive = (t, q, v) => [[2 * (2 + 2 * t - v[0][0])]];
nbodyRK4([2], [[1]], [[2]], 1, 0.5, drive); // q ≈ [[2.25]], v ≈ [[3]]
```

**Position-only forces.** `nbodyVerlet(m, q, v, h, force)` takes a callback
`force(q)`. Velocity Verlet uses a half step of acceleration at the old
position, moves by h times the resulting velocity, then takes a second half
step of acceleration at the new position. This second-order scheme is
time-reversible in exact arithmetic. For velocity-dependent forces such as
drag, use RK4 or an appropriate external solver.

Both stepping functions return positions and velocities. Advance your own
clock by h. A zero step copies the validated state without calling the force.
RK4 rejects steps that cannot distinguish the midpoint from an endpoint.
These fixed steps have no automatic error control or collision handling.
Halve the step and compare at the same final time, especially during close
approaches or stiff motion.

## Check conservation

`nbodyTotals(m, q, v)` returns four quantities at one instant.

| Field | Definition | SI units |
| --- | --- | --- |
| `kinetic` | Σᵢ mᵢ ‖vᵢ‖² / 2 | J |
| `centre` | Centre of mass Σᵢ mᵢ qᵢ / Σᵢ mᵢ | m |
| `momentum` | Total linear momentum Σᵢ mᵢ vᵢ | kg m/s |
| `angular` | Antisymmetric matrix L with Lₐᵦ = Σᵢ mᵢ (qᵢₐ vᵢᵦ − qᵢᵦ vᵢₐ) | kg m²/s |

Angular momentum is measured about the coordinate origin. In the plane the
signed scalar is $L_{xy}$. In three dimensions the vector is $(L_{yz}, L_{zx}, L_{xy})$.
For masses 2 and 3 kg, positions (1, 2, −1) and (3, −1, 2) m, and velocities
(2, −1, 3) and (−1, 4, 2) m/s, the vector is (−20, −34, 23) kg m²/s.

Compare momentum across steps when the net external force vanishes. Angular
momentum is conserved when the net torque vanishes. Kinetic energy can change
even in a conservative system. To check mechanical energy, add the potential
energy appropriate to the force law, counting each pair once.

## Language conventions

| JavaScript | Python, Julia, Rust and SymPy | Wolfram Language |
| --- | --- | --- |
| `pairForces` | `pair_forces` | `PairForces` |
| `nbodyDerivative` | `nbody_derivative` | `NBodyDerivative` |
| `nbodyRK4` | `nbody_rk4` | `NBodyRK4` |
| `nbodyVerlet` | `nbody_verlet` | `NBodyVerlet` |
| `nbodyTotals` | `nbody_totals` | `NBodyTotals` |

The arguments follow the order above. Indices start at zero in JavaScript,
Python, Rust and SymPy and at one in Julia and the Wolfram Language.

| Source | State and derivative results | Absent v | All pairs |
| --- | --- | --- | --- |
| [JavaScript](../js/nbody.js) | `{q, v}` with arrays of rows | `null` | omit edges or use `null` |
| [Python](../python/nbody.py) | `(q, v)` with lists of rows | `None` | omit edges or use `None` |
| [Julia](../julia/nbody.jl), module `NBody` | named tuple with matrices | `nothing` | omit edges or use `nothing` |
| [Rust](../rust/nbody.rs) | `Result<(Rows, Rows), &'static str>` | `None` | pass `None` |
| [Wolfram](../wolfram/NBody.wl) | `{q, v}` with lists of rows | `None` | omit edges or use `Automatic` |
| [SymPy](../symbolic/nbody.py) | `(q, v)` with matrices | `None` | omit edges or use `None` |

Rust uses `Rows = Vec<Vec<f64>>` and borrows inputs as slices. In the pair sum,
use `Some(&v)` for velocities and `Some(&edges)` for a slice of `(usize, usize)`
edges. Callbacks return `Result` values with the same error type as the solver.
In SymPy the relative vectors and returned pair force are column matrices.
Use positive symbols for masses and real symbols for coordinates.

## Verify the calculation

From the CMKit root, run each suite with its corresponding tool.

```sh
node --test tests/nbody.test.mjs
python3 -m unittest discover -s tests -p 'test_nbody.py'
rustc --test rust/nbody.rs -o /tmp/cmkit-nbody-tests && /tmp/cmkit-nbody-tests
julia tests/nbody.jl
wolframscript -file tests/nbody.wl
python3 symbolic/nbody.py
lean lean/NBody.lean
```

The [optional comparison with MathKit](forces.md#implementations-and-checks)
checks all the fixed-step and adaptive methods on the same pair of unequal masses.
The numerical suites check pair sums, a driven particle and a reversed Verlet
step. For the unit oscillator over one second, the JavaScript suite halves
the step from 1/16 to 1/32 s. It checks error reduction factors of 16 for RK4
and 4 for Verlet, each within 0.05. SymPy checks the oscillator's fourth-order
Taylor polynomial. [Lean](../lean/NBody.lean) treats pair balance, torque,
momentum and Verlet reversal in exact arithmetic. Roundoff can affect these
properties in a simulation.
