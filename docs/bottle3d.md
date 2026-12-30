# Bottle flips in three dimensions

Use `createBottleFlip3D` for a sealed 500 mL bottle with water moving in all
three directions, free rotation about all three axes and frictional contact
with a horizontal floor. The [planar solver](bottle.md) remains available.

```js
import { createBottleFlip3D } from '@tonyxtyan/cmkit/bottle3d';

const flip = createBottleFlip3D({ method: 'pbf', columns: 7, fill: 0.35 });
flip.step(30);
const flight = flip.snapshot();
flip.step(90);
const end = flip.snapshot();
console.log(flight.particles.x.length, flight.totals.angularMomentum);
console.log(end.firstImpact, end.body.orientation);
```

One `step()` advances 1/60 s of physical time using adaptive internal steps.
`step(n)` takes a non-negative integer number of these intervals. Simulated
time is independent of the host clock. Construct another solver to replay
a throw. No graphics, DOM, worker or network access is needed by the solver.

## Physical inputs

Use metres, kilograms, seconds and radians. World y is up. The bottle's local
+y points from the base towards the cap. Vectors are ordinary finite arrays.
The following ranges keep inputs at the scale of a hand throw.

| Option | Default | Meaning |
| --- | --- | --- |
| `position` | [0, 0.6, 0] | Empty shell centre, within 100 m of the origin, clear of or touching the floor |
| `velocity` | [0, 2.5, 0] | Combined centre velocity, magnitude at most 15 m/s |
| `orientation` | [1, 0, 0, 0] | Unit quaternion [w, x, y, z], local to world, length tolerance 10⁻¹⁰ |
| `omega` | [2, 1, 25] | Initial angular velocity in world axes, magnitude at most 50 rad/s |
| `emptyMass` | 0.025 | Shell mass, 0.01–0.5 kg |
| `fill` | 0.35 | Fraction of capacity, 0–1. Zero gives a dry control |
| `gravity` | 9.81 | Downward acceleration, 0–25 m/s² |
| `floor` | true | Set to false for uninterrupted flight |
| `friction`, `restitution` | 0.5, 0.15 | Floor coefficients, 0–2 and 0–1 respectively |
| `method` | 'pbf' | Linearised position-based fluids or 'sph' for weakly compressible SPH |
| `columns` | 7 | Integer 5–11, number of particle spacings across the widest diameter |
| `refinement` | 1 | Integer 1–4. Double it to halve the internal step limit |
| `wasm` | omitted | Optional compiled WebAssembly.Module for the fluid calculation |

`snapshot()` gives independent copies of the following data.

- `time` in seconds, `volume` in m³ and particle `spacing` in m.
  `profile` lists [height, radius] rings about the shell's local y axis,
  relative to its centre of mass, from base to cap.
- `body` gives shell `position`, `velocity`, `orientation`, `omega`, `mass`
  and the three principal moments `inertia` in local axes.
- `particles` contains one common `mass` and six Float64Arrays
  `x, y, z, vx, vy, vz` in world coordinates. Indices identify the same
  particles from frame to frame.
- `totals` contains `mass`, combined `centre`, linear `momentum`,
  `angularMomentum` about that centre, `kinetic` and gravitational
  `potential` energy. These exclude fluid compression energy.
- `contact` records any floor touch during the most recent frame.
  `firstImpact` is null until first touch, then gives the substep end
  `time`, shell `orientation`, `velocity` and `omega` before the floor impulse.
  A resting touch also counts. The backend does not classify landings.

## What the solver models

The shell is a plausible design with a bevelled base, narrow waist, shoulder,
neck and cap. Fourteen rings define a surface of revolution 65 mm across and
about 214.66 mm tall, closed by two discs. For adjacent rings of radii a, b
and height difference d, the volume is πd(a² + ab + b²)/3. Adjusting the
length of the lower cylinder gives 500 mL. The model assumes uniform mass
per unit area and zero wall thickness. Integrating r² and y² + r²/2 over
the shell gives the axial and transverse moments A and T about its centre.
Two Gauss points per side integrate these cubics exactly in real arithmetic.

