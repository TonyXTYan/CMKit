# Incompressible flow and dye on WebGPU

Use `createWebGPUFlow2D(device, options)` for constant-density flow on a
staggered rectangular grid. Velocity, pressure, dye and all three
Runge–Kutta stages stay on the device. Await each operation and release
the solver with `destroy()`. The caller retains the device.

```js
import { createWebGPUFlow2D } from '@tonyxtyan/cmkit/gpu';

async function cavity(device) {
  const sim = await createWebGPUFlow2D(device, {
    nx: 16, ny: 16, walls: { top: 1 }, kinematicViscosity: 0.01,
    dye: (x,y) => x < 0.5 && y < 0.5 ? 1 : 0,
    dt: 0.002, tolerance: 0.0001,
  });
  try {
    await sim.step(4);
    return await sim.snapshot(); // 8 ms of physical time
  } finally {
    sim.destroy();
  }
}
```

## Inputs

Use the [CPU grid, field and wall conventions](flow2d.md#inputs-and-layout)
in SI units. Both backends support periodic or solid boundaries per axis,
moving lids, fixed solid masks, momentum diffusion, centred or upwind
advection, and passive dye with minmod-limited fluxes and diffusion.

- Supply a fixed `dt` in seconds between 10⁻¹² and 10⁴.
  `step(ticks = 1)` advances an integer number of these steps. Zero ticks
  leaves the simulation unchanged.
- Use a two-component vector for uniform `acceleration`. For a varying
  force, provide `acceleration(x,y,t)` returning two components. It runs
  on the host at open faces at times t, t + Δt and t + Δt/2 in each
  tick. Each stage uploads the sampled field. Uniform acceleration
  needs just one upload at setup.
- The [projection solver](gpu-projection.md) accepts `solver` set to
  `'auto'`, `'multigrid'` or `'relaxation'`. Give `cycles` from 1 to 32
  for multigrid (default 4) or `iterations` from 1 to 4096 for coloured
  relaxation (default four times the longer grid dimension, clamped to
  100–4096). Auto uses relaxation for obstacles. The CPU conjugate
  gradient option `maxIterations` is unavailable here.
- Optionally set `tolerance` in s⁻¹. The solver rejects a projected
  stage whose peak absolute divergence exceeds this value, including
  at initialisation. The pressure budget stays fixed. Leaving the
  tolerance unset permits any finite residual, so inspect divergence
  before interpreting results.

Fields use single precision. Keep the grid spacing on each axis in
[10⁻⁸, 10⁸] m and the absolute values of velocity, wall speed,
acceleration, dye and diffusivities at most 10⁸ in SI units.
Nonzero field inputs must be at least the smallest normal float32.
The device needs seven storage bindings and enough memory for three
sets of fields, the mask, four neighbour indices per cell, force data
and pressure scratch buffers.

## Integration and diagnostics

Each of the three [SSP-RK3 stages](flow2d.md#numerical-method) advances
both face fields and the tracer from a common state before projecting
the velocity. One invocation owns each distinct face. Closed faces
have zero normal flux. Periodic seam duplicates are written during
projection. Reflected tangential velocities impose the specified wall
speed in the viscous stencil.

The device computes four maxima after each projection. The host checks
16 bytes per stage for field range, divergence and stability, including
the initial projection. Choose Δt so that

    Δt [max|u|/Δx + max|v|/Δy + 4 max(ν,D)(1/Δx² + 1/Δy²)] ≤ 0.4,

including tangential wall speeds. Here ν is kinematic viscosity and D
is dye diffusivity. Values above 0.5 cause rejection. After a failed
operation discard the solver. Check both grid and step refinement for
the flow of interest.

A snapshot copies `u`, `v` and `dye` into Float32Arrays and `fluid`
into a Uint8Array. The host reports the same energy per unit depth,
integrated dye, time, grid dimensions and maximum divergence as the
CPU backend. Pressure is initially zero. After stepping it is the
mean-centred final potential times 3ρ/(2Δt), in Pa, stored in a
Float64Array. Disconnected chambers use the CPU solver's
[pressure reference](gpu-projection.md#pressure-reference) on readback.
Only pressure differences within the same connected region are meaningful.
The solver rejects a non-finite scaled pressure. The stage check uses
single precision, while the snapshot recomputes divergence in double precision from the same
face values. `solver` identifies the selected algorithm. `substeps` is
the last positive tick count. `iterations` totals the sweeps or cycles
in that call, or in the initial projection before stepping.

## Physical checks

[The device tests](../tests/validate-gpu-flow2d.mjs) compare against CPU
fields to 5 × 10⁻⁶ per velocity or dye component. The dye integral may
change by at most 2 × 10⁻⁶ and the maximum divergence must remain below
5 × 10⁻⁵ s⁻¹ on these grids. Cases include a moving lid, two sealed
compartments, transport across both periodic seams, a forced shear
with acceleration linear in time and steady Couette flow. Hydrostatic
pressure in a 3 m tank must agree with ρg(1.5 − y) within 0.05 Pa.
In two separate two-cell chambers, acceleration of 1 m/s² at density
1 kg/m³ requires a 1 Pa pressure rise across 1 m. The checks require
−0.5 and +0.5 Pa in each chamber within 10⁻⁵ Pa and compare both
complete snapshots using the [backend tolerances](gpu-parity.md).

For a periodic unit square with a 1 m/s Taylor–Green vortex, wave
number 2π m⁻¹ and ν = 0.02 m²/s, advance 20 steps of 1 ms.
Compare with the analytical decaying vortex. On SwiftShader 5.0.0
(a software adapter), the maximum component errors at 8², 16² and 32²
cells were 0.00143, 0.000384 and 0.000098 m/s. The test requires a
reduction by more than 3.5 per doubling and bounds the error in
kinetic energy by 0.06/N² J per metre for N cells per side.
