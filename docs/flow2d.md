# Incompressible flow in two dimensions

Use `createFlow2D` for a constant-density Newtonian fluid occupying a whole
rectangular domain, possibly with fixed obstacles. A passive concentration
field can track mixing. See [particle methods and analytical reference
flows](fluids.md) for other choices.

```js
import { createFlow2D } from '@tonyxtyan/cmkit/fluids';

const cavity = createFlow2D({
  nx: 32, ny: 32, walls: { top: 1 }, kinematicViscosity: 0.01,
  dye: (x, y) => x < 0.5 && y > 0.5 ? 1 : 0,
});
cavity.step(0.1);
const s = cavity.snapshot();
console.log(s.time, s.dyeMass, s.maxDivergence);
```

## Inputs and layout

Use SI units, x rightwards and y upwards from the lower left. Give `nx`
and `ny` cells (integers ≥ 3, at most 2²² cells total). All remaining
arguments are optional.

| Option | Default | Meaning |
| --- | --- | --- |
| `width`, `height` | 1, 1 | Physical size in m |
| `density` | 1 | Mass density in kg/m³ |
| `kinematicViscosity`, `diffusivity` | 0, 0 | Momentum and dye diffusivity in m²/s |
| `periodic` | [false, false] | Pair opposite sides along x, y respectively |
| `walls` | stationary | Tangential speeds in m/s, `top` and `bottom` along +x, `left` and `right` along +y |
| `solid(x,y)` | false | Boolean mask sampled at cell centres |
| `velocity(x,y)` | [0, 0] | Initial velocity vector sampled at face centres in m/s |
| `dye(x,y)` | 0 | Initial passive concentration at cell centres |
| `acceleration` | [0, 0] | Constant or function (x, y, t) returning two components in m/s² |
| `advection` | 'centred' | Choose 'upwind' for more dissipative momentum transport |
| `tolerance` | 10⁻⁸ | Peak divergence target in s⁻¹ |
| `maxIterations` | 4(nx + ny) | Cap per conjugate gradient solve |

Velocity normal to solid walls is zero. A reflected ghost velocity imposes
no slip for viscous flow. Dye has zero flux at walls. Internal obstacles
are stair-stepped and stationary. Moving a tangential wall requires
non-zero viscosity to entrain the fluid. Use deterministic callbacks as
the integrator may retry a stage.

`step(seconds)` advances by a positive time interval. The initial velocity
is projected before the first step. `snapshot()` copies all arrays. For
0 ≤ i < nx and 0 ≤ j < ny, use k = i + nx j.

- `u[i+(nx+1)*j]` lies at (i dx, (j+½) dy), including i = nx.
  `v[i+nx*j]` lies at ((i+½) dx, j dy), including j = ny. A periodic
  seam duplicates the first face at the far end.
- `pressure[k]`, `dye[k]` and `fluid[k]` lie at ((i+½) dx, (j+½) dy).
  The mask uses 1 for fluid and 0 for solid. Pressure in Pa starts at zero
  and then estimates the final Runge–Kutta stage's constraint pressure.
  Only gradients are significant in each connected fluid region.
- `time, nx, ny, dx, dy` describe the grid. `substeps` counts accepted steps.
  `iterations` sums pressure iterations, including retries, counting each
  direct solve once. `maxDivergence` measures the final face flux imbalance
  divided by cell area. `dyeMass` integrates concentration over area.
  `kineticEnergy` sums ρ(u²+v²) dx dy / 2 per unit depth on distinct faces.

## Numerical method

The staggered (MAC) scheme solves ∂ₜu = −∇·(u⊗u) + νΔu + a − ∇p/ρ,
∇·u = 0. Each control volume exchanges momentum through face fluxes.
The tracer uses the same normal speeds with minmod-limited reconstruction.
Both equations use centred diffusion and a three-stage strong stability
preserving Runge–Kutta step. Each stage solves −Δφ = −∇·u* and subtracts
∇φ using the same face differences. At the last stage p ≈ 3ρφ/(2Δt)
because the stage has weight 2/3.

For a full rectangle closed in y with at most 128 columns and cell aspect
ratio ≤ 100, expand the x direction in a discrete cosine basis (walls) or
real Fourier basis (periodic). At angular frequency θ the eigenvalue of
the negative x difference is 4 sin²(θ/2)/dx². The remaining y equations
are tridiagonal. Fix one pressure in the constant mode. Other domains
use diagonally preconditioned conjugate gradients with zero normal
pressure correction at walls. In either case the solver checks the
corrected divergence against twice the target, allowing for round-off.
Iteration failure or an unresolved step throws before committing the state.

The initial step estimate limits Δt times
max|u|/dx + max|v|/dy + 4 max(ν,D)(1/dx² + 1/dy²) to about 0.4, with D
the tracer diffusivity. A stage above 0.5 triggers halving. This controls
stability, not accuracy. Limit the requested interval to resolve any
rapid external forcing. Centred advection can oscillate on under-resolved
gradients. Refine the grid and check timestep sensitivity.

## Checks

`tests/flow2d.test.mjs` checks hydrostatics, disconnected compartments,
tracer conservation, Couette and Poiseuille profiles, imposed acceleration,
periodic seams and solver agreement to 2 × 10⁻¹⁰. For a unit periodic
Taylor–Green square with k = 2π m⁻¹, U = 1 m/s, ν = 0.02 m²/s and
t = 0.08 s, the maximum velocity errors were 0.00520, 0.00140 and
0.000356 m/s at 8, 16 and 32 cells per side. The test requires an error
reduction by a factor above 3.5 per doubling and checks kinetic energy
against its exponential decay.

For the longer driven cavity check run `node tests/validate-cavity.mjs`.
At Re = 100 with unit lid speed and side length, compare to the centre
values (−0.20581, 0.05454) in tables I and II of
[Ghia, Ghia and Shin (1982)](https://doi.org/10.1016/0021-9991(82)90058-4).
The test bounds the change in centre velocity from 15 to 20 s by
3 × 10⁻⁵ m/s. These are finite-time results for a singular lid corner.

| Cells per side | u at 20 s (m/s) | v at 20 s (m/s) | Vector error (m/s) |
| ---: | ---: | ---: | ---: |
| 16 | −0.189721 | 0.057348 | 0.01633 |
| 24 | −0.199990 | 0.057198 | 0.00640 |
| 32 | −0.203944 | 0.057297 | 0.00333 |
