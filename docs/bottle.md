# Bottle flip

The JavaScript backend simulates a sealed, straight-sided bottle moving in a
vertical plane. The water can spread along the bottle, slow its spin and strike
the base during landing. Every throw uses the same equations. There is no
prescribed trajectory or landing state.

## Run a throw

```js
import { createBottleFlip } from '@tonyxtyan/cmkit/bottle';

const flip = createBottleFlip({ fill: 0.35, omega: 25.5 });
const release = flip.snapshot();
flip.step(30);
const flight = flip.snapshot();
flip.step(90);
const end = flip.snapshot();
console.log(release.body.omega, flight.body.omega);
console.log(end.firstImpact, end.body.angle / (2 * Math.PI));
```

The default launch takes about one turn to reach the floor. Try `omega: 18`
to see the shell tip onto its side, or `fill: 0` for an empty control.
These are simulated examples. Landing near an edge can be sensitive to
resolution, contact parameters and small changes in the launch.

`step()` advances **1/60 s of simulation time**. `step(n)` advances a
non-negative integer number of these intervals, including all internal
substeps. Construct a fresh simulation to repeat a throw. There is no
wall clock, random input or rendering dependency.

### Inputs

Use SI units, with positive y upwards and positive rotation anticlockwise.
All numeric inputs must be finite. The supported ranges bound the computation
to bottle-scale experiments.

| Option | Default | Meaning and range |
| --- | --- | --- |
| `fill` | 0.35 | Fraction of capacity, 0 to 1. Use 0 for a dry shell. |
| `width`, `height` | 0.066, 0.21 | Outside dimensions in m. Width 0.04–0.12, height between one and six widths. |
| `capacity` | 0.0005 | Volume in m³, 0.0001–0.003. The default is 500 mL. |
| `emptyMass` | 0.025 | Shell mass in kg, 0.01–0.5. |
| `position` | [0, 0.6] | Shell centre in m, within 100 m of the origin. Start clear of or touching the floor. |
| `velocity` | [0, 2.5] | **Combined centre-of-mass** velocity in m/s, magnitude at most 15. |
| `angle`, `omega` | 0, 25.5 | Angle from upright in rad (±100) and spin in rad/s (±50). |
| `gravity` | 9.81 | Downward acceleration in m/s², 0–25. |
| `floor` | true | Enable the horizontal plane y = 0. Set to false to extend free flight. |
| `restitution`, `friction` | 0.15, 0.5 | Floor restitution 0–1 and Coulomb coefficient 0–2. |
| `columns` | 9 | Integer 4–24. Increase for finer spatial resolution. |
| `refinement` | 1 | Integer 1–4. Set to 2 to halve the maximum internal time step. |

### State

`snapshot()` returns independent copies. Positions and velocities are in the
inertial frame. Water initially occupies rows from the bottle base and
co-rotates with the shell. A tilt at release rotates that initial distribution too.

- `time` is in seconds. `width`, `height` and `spacing` are in metres.
- `body` contains `x, y, vx, vy, angle, omega, mass, inertia` for the empty
  shell. The angle is unwrapped. The shell's initial velocity depends on the
  offset between its centre and the combined centre of mass.
- `particles` contains four matching `Float64Array` values `x, y, vx, vy`
  and one common particle `mass`. The arrays are empty for a dry bottle.
- `totals` gives the whole system's `mass`, `centre`, linear `momentum`,
  `inertia` and `angularMomentum` about the moving centre of mass, `kinetic`
  energy and gravitational `potential` energy relative to y = 0. The two
  energies omit fluid compression energy. Dissipation is intentional.
- `contact` records any floor contact during the last 1/60 s interval.
  `firstImpact` is null until the first detected floor contact, then gives
  `time, angle, vy, omega` immediately before the floor impulse. An initial
  resting touch also counts on the first step. Detection occurs at substep
  ends, so contact times are approximate.

## Model and checks

