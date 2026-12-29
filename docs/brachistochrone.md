# Which bead arrives first?

Release two frictionless point masses from rest at the origin in uniform gravity.
One follows a straight track and the other follows the first arc of a cycloid.
Both tracks end at (X, Y). Measure X to the right and Y **downwards** in metres.
Use X ≥ 0, Y > 0, gravitational acceleration g > 0 in m/s² and elapsed time
t ≥ 0 in seconds. At X = 0 both beads fall vertically. A horizontal chord
would leave its bead at rest, so the race excludes Y = 0.

```js
import { brachistochroneRace } from './js/cmkit.js';

const race = brachistochroneRace(3 * Math.PI / 2 + 1, 1, 1, Math.PI);
race.cycloid;      // approximately [π, 2]
race.cycloidTime;  // 3π/2 seconds
race.straightTime; // √(2((3π/2 + 1)² + 1)) seconds
```

Here the cycloid takes its bead a metre **below** the finish before it climbs
back up. Both beads have speed √(2gy) at depth y. The steeper start gives the
cycloid bead more speed early enough to repay the extra distance.

## Calling the race

All numerical versions take `(run, drop, gravity, elapsed)` in that order.
The result contains the two arrival times and the two positions `cycloid`
and `straight` as coordinate pairs. Each position stays at the target from
its own arrival onwards. All inputs and arrival times must be finite.

| Language | Entry point | Time fields | Invalid data |
| --- | --- | --- | --- |
| [JavaScript](../js/brachistochrone.js) | `brachistochroneRace` | `cycloidTime`, `straightTime` | `RangeError` |
| [Python](../python/brachistochrone.py) | `from python.brachistochrone import brachistochrone_race` | `cycloid_time`, `straight_time` | `ValueError` |
| [Rust](../rust/brachistochrone.rs) | `brachistochrone_race` | `cycloid_time`, `straight_time` | `Err` |
| [Julia](../julia/brachistochrone.jl) | `Brachistochrone.brachistochrone_race` | `cycloid_time`, `straight_time` | `ArgumentError` |
| [Wolfram Language](../wolfram/Brachistochrone.wl) | `BrachistochroneRace` | `"cycloidTime"`, `"straightTime"` | `$Failed` |

For an exact example in [SymPy](../symbolic/brachistochrone.py), use
`parametric_race(radius, angle, gravity, elapsed)` with R > 0 and terminal
angle 0 < α < 2π in radians. The result includes the `target` determined by
R and α. The example above corresponds to R = 1 and α = 3π/2.

## Travel times

The acceleration along the chord is gY/√(X² + Y²). Its bead reaches the end at
Ts = √(2(X² + Y²)/(gY)). At earlier times its position is (X, Y)(t/Ts)².

Write the cycloid as x = R(θ − sin θ), y = R(1 − cos θ). Differentiating gives
(ds/dθ)² = 2Ry. Dividing by the squared speed 2gy gives dt/dθ = √(R/g) on
the moving arc. Thus Tc = α√(R/g) and θ = αt/Tc until arrival. The bead
climbs at the end exactly when α > π, or X/Y > π/2.

For X > 0, solve X/Y = (α − sin α)/(1 − cos α). This ratio increases from
zero to infinity. Its derivative has numerator 4 sin p (sin p − p cos p)
with p = α/2. The factor sin p − p cos p starts at zero and has derivative p sin p > 0
for 0 < p < π. The same factor gives the exact time comparison

```text
gY (Ts² − Tc²) = 8 R² (sin p − p cos p)².
```

[Lean](../lean/Brachistochrone.lean) checks the endpoint algebra, both speed
identities and this comparison given the time equations. SymPy checks the
derivatives, energy and the Beltrami first integral for the travel time.
The comparison covers the two tracks here. It does not establish global
optimality among arbitrary curves or a floating-point error bound.

## Resolving extreme slopes

- For α ≤ π, bisect α up to min(π, 3X/Y). The upper bound follows since
  3(α − sin α) − α(1 − cos α) starts at zero and has the positive derivative
  numerator above. Below 0.25 radians the code expands (α − sin α)/α³
  through α¹⁰. The next term has magnitude at most 0.25¹²/15!.
- For α > π, bisect δ = 2π − α instead. The equation becomes
  √(Y/X) = sin(δ/2)/√(π − (δ − sin δ)/2). Since sin(δ/2) ≥ δ/π,
  the right side is at least δ/(π√π) > δ/6. The upper bound is
  min(π, 6√(Y/X)). On the rising arc compute the remaining angle as
  δ + α(Tc − t)/Tc to preserve the height close to the finish.

Both branches use 56 bisections and scale positions using Rα², avoiding a
large R for nearly vertical tracks. In Lean, `width` proves that n bisections
divide the initial width by 2ⁿ and `encloses` proves that a correctly bracketed
root stays inside when comparisons are exact. In double precision a midpoint
can round to an endpoint and very small differences in arrival time can disappear.

## Checks

Run the suites independently from the repository root.

```sh
node --test tests/brachistochrone.test.mjs
python3 -m unittest discover -s tests -p 'test_brachistochrone.py'
rustc --test rust/brachistochrone.rs -o /tmp/cmkit-race && /tmp/cmkit-race
julia --startup-file=no tests/brachistochrone.jl
wolframscript -file tests/brachistochrone.wl
python3 symbolic/brachistochrone.py
lean lean/Brachistochrone.lean
```

The numerical tests recover known unit cycloids with α = π and 3π/2.
Near vertical, x/X tends to (t/Tc)³ and y/Y to (t/Tc)² by the first
nonzero terms of the sine and cosine series. For X = g = 1 and Y approaching
zero, R tends to 1/(2π) with a correction of order δ³ and
Tc = √(2π) − √(2Y) + O(Y^(3/2)). The tests use relative tolerances of
10⁻¹³, or 10⁻¹² in Wolfram Language.
