# Staggered pressure projection on WebGPU

Project a face field in m/s without taking a time step. Supply a grid,
an optional cell mask and the solver settings once. Reuse the projection
for successive fields with that geometry. For a time integrator that
keeps the fields on the device, see [flow](gpu-flow2d.md) or
[particle–grid transfer](gpu-hybrid.md).

```js
import { createWebGPUProjection2D } from '@tonyxtyan/cmkit/gpu';

async function projectWave(device) {
  const nx = 32, ny = 32;
  const projection = await createWebGPUProjection2D(device, { nx, ny, periodic: [true,true] });
  try {
    const u = Float32Array.from({ length: (nx+1)*ny }, (_,k) =>
      0.25 + Math.sin(2*Math.PI*(k%(nx+1))/nx));
    const v = new Float32Array(nx*(ny+1));
    return await projection.project({ u, v }); // u ≈ 0.25, v ≈ 0
  } finally {
    projection.destroy();
  }
}
```

Use the [MAC layout](flow2d.md#inputs-and-layout) with positive y upwards.
Set `nx` and `ny` to integers at least 3, up to 2²² cells total. Both
`width` and `height` default to 1 m. Use spacings from 10⁻⁸ through 10⁸ m.
`periodic` defaults to `[false,false]`. The input on a periodic seam is
the left or bottom face. Output copies it to the opposite face. The other
outer walls are impermeable. Use finite velocities of magnitude up to
10¹² m/s per component. Rescale the units for extreme ranges.

The optional `fluid` mask holds one word per cell in x-fastest order.
One denotes liquid. Zero denotes solid for the default sealed solve, or
air at zero potential with `freeSurface: true`. Supply at least one liquid
cell. At solid faces the normal velocity is set to zero. Air-to-air
velocities are carried through unchanged, except at the outer walls.
The solver copies the inputs. Await each operation before starting the next.

Solve −Δφ = −div **u** with the cell-centred five-point stencil and
subtract the face gradient of φ. The result has `u` and `v` in float32,
the potential `phi` in m²/s, grid dimensions and spacings, the selected
`solver`, its `iterations` and the largest absolute divergence in fluid cells
in s⁻¹. Potential is zero in air and solid cells. For a single pressure
correction of duration Δt in a fluid of density ρ, the physical pressure
is ρφ/Δt. Each scaled value must be finite after centring.

### Pressure reference

With air present, the air pressure fixes the reference. A sealed solve
instead removes the arithmetic mean over all fluid cells. When obstacles
split the domain, each sealed component first needs its own reference.
Only differences within the same connected component have physical meaning.

At setup the host finds connected fluid cells through open faces, including
periodic seams. For a split domain it stores the cell order, component ends
and diagonal weights. On readback it subtracts each component's weighted
mean before the global mean. A cell with h open horizontal neighbours and
v open vertical neighbours has weight h/Δx² + v/Δy². An isolated cell
starts at zero potential before the global shift.

This matches the CPU conjugate-gradient solver. Face fluxes cancel within
each component, so the residual sums to zero there. The diagonal
preconditioner divides each residual by its cell weight. Starting from
zero, each search direction and hence the potential retain zero weighted
sum in exact arithmetic. Shifting the reported potential by a constant
within a component leaves every open-face gradient unchanged.

## Choice and stopping rules

`solver: 'auto'` uses [multigrid](gpu-multigrid.md) for compatible full
rectangles and relaxation elsewhere. Set `solver` to `'multigrid'` or
`'relaxation'` to request one explicitly. Multigrid uses `cycles` from 1 to
32, default 4. The direct solve on a small grid counts as one cycle.

Relaxation uses successive over-relaxation with weight
min(1.98, 2/(1 + sin(π/max(nx,ny)))). This is a heuristic for masked
domains. Neighbours update on alternating colours. With an odd periodic
axis, assign its last index colour 2 and the other indices alternating
0 and 1. Sum axis colours modulo three so each periodic edge connects
different colours. A workgroup can retain up to 4,096 potentials in
shared memory. Larger grids use separate dispatches between colours.

`iterations` controls relaxation sweeps, from 1 through 4,096. The default
is four times the longer dimension, clamped to [100,4096]. Multigrid
budgets of at least four cycles and even relaxation budgets of at least
128 sweeps are split in two. The second solve uses the measured divergence
of the corrected velocity. Subtracting a small correction separately
preserves differences otherwise lost in a large float32 potential.
The two potentials are added for reporting.

These are fixed budgets. Thin connections, long channels and highly
unequal grid spacings can converge slowly. Inspect `maxDivergence`,
increase the budget and check sensitivity before using the result.

## Checks

[Device tests](../tests/validate-gpu-projection.mjs) compare with the
double-precision CPU projection on periodic, sealed, masked and free-surface
grids, including isolated cells, disconnected regions and odd seams.
They check maximum component discrepancies below 5 × 10⁻⁵ m/s and
2 × 10⁻⁵ m²/s for potential, including split domains. Peak divergence must be
below 10⁻³ s⁻¹. A second zero input must return exactly zero, testing reuse.
[Host tests](../tests/gpu-projection.test.mjs) also check finite pressure
scaling and compare a stretched grid with two periodic seams and an
isolated cell to the CPU solve within 10⁻¹¹ Pa at a scale of 3 kg/(m³ s).

The example above also runs on a 128² grid. The periodic x wave has zero
mean and is the gradient of a discrete periodic potential. The projected
field is exactly the uniform translation in real arithmetic. With four
cycles on SwiftShader the maximum velocity error was 8.94 × 10⁻⁸ m/s
and divergence was 3.94 × 10⁻⁶ s⁻¹. The test bounds are 10⁻⁶ m/s and
5 × 10⁻⁵ s⁻¹ respectively.