Between contacts, the shell is a free symmetric top. With world angular
momentum L and unit bottle axis u, the angular velocity is
L/T + (1/A − 1/T)(L·u)u. The quaternion advances by the corresponding
precession about L and spin about local y. Shell and water both fall under
uniform gravity.

For spacing h = diameter / columns, the water starts on a cubic lattice,
filled from the local base upwards, co-rotating with the bottle. A positive
fill uses the nearest integer to the fill fraction times the number of
available sites, with at least one particle. Particle masses sum to the
filled volume times 1,000 kg/m³. A linked-cell search examines 27 cells per
particle and stores each pair within 2h once.

- Both methods sum the Wendland C² weight (1 − q)⁴(1 + 4q) at q = r/(2h)
  below 1, including self. The reference sum ρ₀ is the value on the interior
  lattice with 6 face, 12 edge and 8 corner neighbours. Equal masses and
  kernel normalisation cancel. Approaching pairs experience Monaghan
  artificial viscosity with coefficient 0.25 and regulariser 0.01h².
- **SPH** uses weakly compressible smoothed particle hydrodynamics with
  pressure c² max(ρ − ρ₀, 0) and a numerical sound speed c = 6 m/s.
- **PBF** uses a linearised position-based fluids solve. Predict the density
  as ρ + Δt Gv, with G the current density Jacobian. Two relaxed Jacobi
  passes (relaxation 0.35, compliance (ρ₀/c)²) limit compression. Freezing G
  keeps the pair impulses central. This allows larger steps at the cost of
  residual compression. The viscosity impulse uses at most 0.25h/c seconds.

In SI units, let U bound the relative speed by adding the largest particle
speed relative to shell translation to the outermost distance from the
shell centre times its angular speed. The substep limits are 0.25h/(c + U)
for SPH and 0.35h/(1 + U) for PBF. Within 20 mm of the bounding sphere
touching the floor, also limit the step to 0.25h/(1.5 + max(0, −vᵧ)) for
shell velocity v. Divide the limit by `refinement` and stop at each frame
boundary. These are numerical controls for the supported throws.

### Contact and accuracy

A water particle must remain at least h/2 from the wall. Project its centre
onto the inward offset of the profile, including circular arcs at concave
joins. Closing normal velocity produces equal and opposite impulses with the
shell's rotational inertia included. The correction to positions induces
changes in centre of mass and angular momentum. A common translation and a
rigid velocity correction undo these changes without altering relative normal
velocities. Tangential slip at the wall is free.

The lowest point of each frustum lies on an end ring. The floor solver takes
rings within 50 μm of support and applies normal and Coulomb friction impulses,
using four points on a flat end. It limits impulses that would add kinetic
energy to the shell. Impacts at or below 0.025 m/s or within 10 ms of a floor
contact have no restitution. Detection is discrete, so impact times have
substep resolution.

The model supports qualitative comparisons of sloshing and tumbling. The
bottle dimensions are synthetic. The solver omits air, surface tension,
wetting and plastic deformation. The numerical pressure and viscosity have
not been calibrated against a measured throw. Even a full bottle can have
gaps between particles. Coarse resolution, contact order and residual
compression can change the landing, and a wet bottle may jitter or creep at
rest. Check sensitivity to both `columns` and `refinement` before drawing
conclusions from a trajectory.

`npm test` checks the shape and moments by independent Simpson integration
(absolute tolerance 10⁻¹³ in SI units), particle clearance, free rotation,
density response, impacts, and momentum balance during a throw. The coupled
flight tests compare all three components of the centre, linear momentum and
angular momentum with the ballistic solution to 10⁻¹⁰ times max(1, magnitude).

## Running the benchmarks

From the repository root, Node 22 or later can run both JavaScript solvers.

```sh
node tests/benchmark-bottle3d.mjs 7 0.35 2
```

To compare the C implementations too, compile the two fluid kernels into
one optional WebAssembly module. This example uses Zig's C compiler.

