# Spatial force evaluation and gravitational Hermite steps

Start with [N-body dynamics](nbody.md) and [pair forces](forces.md).
Each row of q gives one position in an inertial Cartesian frame. Rows of v
give the corresponding velocities. The methods here support one to three
dimensions. Use finite inputs, positive masses m, positive gravitational
constant G and non-negative softening length ε. In SI use kg, m, m/s,
seconds and G in m³/(kg s²). The examples use scaled units with G = 1.

## Barnes–Hut gravity

```js
import { barnesHutForces } from './js/spatial.js';
import { nbodyVerlet } from './js/nbody.js';

const m = [1, 2, 3, 4];
const q = [[0, 0], [1, 0], [10, 0], [11, 0]];
const force = positions => barnesHutForces(m, positions, 1, 0.1, 0.5);
const direct = barnesHutForces(m, q, 1, 0.1, 0);
const next = nbodyVerlet(m, q, q.map(() => [0, 0]), 0.01, force);
```

The function returns force rows. Each source of mass M at displacement d
from a target of mass m contributes GmM d/(d·d + ε²)^(3/2).
For ε > 0, distinct particles at the same position exert zero mutual force.
For ε = 0 such a coincidence is singular and rejected.

Each call builds a tree by splitting the occupied box at its midpoint
along each axis. A branch stores the total mass M and centre c = Σ mᵢqᵢ/M.
Let w be the longest side of its occupied box. A target x may replace the
branch by one source at c only if both conditions hold.

- The target is strictly outside the closed box. A target on the boundary forces traversal.
- w < θ |c − x|, using the geometric distance before softening.

Otherwise traverse the children. A leaf accumulates the direct contributions
of every other member. Repeated positions, an unresolvable split or depth 64
stop subdivision. These safeguards retain individual interactions in a leaf.
Setting θ = 0 selects the direct pair sum. In the example, with ε = 0 and
θ = 0.5, the first mass sees its immediate neighbour and a monopole of mass
7 at (74/7, 0). Its horizontal force is 2 + 7/(74/7)².

Decreasing θ generally improves accuracy at extra cost. A fixed θ is not
an error bound. Each target can see different groups, so forces can lose
pairwise balance and total momentum can drift. Compare with θ = 0 before
using the tree for a long trajectory. Well-separated groups usually reduce
the work to order n log n. A fully opened tree can still take quadratic time.

## Short-range neighbours

```js
import { cutoffPairs } from './js/spatial.js';
import { pairForces } from './js/nbody.js';
import { spring } from './js/forces.js';

const points = [[-1, 0], [0, 0], [1, 0], [1, 1]];
const edges = cutoffPairs(points, 1);
const forces = pairForces(points, null, (i, j, dr) => spring(dr, 1).force, edges);
```

The grid returns sorted pairs i < j at Euclidean distance at most the cutoff
R > 0. The example gives (0,1), (1,2), (2,3) in zero-based indexing.
Cells of width 2R leave room for rounding at a boundary. Search the current
cell and its immediate neighbours, then apply the actual distance test.
Each particle queries only earlier insertions. The numerical grid requires
absolute cell indices below 2⁵¹. Translate points closer to the origin if
necessary. There is no periodic wrapping.

Rebuild pairs as positions change. At bounded density the search takes
linear work on average before sorting, while one crowded cell can require
quadratic work. The grid only selects pairs. A force that jumps to zero
at R can inject integration error. Choose a smooth cutoff law if needed.

## Direct fourth-order Hermite evolution

```js
import { gravityHermiteStep } from './js/spatial.js';

const orbit = gravityHermiteStep(
  [0.5, 0.5], [[0.5, 0], [-0.5, 0]], [[0, 0.5], [0, -0.5]], 0.025, 1, 0
);
```

The Hermite method uses all pairs for both acceleration and its time
derivative, called jerk. For relative position d, relative velocity u,
source mass M and r = √(d·d + ε²), the two contributions are

- a = GM d/r³
- j = GM (u/r³ − 3d(d·u)/r⁵).

The second formula follows by differentiating the first with fixed ε.
For a signed step h, predict qₚ = q + hv + h²a/2 + h³j/6 and
vₚ = v + ha + h²j/2. Evaluate acceleration b and jerk l at this prediction
once. Then compute

1. v₁ = v + h(a + b)/2 + h²(j − l)/12
2. q₁ = q + h(v + v₁)/2 + h²(a − b)/12.

This is an explicit predictor and one corrector with fourth-order convergence
for smooth, resolved trajectories. It costs quadratic time. Reduce h near
close encounters and check convergence by halving it. A fixed step does
not detect collisions or guarantee energy conservation.

## Interfaces and verification

| JavaScript | Python, Rust, Julia and SymPy | Result |
| --- | --- | --- |
| `barnesHutForces(m, q, G, softening, theta)` | `barnes_hut_forces` | One force vector per body |
| `cutoffPairs(q, cutoff)` | `cutoff_pairs` | Edges for the pair-force function |
| `gravityHermiteStep(m, q, v, dt, G, softening)` | `gravity_hermite_step` | New positions and velocities |

Softening defaults to zero and θ to 0.5 except in Rust, where both are
explicit. Use the [JavaScript](../js/spatial.js) or [Python](../python/spatial.py)
functions with lists of rows. Python imports from `python.spatial`.
[Julia](../julia/spatial.jl) takes matrices after `include("julia/spatial.jl")`
and `using .Spatial`. Read Hermite results via `q` and `v` in these languages.
[Rust](../rust/spatial.rs) takes `&[f64]` masses and `&[Vec<f64>]` rows.
Its Hermite result wraps a pair of row collections in `Result`.

For [Wolfram Language](../wolfram/Spatial.wl), use `Get["wolfram/Spatial.wl"]`
and capitalise the first letter of each JavaScript function. For
[SymPy](../symbolic/spatial.py), import from `symbolic.spatial`. Hermite
returns a pair of matrices in both. Supply concrete coordinates for symbolic
branch decisions. Julia and Wolfram Language use one-based indices. The other
ports use zero-based indices. Invalid data raise exceptions, or yield `Err`
in Rust and `$Failed` in Wolfram Language.

The numerical tests compare a fully opened tree with the direct pair sum
to absolute tolerance 10⁻¹³, and compare grid edges with exhaustive searches.
The circular orbit above has angular speed ω = (1 + ε²)^(−3/4) by balancing
the acceleration at radius 1/2. At t = 1 the first position must agree with
(cos ω, sin ω)/2 to within 1.5 × 10⁻⁹ after 40 steps for ε = 0 and 0.5.
The 20-step error divided by the 40-step error must be within 1 of 16.

[Lean](../lean/Spatial.lean) checks the mass-weighted centre, cancellation
of the first moment about it, rejection of containing nodes and the direct
limit, exclusion of distant cells, pair balance, the jerk identity and cubic
Hermite quadrature with exact endpoints. [SymPy](../symbolic/spatial.py)
differentiates the softened acceleration. These checks do not establish a
global tree error or floating-point bound.

```sh
node --test tests/spatial.test.mjs
python3 -m unittest discover -s tests -p 'test_spatial.py'
rustc --test rust/spatial.rs -o /tmp/cmkit-spatial-tests && /tmp/cmkit-spatial-tests
julia --startup-file=no tests/spatial.jl
wolframscript -file tests/spatial.wl
python3 symbolic/spatial.py
lean lean/Spatial.lean
```
