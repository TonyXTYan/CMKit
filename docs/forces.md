# Force laws for point masses

Use the [N-body solver](nbody.md) with your own callbacks or combine the
functions below. In SI units pass distances in metres, time in seconds,
mass in kilograms and charge in coulombs. Supply the physical constants
explicitly. The same formulas work in consistent scaled units.

## Start with a conservative interaction

For a pair (i, j), pass **dr = qⱼ − qᵢ**. Each pair law returns the vector
`force` on i in newtons and a scalar `energy` in joules. The latter is the
potential of the pair, counted once. For a potential U(r), r = ‖dr‖, the
force on i is U′(r) dr/r because the derivative of dr with respect to qᵢ
introduces a minus sign. The pair sum automatically applies the opposite
force to j.

```js
import { gravity, nbodyVerlet, pairForces } from './js/cmkit.js';

const m = [1, 2], G = 1/3;
const q = [[-2/3, 0], [1/3, 0]], v = [[0, -2/3], [0, 1/3]];
const force = x => pairForces(x, null, (i, j, dr) => gravity(dr, G, m[i], m[j]).force);
const next = nbodyVerlet(m, q, v, 0.01, force);
```

These masses start on a circular orbit in scaled units. Their relative
distance and speed are one and G(m₁ + m₂) = 1. The JavaScript suite compares
100 steps to the [reduced two-body solution](orbit.md) within 10⁻¹².

| JavaScript arguments | Python, Rust, Julia and SymPy | Wolfram Language | Pair potential U |
| --- | --- | --- | --- |
| `gravity(dr, G, mi, mj, eps)` | `gravity` | `Gravity` | −G mᵢmⱼ / √(r² + eps²) |
| `coulomb(dr, k, qi, qj)` | `coulomb` | `Coulomb` | k qᵢqⱼ/r |
| `spring(dr, k, rest, cubic)` | `spring` | `SpringForce` | k d²/2 + cubic d⁴/4, d = r − rest |
| `lennardJones(dr, epsilon, sigma)` | `lennard_jones` | `LennardJones` | 4 epsilon (z² − z), z = (sigma/r)⁶ |
| `morse(dr, depth, width, rest)` | `morse` | `MorseForce` | depth (z² − 2z), z = exp(−width (r − rest)) |

Use positive masses, constants, molecular lengths, energy scales and inverse
length `width`. Charges are signed. The spring constants have units N/m
and N/m³. The spring's rest length and cubic coefficient and the Plummer
softening length `eps` are non-negative and default to zero except in Rust,
where all arguments are explicit. Softening changes the model at small r.
At coincidence use positive softening or a spring with zero rest length.
The other laws reject singular or directionally ambiguous contacts.
Take sufficiently small steps to resolve close encounters. No collision
detection or regularisation is applied automatically.

## Add external forces or damping

These functions return a vector. `v` is measured in the chosen inertial
frame for electromagnetic forces and relative to the medium for drag.

| JavaScript arguments | Python, Rust, Julia and SymPy | Wolfram Language | Force |
| --- | --- | --- | --- |
| `uniformForce(mass, acceleration)` | `uniform_force` | `UniformForce` | m a |
| `drag(v, linear, quadratic)` | `drag` | `DragForce` | −(linear + quadratic ‖v‖) v |
| `lorentz(v, charge, electric, magnetic)` | `lorentz` | `LorentzForce` | charge (E + v × B) |

Drag coefficients are non-negative in kg/s and kg/m. Quadratic drag
defaults to zero except in Rust. Lorentz forces require three components,
E in V/m and B in teslas. Use RK4 or a general ODE solver with a time- or
velocity-dependent callback. For example, drive a chain with a periodic
uniform field, include linear drag and connect only adjacent masses.

```js
import { drag, nbodyRK4, pairForces, spring, uniformForce } from './js/cmkit.js';

const masses = [1, 2, 1], edges = [[0,1], [1,2]];
function driven(t, x, v) {
  const internal = pairForces(x, null, (i, j, d) => spring(d, 3).force, edges);
  return internal.map(([f], i) => [
    f + uniformForce(masses[i], [Math.sin(t)])[0] + drag(v[i], 0.2)[0]
  ]);
}
const state = nbodyRK4(masses, [[1], [0], [-1]], [[0], [0], [0]], 0, 0.01, driven);
```

For harmonic confinement use `spring(originMinusPosition, k).force` with a
fixed origin. For a damper between two bodies use `drag` on vᵢ − vⱼ,
the **negative** of the relative velocity supplied by `pairForces`.
The Python test checks the exponential decay of this relative velocity.

## Implementations and checks

- [JavaScript](../js/forces.js) exports from `@tonyxtyan/cmkit/forces` and the root.
- [Python](../python/forces.py) uses lists or tuples. [SymPy](../symbolic/forces.py)
  uses column matrices and assumes the stated domains for symbolic parameters.
- [Rust](../rust/forces.rs) uses slices and returns a `Result`. In a pair
  callback use `Ok(gravity(dr, g, m[i], m[j], eps)?.force)`.
- [Julia](../julia/forces.jl) uses vectors in the module `Forces`.
- [Wolfram Language](../wolfram/Forces.wl) uses lists and associations with
  keys `"force"` and `"energy"`. Invalid inputs give `$Failed`. The other
  numerical ports raise exceptions or return a Rust error.

The JavaScript and Python tests differentiate each pair potential using
centred differences in four dimensions with increment 10⁻⁵ and absolute
tolerance 2 × 10⁻⁹. SymPy checks the gradient identity exactly.
[Lean](../lean/NBody.lean) checks zero magnetic power, the sign of drag
power, pair balance, torque, momentum updates and time reversal under the
stated hypotheses. None of these implies exact numerical energy conservation.

```sh
node --test tests/forces.test.mjs
python3 -m unittest discover -s tests -p 'test_forces.py'
rustc --test rust/forces.rs -o /tmp/cmkit-forces && /tmp/cmkit-forces
julia --startup-file=no tests/forces.jl
wolframscript -file tests/forces.wl
python3 symbolic/forces.py
lean lean/NBody.lean
```

With a separate MathKit checkout, run
`node tests/compare-nbody.mjs ../MathKit`. This optional check uses
two masses of 1 and 2 joined by a spring of stiffness 2/3. The centre
stays fixed and the relative displacement solves x″ = −x. General ODE
methods receive positions and velocities. Symplectic methods receive
positions and momenta pᵢ = mᵢvᵢ. At t = 1 the test compares the errors
with 10 and 20 steps, allowing 6% relative error in the predicted ratio
2ᵖ for order p. The three adaptive methods must each reach the endpoint
with Euclidean error below 10⁻⁹ for this example.