```sh
zig cc -target wasm32-freestanding -O3 -ffp-contract=off -mbulk-memory \
  -nostdlib -Wl,--no-entry -Wl,--export=particles -Wl,--export=kick \
  -Wl,--export-memory -Wl,--strip-all -o bottle3d-fluid.wasm tests/bottle3d-fluid.c
node tests/compare-bottle3d-wasm.mjs bottle3d-fluid.wasm
node tests/benchmark-bottle3d.mjs 7 0.35 2 bottle3d-fluid.wasm
node tests/run-bottle3d-browser.mjs bottle3d-fluid.wasm
```

The last command serves the same benchmark on loopback. Open
`http://127.0.0.1:4177/?columns=7&fill=0.35&trials=2` in a foreground
tab. Change those three parameters to vary resolution, fill and repeats,
as on the command line. Omit the file argument for JavaScript alone.
Stop the server with Ctrl+C.

For use in Node, pass a compiled module to the factory. Each simulation
gets private WebAssembly memory, about 21 MiB with this build, to accommodate
all pairs up to 2,048 particles. JavaScript grows its pair storage on demand.

```js
import { readFile } from 'node:fs/promises';
import { createBottleFlip3D } from '@tonyxtyan/cmkit/bottle3d';

const wasm = await WebAssembly.compile(await readFile('bottle3d-fluid.wasm'));
const flip = createBottleFlip3D({ method: 'pbf', wasm });
flip.step();
```

The shell, wall and floor contacts, integration and snapshots remain in
JavaScript in all cases. The comparison script checks fluid velocities to
10⁻¹² m/s on small and large lattices up to 2,048 particles. With the build
above, the maximum difference was zero for both methods. All snapshots also
matched exactly over 120 coupled frames at six and seven columns.

## Measurements

Use **PBF with the C/WebAssembly module at seven columns** as a starting
point for a 35% fill. Six columns with JavaScript PBF also came close to
the display rate. For a full bottle, five columns gave the compiled PBF
solver more time per frame. Choose resolution explicitly so changing fill
in an experiment does not silently change the numerical method.

These measurements used a shared x86-64 Linux host (AMD EPYC 9V74),
Node 24.22.3, Chromium 156.0.8078.79 and Zig 0.17.1. Each trial was a
two-second throw with 120 calls to `step()` and `snapshot()`, including
water transfers, floor contact, state copies and diagnostics. Each method
warmed up with one whole throw before timing. The partial fills used two
measured trials, the full fills one. Compilation, setup and rendering were
excluded.

Node fps is 1,000 divided by mean compute time in ms. In Chromium we
advanced one simulation frame per `requestAnimationFrame` callback.
The last column counts completed steps per elapsed second, including the
wait for the next callback. Idle rates ranged from 55.6 to 60.3 Hz.
The 95th percentile (p95) and count above 16.67 ms show how often compute
alone used up a 60 Hz frame budget.

