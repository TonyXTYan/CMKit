# Ideal-gas Euler flow on WebGPU

Use `createWebGPUEulerFlow(device, options)` for compressible inviscid
flow in one, two or three dimensions. Set the gas state and boundary
conditions in SI units as for [the CPU solver](euler-flow.md#grid-and-controls).
The default method combines HLLC fluxes with second-order reconstruction.

```js
import { createWebGPUEulerFlow } from '@tonyxtyan/cmkit/gpu';

async function shockTube(device) {
  const left = { density: 1, pressure: 1, velocity: [0] };
  const right = { density: 0.125, pressure: 0.1, velocity: [0] };
  const sim = await createWebGPUEulerFlow(device, {
    nx: 100, dt: 0.001, initial: x => x < 0.5 ? left : right,
  });
  try {
    await sim.step(200);
    return await sim.snapshot(); // t = 0.2 s
  } finally {
    sim.destroy();
  }
}
```

## Grid, time and fields

Use at least three cells per active axis and one per inactive axis.
The maximum grid size is 2²¹ cells, subject to device limits.
Set `nx`, then `ny` for a plane and `nz` for a volume. Physical sizes
`width`, `height` and `depth` default to 1 m. Each span, including an
inactive one, counts towards integrated mass, momentum and energy.
The layout is x fastest with index i + nx(j + ny k).

- `initial(x,y,z)` returns positive `density` in kg/m³, positive
  `pressure` in Pa and a `velocity` vector in m/s with one component
  per active axis. Optional `solid(x,y,z)` marks fixed reflecting
  cells. The callbacks run on the host at cell centres during setup.
- `boundaries` accepts `left`, `right`, `bottom`, `top`, `back` and
  `front` on the active axes. Choose zero-gradient `'outflow'` (the
  default), `'wall'`, paired `'periodic'` or a constant exterior state
  in the same format as the initial data. Zero-gradient boundaries
  can still reflect waves. Specifying a full state at a subsonic inlet
  may overconstrain the flow.
- Use `gamma` for the heat capacity ratio (default 1.4), `method` for
  `'hllc'` or `'hlle'` and `order` for 2 or 1.
- Give a fixed `dt` in seconds. `step(ticks = 1)` takes an integer tick
  count. Zero ticks leaves the state unchanged. The Courant limit
  `cfl` defaults to 0.4 and must lie in (0, 0.5]. With sound speed
  c = √(γp/ρ), require Δt Σᵢ (|uᵢ| + c)/Δxᵢ ≤ cfl over active axes
  at every fluid cell. Allow for speeds after shock formation.

Await each operation. `snapshot()` derives the
[CPU snapshot fields](euler-flow.md#grid-and-controls) from a copy of the
single-precision conserved state. It uses double precision for the host
calculations. Solid cells have zero entries. `substeps` counts ticks in
the last positive step call. `retries` and `fallbackSteps` are zero.
This solver checks the initial state and both stages of every tick.
A failed stage ends the simulation. Release it and rerun with a smaller
step or more suitable scales. The CPU solver provides adaptive steps
and accepts `maxStep`.

## Algorithm and limits

The state consists of density, three momentum densities and total
energy per volume. Along each axis one invocation computes each interior
face flux, including a single shared flux at a periodic seam. A second
pass takes the differences of those same fluxes in each cell. Thus the
two cells sharing a face use equal and opposite contributions before
rounding. Slip walls transfer only normal momentum. Two such stages
form a second-order strong stability preserving Runge–Kutta step.

The [Riemann fluxes](euler-flow.md#numerical-method) use the acoustic
cones and Roe averages to bound the waves. HLLC uses HLLE locally when
the contact pressure or ordering is inadmissible. Order 2 uses monotonised
central slopes in the primitive variables. Reconstruction is piecewise
constant at walls and exterior boundaries, or when a reconstructed trace
would lose positivity in single precision. Order 1 uses constant cell
states throughout. A failed update never floors the conserved variables.

Each of three state buffers uses 20 bytes per cell. Each active axis adds
a 20-byte flux per cell, plus a terminal plane on non-periodic axes.
The device needs five storage bindings plus one per active axis. The
host reads a four-byte fault flag after at most 64 ticks.

Use grid spacings in [10⁻⁸, 10⁸] m, Δt in [10⁻¹², 10⁴] s and γ in
[1.001, 5]. Keep density within [10⁻⁸, 10⁶] kg/m³, pressure within
[10⁻⁸, 10¹⁰] Pa and absolute velocity components below 10⁵ m/s.
The initial and evolved cell states must retain at least 10⁻⁵ of
their energy as internal energy. Subtracting the kinetic energy at
high Mach numbers can lose significant precision well before that
threshold. Check step and grid refinement for the problem at hand.

## Checks

[The device checks](../tests/validate-gpu-euler.mjs) run the Sod
problem above to 0.2 s using Δt = 0.1/N s and compare all cell centres
to the exact `gasRiemann` solution. The mean absolute errors on
SwiftShader 5.0.0, a software adapter, were as follows.

| N | HLLC density (kg/m³) | HLLE density (kg/m³) | HLLC pressure (Pa) | HLLC speed (m/s) |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 0.004818 | 0.005152 | 0.003343 | 0.009248 |
| 200 | 0.002495 | 0.002665 | 0.001641 | 0.004611 |
| 400 | 0.001396 | 0.001460 | 0.000837 | 0.002427 |

Both methods placed the shock at 0.85 m. The checks require the
position within two cells, density error reduction above 1.6 per
doubling and mass, energy and pressure impulse balances within 10⁻⁶
in SI units. A z-normal tube with γ = 5/3 also checks planar symmetry
and agreement with the 1D reference to 10⁻⁵ in density and normal speed.

Further checks compare CPU and GPU fields for a stationary shear
contact, an obstacle with reflecting walls, a three-dimensional periodic
pulse, mixed exterior states, a supersonic inlet, strong expansion
and a pressure ratio of 10⁵. The maximum allowed component difference
is 2 × 10⁻⁵ times the larger of the field peak and one SI unit.
The periodic test also requires total mass, energy and each momentum
component to remain within 10⁻⁶ of their initial values.
