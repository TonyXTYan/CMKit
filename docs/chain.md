# Vibrating chain with fixed ends

Take n equal masses m in a row, with identical springs of stiffness k between
neighbours and from each end mass to a fixed wall. There are n + 1 springs.
Measure displacement x from equilibrium in metres, positive rightwards, and
velocity v in m/s in the wall frame. Use kg, N/m and seconds. This model
assumes linear springs, no damping and no external drive.

## A stationary middle mass

Three masses of 2 kg are joined by springs of 1 N/m. Move the outer masses
by equal distances in opposite directions and release them from rest.

```js
import { chainMode, chainProjection, chainMotion } from './js/cmkit.js';

const x = [1, 0, -1], v = [0, 0, 0];
const second = chainMode(3, 2, 2, 1);
const energies = chainProjection(x, v, 2, 1).map(row => row.energy);
const after = chainMotion(x, v, Math.PI / 2, 2, 1);
```

The forces on the middle mass cancel. Each outer mass feels two restoring
springs, so its angular frequency is √(2k/m) = 1 rad/s. The second mode
has shape (1, 0, −1)/√2. All four springs initially store 1/2 J each, so
the mode energies are (0, 2, 0) J. After a quarter period, all displacements
are zero and the velocities are (−1, 0, 1) m/s.

## Functions

| JavaScript | Python, Rust, Julia and SymPy | Result |
| --- | --- | --- |
| `chainMode(n, j, mass, spring)` | `chain_mode(n, j, mass, spring)` | `omega` in rad/s and `shape`, a unit vector |
| `chainProjection(x, v, mass, spring)` | `chain_projection(x, v, mass, spring)` | One record per mode in increasing frequency order, with `omega`, displacement `q`, velocity `u` and `energy` in joules |
| `chainMotion(x, v, t, mass, spring)` | `chain_motion(x, v, t, mass, spring)` | New displacement and velocity vectors `x`, `v` after t seconds |

Count modes from 1 to n in every language. Supply 1 to 10,000 moving masses,
positive mass and stiffness, and equal-length initial vectors without the fixed
endpoints. Use finite real inputs. Negative times give backward evolution.
Projection and evolution use direct sine sums with quadratic cost, so start with
a short chain. Long elapsed times can lose phase accuracy in floating point.

- In [Python](../python/chain.py) import from `python.chain`. Use lists or tuples.
  For exact expressions import from [`symbolic.chain`](../symbolic/chain.py)
  with integer counts and real SymPy expressions.
- In [Rust](../rust/chain.rs) include the file as a module. Use `usize` counts
  and indices, `&[f64]` vectors and `f64` parameters. Each function returns
  `Result<_, &'static str>`.
- In [Julia](../julia/chain.jl) use `include("julia/chain.jl")` then `using .Chain`.
- In [Wolfram Language](../wolfram/Chain.wl) load `Get["wolfram/Chain.wl"]`.
  Call `ChainMode`, `ChainProjection` or `ChainMotion` with the arguments in
  table order. Records are associations with string keys. Invalid data give
  `$Failed`. JavaScript, Python and Julia raise exceptions.

## From the spring forces to independent oscillators

Set x₀ = xₙ₊₁ = 0. Each mass obeys m xᵢ″ = k (xᵢ₋₁ − 2xᵢ + xᵢ₊₁).
Write θⱼ = πj/(n + 1). A sine at this wavenumber vanishes at both walls.
Its neighbours sum to 2 cos(θⱼ) times its value. The restoring factor is
therefore 2 − 2 cos(θⱼ) = 4 sin²(θⱼ/2), giving

- angular frequency ωⱼ = 2 √(k/m) sin(θⱼ/2)
- shape aⱼᵢ = √(2/(n + 1)) sin(i θⱼ).

The sine shapes have squared norm (n + 1)/2 before scaling, by summing
sin²(i θⱼ) = (1 − cos(2i θⱼ))/2. Distinct eigenvalues of the symmetric
spring matrix give orthogonal shapes. Project by dot products qⱼ = aⱼ · x
and uⱼ = aⱼ · v. Each mode has conserved energy m(uⱼ² + ωⱼ² qⱼ²)/2.

Over time t each modal pair evolves to
(qⱼ cos(ωⱼt) + uⱼ sin(ωⱼt)/ωⱼ, uⱼ cos(ωⱼt) − ωⱼ qⱼ sin(ωⱼt)).
Multiply each component by its mode shape and sum to recover the physical
displacements and velocities.

## Independent checks

The numerical suites check the spring equations and orthonormality on six
masses. They compare total modal energy with kinetic energy plus the sum of
k(Δx)²/2 over all springs, then check each mode's energy and reverse the
motion. The absolute tolerance is 10⁻¹² for these examples. JavaScript also
compares two masses with the [coupled pair solution](oscillations.md).
SymPy checks arbitrary initial displacements and velocities for three masses,
including the differential equations and energy identity.

[Lean](../lean/Chain.lean) covers arbitrary chain lengths in exact arithmetic.
Given the sine addition identities, fixed endpoints and distinct eigenvalues,
it derives the frequency formula, orthogonality and normalisation by finite
sums. It proves that applying the symmetric mode transform twice recovers
the input and that each modal update preserves energy. Finally,
`energy_decomposition` proves that the sum of the mode energies includes
the kinetic energy of every mass and the potential energy of all n + 1
springs. These proofs do not bound floating-point error.

Run the checks independently from the CMKit root.

```sh
node --test tests/chain.test.mjs
python3 -m unittest discover -s tests -p 'test_chain.py'
rustc --test rust/chain.rs -o /tmp/cmkit-chain-tests && /tmp/cmkit-chain-tests
julia --startup-file=no tests/chain.jl
wolframscript -file tests/chain.wl
python3 symbolic/chain.py
lean lean/Chain.lean
```
