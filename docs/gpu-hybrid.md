# Particle–grid liquids on WebGPU

`createWebGPUHybridFluid2D(device, options)` advances an inviscid liquid
in a rectangular tank. It shares the [CPU solver's](hybrid-fluid.md)
marker coordinates, quadratic B-splines, free-surface model and SI units.
Coordinates increase rightwards and upwards. In two dimensions the mass
ρh² per particle is per unit depth, with density ρ and spacing h.

```js
import { createWebGPUHybridFluid2D } from '@tonyxtyan/cmkit/gpu';

async function releaseColumn(device) {
  const positions = Array.from({ length: 96 }, (_, i) =>
    [(i % 8 + 0.5)/20, (Math.floor(i/8) + 0.5)/20]);
  const sim = await createWebGPUHybridFluid2D(device, {
    nx: 10, ny: 10, positions, method: 'apic', dt: 0.01,
  });
  try {
    await sim.step(25);
    const { time, positions, grid } = await sim.snapshot();
    return { time, front: Math.max(...positions.map(p => p[0])), divergence: grid.maxDivergence };
  } finally {
    sim.destroy();
  }
}
```

## Configuration and results

Choose `method` from `'pic'`, `'flip'` or `'apic'` (default). Give one to
65,535 initial `positions` as [x,y] pairs. The CPU options `velocities`,
`affine`, `flipRatio`, `density`, `spacing`, `acceleration`, `width`, `height`
and `periodic` have the same meanings. Non-periodic walls stop outward
normal motion at half a marker spacing. A periodic axis uses positions
from zero up to but excluding the domain length.

Supply the fixed tick duration `dt` in seconds. Await `step(ticks = 1)` and
`snapshot()` separately. Each projected grid speed component must satisfy
|u| Δt / Δx ≤ 0.4 or |v| Δt / Δy ≤ 0.4 respectively, allowing 10⁻⁶
for round-off. The device checks this condition on all faces after
extension. On failure, destroy the solver and restart with a shorter step.
The CPU options `maxStep` and `maxIterations` are unsupported.

Both `solver: 'auto'` and `'relaxation'` use coloured relaxation for
the changing occupancy mask. Each tick performs `iterations` sweeps, an
integer from 1 to 4,096. The default is four times the larger grid dimension
clamped to [100, 4,096]. Increase it if the measured divergence is too high.
Large grids and elongated cells can need more sweeps.
Optional `tolerance` (10⁻³⁰ to 10³⁰ s⁻¹) rejects a batch if the absolute
divergence in an occupied cell exceeds that bound on any tick. The number
of sweeps stays fixed.

Snapshots include marker state, time, total mass, momentum, angular momentum
and kinetic energy. The last two include affine contributions for APIC.
The `grid` field starts as null, then describes the last tick just before
marker advection. It contains face velocities `u` and `v`, occupied cells
`fluid`, `pressure` in Pa, `maxDivergence` in s⁻¹, start `time`, `dt`,
`solver` and the total `iterations` in the last positive step call.
Pressure is zero at air cell centres. A full tank uses zero mean pressure.

## Device algorithm

1. Compute a cell index per marker. [Stable radix sorting](gpu-sort.md)
   groups markers in each occupied cell by their original index.
2. Each staggered face visits up to twelve cell bins. It accumulates
   weighted marker momentum and divides by the total weight. For APIC
   it includes the affine velocity at that face. At a clamped edge the
   zeroth and first moments include any folded ghost weights. Each face
   has a single writer.
3. Add the acceleration impulse and solve for the pressure gradient that
   cancels divergence in occupied cells. Extend the velocity **increment**
   through two layers of air, reading the preceding layer on each pass.
4. Each marker interpolates nine faces per component. PIC stores the
   interpolated velocity. FLIP adds the interpolated increment to the
   previous velocity and blends with PIC. APIC also recovers the affine
   coefficients from the first moments. All three advect with the PIC
   velocity. Occupancy and the sorted bins are rebuilt on the next tick.

Only an error flag is read per batch until a snapshot. The kernels require
seven storage bindings, workgroups of 128 invocations, cell lengths from
10⁻⁸ to 10⁸ m and tick durations from 10⁻¹⁰ to 10⁵ s. Acceleration,
velocity and affine components must have magnitude at most 10¹² in SI
units. Single precision must resolve the wall offset and periodic endpoint.
Choose physically consistent scales within these arithmetic guards.
The grid approximates the interface at cell resolution. Marker mass stays
fixed while occupied volume can change.

## Checks

[The device tests](../tests/validate-gpu-hybrid.mjs) compare a 10 × 10 dam
release with the CPU reference over 25 ticks of 0.01 s. The following
maximum component errors at 0.25 s were measured on Dawn with the SwiftShader
software adapter. The divergence column reports the maximum absolute
divergence in occupied cells.

| Method | Position (m) | Velocity (m/s) | Pressure (Pa) | Divergence (s⁻¹) |
| --- | ---: | ---: | ---: | ---: |
| PIC | 1.80 × 10⁻⁷ | 4.47 × 10⁻⁷ | 0.00154 | 5.97 × 10⁻⁷ |
| FLIP | 1.53 × 10⁻⁷ | 6.82 × 10⁻⁷ | 0.00287 | 1.20 × 10⁻⁶ |
| APIC | 1.60 × 10⁻⁷ | 1.13 × 10⁻⁶ | 0.00137 | 1.20 × 10⁻⁶ |
| Test limit | 2 × 10⁻⁶ | 2 × 10⁻⁵ | 0.1 | 2 × 10⁻⁵ |

The hydrostatic check compares the pressure to ρg times depth below the
first air cell centre, within 0.01 Pa. A trace-free affine field on a
10 × 12 grid must reproduce its derivatives to 2 × 10⁻⁵ s⁻¹. Other tests
cover periodic transport, mixed PIC/FLIP velocities, wall impermeability,
marker mass and rejection of an excessive step.
