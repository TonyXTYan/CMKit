# Compressible ideal-gas flow

Use `createEulerFlow` for inviscid shocks, rarefactions and contacts.
The solver runs in one, two or three dimensions. For a one-dimensional
discontinuity, `gasRiemann` also supplies the exact non-vacuum solution.

```js
import { createEulerFlow, gasRiemann } from '@tonyxtyan/cmkit/fluids';

const left = { density: 1, velocity: [0], pressure: 1 };
const right = { density: 0.125, velocity: [0], pressure: 0.1 };
const exact = gasRiemann(left, right);
const tube = createEulerFlow({ nx: 400, initial: x => x < 0.5 ? left : right });
tube.step(0.2);
const { density, time, dx } = tube.snapshot();
const i = 300;
console.log(density[i], exact.sample(((i+0.5)*dx-0.5)/time).density);
```

## Grid and controls

Use SI units throughout, with x, y and z increasing from zero. The
`initial(x,y,z)` callback supplies positive density (kg/m³), one velocity
component (m/s) per active axis, and positive absolute pressure (Pa).
Use at least three cells per active axis and at most 2²¹ cells in total.
Give `nx`, add `ny` for 2D and `nz` for 3D. Inactive axes have one cell.
`width, height, depth` in m each default to 1, including the span of an
inactive dimension when integrating total quantities.

- `gamma` is the constant heat capacity ratio, default 1.4 and greater
  than one. Pressure is (γ−1)(E−ρ|u|²/2), with E total energy per volume.
- `solid(x,y,z)` optionally marks stationary impermeable cells. The
  faces are reflecting slip walls. Geometry follows the grid.
- Set `boundaries` by name. `left, right` are the low and high x faces,
  `bottom, top` the y faces, `back, front` the z faces. Use 'outflow'
  (zero gradient, default), 'wall', paired 'periodic', or a constant
  initial-state object to prescribe an exterior state. Zero gradient is
  approximate and may reflect waves. Prescribing all variables at a
  subsonic inlet can overconstrain the physical problem.
- `method` is 'hllc' (default) or 'hlle'. `order` selects second-order
  reconstruction (2, default) or piecewise constant states (1).
- `cfl` in (0,0.5] defaults to 0.4. `maxStep` optionally limits the
  internal interval in seconds.

`step(seconds)` uses the maximum over cells of the sum of (|uᵢ|+c)/Δxᵢ
over active axes, with sound speed c = √(γp/ρ). `snapshot()` copies
`density, pressure, u, v, w, energy` and the `solid` mask, indexed by
i + nx(j + ny k). Masked sites have zero entries. It also gives grid
counts and spacings, `time, substeps, retries, fallbackSteps`, total
`mass, momentum, totalEnergy` and `maxMach`.

## Numerical method

Reconstruct primitive variables using monotonised central slopes. Compute
one flux per face for density, momentum and total energy. The physical
normal fluxes are ρuₙ, ρuₙu + pn and (E+p)uₙ. The HLLE approximation
bounds the waves using both acoustic cones and Roe-averaged speeds.
HLLC restores a contact by matching velocity and pressure across the
middle wave. It uses the HLLE flux when its intermediate pressure or
wave ordering is inadmissible.

Two strong stability preserving Runge–Kutta stages advance the conserved
variables. If a stage loses positivity or exceeds a Courant rate times
step of 0.6, retry with first-order HLLE, halving the interval if needed.
This retains the same conservative flux on either side. Resolve very
strong shocks and high Mach numbers with care. Subtracting kinetic
energy to obtain pressure can lose precision. The model omits viscosity,
heat conduction, reactions and real-gas effects.

## Exact reference and checks

`gasRiemann(left, right, gamma)` returns common star `pressure`, contact
`speed`, the left and right waves with `type, head, tail, density`, and
`sample(ξ)` for ξ = (x−x₀)/t in m/s. The two pressure curves use
isentropic invariants across fans and mass, momentum and energy jumps
across shocks. Bisection matches the two star velocities. Initial data
forming a vacuum are rejected.

Run `node --test tests/euler-flow.test.mjs`. For the Sod data above,
p* = 0.30313017805 Pa and the contact and shock speeds are 0.92745262005
and 1.75215573203 m/s respectively. The checks compare fan invariants
and shock jump conditions to 10⁻¹¹, locate the shock to two cells and
test integrated mass, energy and the pressure impulse. Mean absolute
errors at t = 0.2 s follow.

| Cells | HLLC density (kg/m³) | HLLE density (kg/m³) | HLLC pressure (Pa) | HLLC speed (m/s) |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 0.004968 | 0.005253 | 0.003510 | 0.009594 |
| 200 | 0.002587 | 0.002731 | 0.001733 | 0.004795 |
| 400 | 0.001446 | 0.001496 | 0.000891 | 0.002546 |

The suite also checks a 2D stationary shear contact, a reflecting
obstacle, strong expansion and compression, an abrupt supersonic inlet
and 3D periodic conservation. These tests cover idealised flows. They
do not establish wall drag or turbulent shock accuracy.
