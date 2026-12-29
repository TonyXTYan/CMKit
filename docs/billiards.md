# Sinai billiards

Two particles start 10⁻⁷ m apart, both travelling horizontally at 1 m/s. In an
empty square their separation stays constant. Add a circular obstacle at the
centre and the first reflection sends them in slightly different directions.
After eight seconds their separation in phase space has grown by a factor of
about 1,280.

```js
import { nextCollision, billiardAt, billiardSensitivity } from './js/billiards.js';

const x = [-0.75, 0.3, 1, 0];
const y = [-0.75, 0.3 + 1e-7, 1, 0];
console.log(nextCollision(x, 0.5));  // disc at 0.35 s
console.log(billiardAt(x, 4, 0.5)); // approximately [-0.578, -0.196, 0.28, 0.96]
for (const r of [0, 0.5]) {
  const rate = billiardSensitivity(x, y, 8, r);
  console.log(rate, Math.exp(8 * rate));
}
```

## Set up the table

The walls of the fixed square are x = ±1 m and y = ±1 m. A point particle
moves freely between elastic reflections. Both walls and obstacle are smooth.
The state `[x, y, vx, vy]` uses metres and metres per second, with x increasing
rightwards and y upwards. The obstacle is a disc of radius 0 ≤ r < 1 m centred
at the origin. Use r = 0 for the empty table. Inputs must be finite, with
nonzero speed and the position in the accessible part of the square.

| JavaScript | Python, Rust and Julia | Wolfram Language |
| --- | --- | --- |
| `nextCollision(x, r)` | `next_collision(x, r)` | `NextCollision[x, r]` |
| `billiardAt(x, t, r)` | `billiard_at(x, t, r)` | `BilliardAt[x, t, r]` |
| `billiardSensitivity(x, y, t, r)` | `billiard_sensitivity(x, y, t, r)` | `BilliardSensitivity[x, y, t, r]` |

Here x and y denote complete states. The first function returns the positive
flight `time` in seconds, outgoing `state` and collision `kind` (`disc`, `x`
for a vertical wall, `y` for a horizontal wall, or `corner`). The second returns
the state after t ≥ 0 seconds. The third compares two trajectories at the same
elapsed time t > 0, even if they hit the walls at different times.

From the CMKit root, import `python.billiards` for Python dictionaries or
include `julia/billiards.jl` and use `using .Billiards` for Julia named tuples.
Rust's `rust/billiards.rs` takes `[f64; 4]` states and returns a `Result`,
with a `Collision` struct for each event. In the Wolfram Language,
`Get["wolfram/Billiards.wl"]` loads the functions. States are lists and
events are associations. Invalid inputs give `$Failed` in Wolfram, an error
result in Rust or exceptions in the other numerical implementations.

## Locate an impact

Each flight follows a straight line. Divide the distance along the ray by
the speed for the flight time. For direction (a, b) of unit length, the
distance to a vertical wall is (sign(a) − x)/a when a ≠ 0. Treat the other
axis similarly and ignore walls parallel to the ray.

For a disc of positive radius, project its centre onto the ray to obtain
p = −xa − yb. The transverse offset divided by r is z = (ya − xb)/r.
An approaching ray with p > 0 and |z| < 1 reaches the disc after travelling
p − rc, where c = √(1 − z²). For short flights use the equivalent expression

$$
d=(q-r)\frac{q+r}{p+rc}, \qquad q=\sqrt{x^2+y^2}.
$$

Take the earliest impact. For a unit normal n at the contact, the reflected
velocity is v − 2(v · n)n. This reverses the normal component, preserves the
tangential component and keeps the speed constant. In the example, the first
contact is (−0.4, 0.3) with normal (−0.8, 0.6). The particle leaves with
velocity (−0.28, 0.96) m/s.

- At an impact time the state contains the **outgoing** velocity. A boundary
  start pointing into the disc or out through a wall is invalid.
- A tangent touch has zero impulse and is skipped. Motion along a wall is
  allowed. Simultaneous impacts at a corner reverse both components.
- The numerical convention uses ε = 64 × 2⁻⁵². Offsets |z| ≥ 1 − ε count as
  grazing. A radial discrepancy of εr is allowed at the disc. Wall distances
  within ε times the larger of 1 m and the first wall distance count as a
  corner. An endpoint short of an impact by at most ε times its flight time
  includes the impact. Avoid relying on the last few bits near these cases.
- A single call handles up to 100,000 impacts per trajectory. Split long
  intervals if time subtraction stops making progress or the limit is reached.

## Interpret the separation

Measure phase-space distance with a one-second velocity scale,
D² = |Δposition|² + (1 s)² |Δvelocity|². The growth rate is
(log D(t) − log D(0))/t in s⁻¹. Both distances must be positive.
For the example above the rate is about 0.894292 s⁻¹ with the disc and zero
without it. A positive rate over one interval cannot establish chaos. In
particular, an observation between two nearly simultaneous reflections can
show a large velocity difference that vanishes just after the second impact.
Vary the observation time and perturbation size before drawing conclusions.

## Reproduce the checks

Run the suites independently from the repository root.

```sh
node --test tests/billiards.test.mjs
python3 -m unittest discover -s tests -p 'test_billiards.py'
rustc --test rust/billiards.rs -o /tmp/cmkit-billiards-tests && /tmp/cmkit-billiards-tests
julia tests/billiards.jl
wolframscript -file tests/billiards.wl
python3 symbolic/billiards.py
lean lean/Billiards.lean
```

[SymPy](../symbolic/billiards.py) composes the specified reflection maps,
checks the four-impact state at 4 s exactly and evaluates the two nine-impact
paths at 8 s with 50-digit arithmetic. The numerical suites compare the growth
rate within 10⁻⁶ s⁻¹. JavaScript, Python, Rust and Julia also check speed
drift below 2 × 10⁻¹² m/s over 1,000 impacts for this start.

[Lean](../lean/Billiards.lean) verifies the rationalised disc intersection
and proves that every earlier point along the incoming ray is outside the
disc. A reflection reverses normal velocity, preserves tangential velocity
and is its own inverse. The proof of speed conservation covers any finite
sequence of unit normals. These results assume exact arithmetic. Numerical
roundoff can still change a long trajectory.