| Fill | Columns | Particles | Solver | Node fps | Node p95 ms | Chromium mean ms | Chromium p95 ms | Over budget in Chromium | Chromium Hz |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 35% | 7 | 152 | JS SPH | 59.6 | 39.02 | 18.88 | 33.45 | 117/240 | 45.6 |
| 35% | 7 | 152 | JS PBF | 170.2 | 12.96 | 8.99 | 19.28 | 21/240 | 57.6 |
| 35% | 7 | 152 | C/Wasm SPH | 91.9 | 22.79 | 8.65 | 16.79 | 13/240 | 59.5 |
| 35% | 7 | 152 | C/Wasm PBF | 255.0 | 9.19 | 4.42 | 10.94 | 4/240 | 59.6 |
| 35% | 6 | 92 | JS SPH | 163.7 | 12.55 | 7.55 | 17.27 | 15/240 | 56.0 |
| 35% | 6 | 92 | JS PBF | 334.1 | 7.44 | 3.68 | 11.40 | 3/240 | 59.3 |
| 35% | 6 | 92 | C/Wasm SPH | 244.2 | 9.90 | 4.13 | 11.65 | 7/240 | 57.4 |
| 35% | 6 | 92 | C/Wasm PBF | 855.3 | 3.48 | 4.29 | 16.00 | 11/240 | 57.4 |
| 100% | 6 | 263 | JS SPH | 45.2 | 43.95 | 24.04 | 51.46 | 79/120 | 38.9 |
| 100% | 6 | 263 | JS PBF | 74.0 | 29.80 | 23.33 | 51.89 | 72/120 | 37.5 |
| 100% | 6 | 263 | C/Wasm SPH | 46.0 | 48.38 | 12.74 | 29.40 | 25/120 | 52.6 |
| 100% | 6 | 263 | C/Wasm PBF | 184.4 | 12.89 | 9.03 | 20.93 | 13/120 | 54.9 |
| 100% | 5 | 128 | JS SPH | 81.3 | 31.79 | 15.87 | 31.20 | 37/120 | 46.4 |
| 100% | 5 | 128 | JS PBF | 205.9 | 12.82 | 6.99 | 18.65 | 10/120 | 58.1 |
| 100% | 5 | 128 | C/Wasm SPH | 353.2 | 5.14 | 9.06 | 24.07 | 14/120 | 54.8 |
| 100% | 5 | 128 | C/Wasm PBF | 373.6 | 8.00 | 3.11 | 8.25 | 1/120 | 60.0 |

In a separate Node sweep of compiled PBF at 35% fill, one measured throw
after one warm-up gave 106.7, 164.2, 74.8, 58.4 and 26.9 compute fps at
7–11 columns respectively (152, 229, 346, 514 and 678 particles). The
variation between seven-column runs illustrates the effect of host load.
At nine columns p95 already reached 28.0 ms despite the mean exceeding
60 fps. Across the sweep the first floor contact was at 0.6557–0.6569 s
and the shell angular speed at one third of a second ranged from 5.13 to 5.66 rad/s.
These short samples establish feasibility on this host. A rendered lab
will need its own timing on the intended devices.

### Retest with the shared particle kernel

After sharing the JavaScript kernels with [general particle fluids](particle-fluid.md),
the planar, 3D SPH and 3D PBF defaults reproduced all 90 saved frames
per throw. Both 120-frame WebAssembly comparisons again matched exactly.
The table repeats the 35% fill tests on the same host with two measured
throws per method. Idle Chromium callback rates were 47.1 Hz at seven
columns and 57.4 Hz at six. Host load varied even within a run.

| Columns | Solver | Node compute fps | Node p95 ms | Chromium mean ms | Chromium p95 ms | Over 16.67 ms in Chromium | Chromium Hz |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 7 | JS SPH | 68.6 | 27.12 | 19.00 | 40.25 | 99/240 | 44.0 |
| 7 | JS PBF | 149.9 | 14.69 | 8.51 | 20.65 | 20/240 | 54.8 |
| 7 | C/Wasm SPH | 201.9 | 8.57 | 9.32 | 18.86 | 21/240 | 58.8 |
| 7 | C/Wasm PBF | 246.0 | 8.30 | 3.66 | 9.40 | 4/240 | 58.4 |
| 6 | JS SPH | 104.7 | 20.02 | 11.15 | 24.50 | 40/240 | 55.4 |
| 6 | JS PBF | 244.6 | 8.14 | 3.90 | 10.90 | 5/240 | 58.2 |
| 6 | C/Wasm SPH | 277.9 | 10.01 | 4.23 | 12.69 | 3/240 | 59.1 |
| 6 | C/Wasm PBF | 814.2 | 3.41 | 2.86 | 9.46 | 5/240 | 57.7 |

The compiled PBF solver at seven columns (152 particles) used less than
16.67 ms for 236 of 240 frames in Chromium. The mean compute rate was
273.5 steps per second. The callback rate measured separately was 58.4 Hz.
A consistent 60 Hz display rate remains unverified.
