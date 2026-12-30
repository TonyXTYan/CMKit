# Shallow water on WebGPU

Use `createWebGPUShallowWater(device, options)` with a fixed tick duration
`dt` in seconds. The solver uses the [shallow-water equations](shallow-water.md)
in one or two horizontal dimensions. The free surface must be single valued.
The model assumes small vertical accelerations and wavelengths large compared
with depth. A steep dam break tests the numerical method but can violate
these assumptions in a physical tank.

```js
import { createWebGPUShallowWater } from '@tonyxtyan/cmkit/gpu';

async function damBreak(device) {
  const water = await createWebGPUShallowWater(device, {
    nx: 320, width: 10, depth: x => x < 5 ? 1 : 0.15, dt: 0.00125,
  });
  try {
    await water.step(400);
    return await water.snapshot();
  } finally {
    water.destroy();
  }
}
```

## Inputs, outputs and limits

Use the [CPU controls](shallow-water.md#controls) with `dt` in place of
`maxStep`. The GPU uses a fixed step. Sample initial depth, horizontal
velocity and bed elevation at each cell centre in SI units. Elevation
is positive upwards. A single row skips transverse fluxes. Reflecting
boundaries reverse normal velocity. Periodic axes join opposite faces.

Await each `step(ticks = 1)` and `snapshot()`. The caller retains the device.
A snapshot gives `time` in seconds, `substeps` in the most recent non-empty
batch, `nx, ny, dx, dy`, and independent arrays `depth, bed, u, v` with x
varying fastest. It includes `volume` in m³, `momentum` and `energy` per
unit density, and the maximum wet-cell Froude number `maxFroude`.
The host evaluates these diagnostics in double precision using the
original bed datum. Snapshotting transfers 16 bytes per cell.

Use at least three columns and at most 2²² cells. Keep spacing within
10⁻⁶ to 10⁶ m, dt within 10⁻¹⁰ to 10⁴ s, gravity within 10⁻⁶ to
10⁴ m/s² and the dry threshold within 10⁻¹² to 10⁶ m. Limit absolute
bed elevations to 10⁸ m, depths to 10⁶ m and individual speeds to
10⁶ m/s. Positive initial depths must be normal float32 values.
Manning roughness n lies between 0 and 10³ in SI units. A non-zero
half-step drag coefficient dt g n² / 2 must also be normal.
These are arithmetic limits. Use scales at which surface variations
and bed differences are well resolved by single precision.

## Balance and stepping

Each of the two Runge–Kutta stages evaluates a common oriented HLL
flux on each side of every cell. Order 2 adds limited free-surface
and velocity slopes. Hydrostatic reconstruction raises both states
to the higher bed. Combining pressure flux and bed source gives the
left cell a normal pressure term

    g/2 [hL² + wR (dR − dL)(dR + dL)]

where hL is the reconstructed depth before lifting, dL and dR are
the lifted depths and wR is the right HLL weight. Exchange sides for
the right cell. The correction vanishes at rest. Using the first
wet surface as the internal elevation origin helps the stored depth
cancel its relative bed elevation exactly. Optional Manning drag uses
a half update before and after the flux steps.

The Courant number uses the maximum of |u| + 2√(gh) divided by dx,
plus the analogous y term in two dimensions, multiplied by dt.
The directional maxima can occur in different cells. The shader
accumulates them with unsigned atomic maxima on non-negative float
bit patterns. Beyond 1,024 cells it groups the maxima by lane and
combines them on the device. The limits are 0.4 initially and 0.5
at the predictor, allowing 10⁻⁶ for rounding. A negative depth
candidate, invalid state or excessive Courant number sets a fault.
Only this four-byte word is read back every batch of up to 128 ticks.
Discard a failed simulation and restart with a smaller dt.

## Checks

[The GPU tests](../tests/validate-gpu-shallow.mjs) reproduced a still
31 × 16 lake with a dry shoreline and discontinuous bed for 200 ticks
on SwiftShader 5.0.0, a software adapter. Depth and both velocity fields
remained unchanged within the test tolerance of 2 × 10⁻⁶ in SI units.
The largest velocity error against exact Manning decay was 1.06 × 10⁻⁶
m/s after 100 ticks, with tolerance 2 × 10⁻⁵ m/s.

For a periodic oblique wave the test compares both orders to JavaScript
doubles and requires field, volume and momentum errors below 5 × 10⁻⁶
in SI units. A mixed reflecting and periodic basin with friction and
a bed step must match CPU fields, energy and maximum Froude number
within 10⁻⁵ and conserve volume to 10⁻⁶ m³. A two-dimensional wetting
front checks axis symmetry within 5 × 10⁻⁵. Other cases cover dry cells,
snapshot isolation and Courant failure across distinct cells.

For the 10 m dam break above, the mean absolute depth errors against the
Ritter dry-front and Stoker wet-bed solutions at 0.5 s were as follows.

| Cells | dt (s) | Dry bed (m) | Downstream depth 0.15 m (m) |
| ---: | ---: | ---: | ---: |
| 80 | 0.005 | 0.00631 | 0.00658 |
| 160 | 0.0025 | 0.00319 | 0.00327 |
| 320 | 0.00125 | 0.00157 | 0.00166 |

The mean error must stay below 0.009 m and fall by a factor above
1.7 per doubling. The volume tolerance is 5 × 10⁻⁶ m³.