The thin shell has uniform mass per unit perimeter. Summing the four rods'
moments about the shell centre gives I = M(width + height)²/12. Water mass
is 1000 kg/m³ times capacity times fill. Capacity sets the effective depth
of the planar model. With spacing h = width / columns, the full lattice
has columns × floor(height / h) particles. Round the filled count to the
nearest integer, with at least one for a positive, representable water mass.
The default has 88 particles. Very small fills can represent only a few
moving masses and cannot resolve a surface.

The fluid uses weakly compressible smoothed particle hydrodynamics (SPH).
A cell list finds nearby pairs. For q = distance / (2h) below one the
Wendland C² weight is (1 − q)⁴(1 + 4q). Outside that radius it is zero.
The density sum includes the particle itself. The rest sum uses the four
axial and four diagonal neighbours of the initial square lattice. Common
particle mass and kernel normalisation cancel in the acceleration.

Pressure is c² max(ρ − ρ₀, 0) with numerical sound speed c = 6 m/s.
This lets the surface separate without tensile forces. Central pair forces
use the sum of both P/ρ² terms. Approaching pairs also experience Monaghan
artificial viscosity with coefficient 0.25 and squared-distance regulariser
0.01h². Each internal step is at most 0.25h / ((c + U) × refinement), where
U is the largest particle speed relative to shell translation plus the
shell's corner speed about its centre.

Free-slip walls keep particle centres half a spacing inside. A closing
contact transfers equal and opposite normal impulses. The inverse effective
mass is 1/m + 1/M + a²/I for particle mass m, shell mass M and signed normal
lever arm a. Position projection is followed by a common translation and
a small rotation of the velocity field to preserve the combined centre and
angular momentum. In flight this allows the inertia and shell spin to change
while the combined centre follows a parabola.

The floor solve couples translation and rotation at a corner or a pair of
supporting corners. A 50 µm support tolerance helps a nearly flat face
settle. Rebounds below 0.025 m/s and repeated contacts within 10 ms use zero
restitution to suppress chatter. Three further impulse passes couple the floor
reaction to the water. These contact rules approximate a rigid support.

This model resolves two-dimensional bulk sloshing. It omits neck geometry,
out-of-plane flow, air pressure, wetting, surface tension and shell deformation.
Numerical sound speed and viscosity are chosen for interactive computation.
Compression and density errors can be substantial at impact, near walls and
at high fill. Treat the results as qualitative. They have no calibration
against measured bottle throws.

Run `npm test` for the analytical dry drop, the pressure check by finite
differences of compression energy, conservation in flight, containment,
replay and landing tests. In flight the tests check momenta and the centre
trajectory to 10⁻¹⁰ times the larger of one and the expected magnitude.
The default throw is also repeated at twice the time resolution. The two
contact angles must agree within 0.15 rad and times within one frame.
These are regression tolerances for that example.

## Measure the 60 Hz budget

Run the benchmark from the repository root. The optional arguments are
columns, fill and measured trials. Each trial advances two simulated seconds,
including flight and landing. A separate throw warms up the solver.

```sh
node tests/benchmark-bottle.mjs 9 0.35 5
node tests/benchmark-bottle.mjs 9 1 3
node tests/benchmark-bottle.mjs 7 1 3
```

The timer covers stepping and copying a snapshot. Initialisation, transfer
to another thread and rendering are excluded. A 60 Hz application has
16.67 ms for the entire frame. Check the tail times on the target hardware.

| Node | Columns | Fill | Particles | Mean ms | p95 ms | Frames over 16.67 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 24.22.3 | 9 | 35% | 88 | 2.55 | 5.15 | 2 / 600 |
| 22.24.0 | 9 | 35% | 88 | 3.07 | 6.41 | 5 / 600 |
| 24.22.3 | 9 | 100% | 252 | 9.98 | 21.08 | 38 / 360 |
| 24.22.3 | 7 | 100% | 154 | 3.35 | 6.84 | 1 / 360 |

These sample runs used Linux x64 on an AMD EPYC 9V74. Host scheduling and
runtime pauses affect individual frames. For a sweep through high fills,
try seven columns throughout the comparison to keep the same spacing.
Higher resolutions and smaller time steps can exceed the budget.
