# Particle–grid liquids

`createHybridFluid2D` advances inviscid liquid markers in a rectangle with a
free surface. Its grid follows the [2D flow layout](flow2d.md) with SI units,
positive y upwards and pressure at cell centres. Each marker has mass per
unit depth ρh² for nominal particle spacing h.

```js
import { createHybridFluid2D } from '@tonyxtyan/cmkit/fluids';

const positions = Array.from({ length: 96 }, (_,i) =>
  [(i % 8 + 0.5)/20, (Math.floor(i/8) + 0.5)/20]);
const sim = createHybridFluid2D({ nx: 10, ny: 10, positions, method: 'apic' });
sim.step(0.25);
const { grid, momentum } = sim.snapshot();
console.log(grid.maxDivergence, momentum);
```

Give `nx, ny` and an array of 1–65,535 initial `positions` as [x,y] pairs.
The grid accepts `width, height, periodic, tolerance, maxIterations` as in
the 2D flow solver. Supply optional initial `velocities` in m/s, constant
`acceleration` (default [0,−9.81] m/s²), `density` (1000 kg/m³) and
`spacing` (half the shorter cell side, at most one such side).
Non-periodic walls stop normal motion at half a particle spacing. Start
with several markers per occupied cell.

## Transfers

The same quadratic B-spline weights scatter momentum to faces and gather
velocities. In each coordinate their sum is 1, first moment about the
particle is 0 and second moment is Δx²/4. These identities hold on an
unbounded grid and across periodic seams using local offsets.

| Method | Velocity returned to each particle |
| --- | --- |
| `pic` | Interpolated projected grid velocity. Repeated averaging damps unresolved motion. |
| `flip` | Old particle velocity plus interpolated grid increment. Set `flipRatio` in [0,1] to blend with PIC, default 1 for pure FLIP. |
| `apic` (default) | Interpolated velocity and an affine field for the next scatter. Optional `affine` rows are [∂ₓu, ∂ᵧu, ∂ₓv, ∂ᵧv] in s⁻¹, initially zero. |

For APIC scatter v + C(xface − xmarker). Recover each column of C by
the corresponding first moment of face velocity divided by Δx²/4 or
Δy²/4. Wall stencils clamp at the edge and therefore lose some accuracy.
FLIP can preserve particle noise. All three methods move positions with
the interpolated grid velocity.

## Projection and diagnostics

`step(seconds)` subdivides for travel of at most 0.4 cell lengths per
axis. `maxStep` optionally caps each interval. After adding acceleration,
solve for zero divergence in occupied cells. Impose zero normal speed at
walls and zero gauge pressure at the centres of empty cells. Extend
velocity increments two layers into air for interpolation.

`snapshot()` gives copies of the marker arrays, `time`, grid dimensions
and spacings, `mass`, `momentum`, `angularMomentum` about the origin and
`kineticEnergy`. APIC diagnostics include affine contributions via the
second moments. The `grid` is null before stepping. Thereafter it contains
the final substep's pre-advection occupancy `fluid`, projected `u, v`,
`pressure`, start `time`, `dt`, `maxDivergence` and pressure `iterations`
summed over the call. Occupancy can change while the markers move.
Particle mass is conserved. With a cell-scale free surface and no reseeding,
the occupied volume can drift and thin sheets can fragment.

`tests/hybrid-fluid.test.mjs` checks affine reproduction, angular momentum,
energy and periodic translation to 10⁻¹⁰. It checks hydrostatic pressure to
10⁻⁶ Pa, and the peak post-projection divergence in a released water column
to 2 × 10⁻⁸ s⁻¹. The [shallow water reference](fluids.md) treats a
different, depth-averaged dam-break problem.
