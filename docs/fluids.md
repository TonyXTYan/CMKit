# Classical fluid mechanics

Import the calculations from `@tonyxtyan/cmkit/fluids` or the package
root. Use SI units except in the lattice solvers, which count lengths
in cells and time in ticks. For a rotating shell with two-way fluid
coupling see the [planar](bottle.md) and [3D](bottle3d.md) bottles.

| Phase | Choose a method | Independent checks |
| --- | --- | --- |
| I | [Hydrostatics and analytical flows](#i-hydrostatics-and-analytical-flows) for pressure, buoyancy, flux and flow profiles | Integrated force, flux, energy and momentum |
| II | [Incompressible 2D grids](flow2d.md) for viscous flow and dye mixing | Divergence, Couette and Poiseuille flow, Taylor–Green decay and a driven cavity |
| III | [SPH, PBF and DFSPH](particle-fluid.md) for a 2D or 3D free surface with moving walls | Conservation, density and divergence errors, capillarity and sloshing |
| IV | [PIC, FLIP and APIC](hybrid-fluid.md) for free-surface liquids on a 2D grid | Transfer accuracy, hydrostatics and conservation |
| IV | [2D lattice Boltzmann](lattice-boltzmann.md) for low-speed obstacle flows | Channel profile and cylinder wake frequency |
| IV | [Shallow water](shallow-water.md) for depth-averaged waves and floods | Lakes at rest, wave speed and a dam break |
| V | [Compressible Euler](euler-flow.md) for shocks in an ideal gas in 1D, 2D or 3D | Exact Riemann solution, shock jumps and a Sod tube |
| V | [3D lattice Boltzmann](lattice3d.md) for CPU or WebGPU flow with optional Smagorinsky eddy viscosity | Shear decay, pipe flow, energy dissipation and CPU–WebGPU agreement |

## Verification

Run `npm test` with Node 22 or later. No dependencies or GPU are required.
For longer physical comparisons, run the following from the project root.

```sh
node tests/validate-cavity.mjs
node tests/validate-sloshing.mjs
node tests/validate-wake.mjs 10 14
node tests/validate-wake.mjs --interpolated 10 14
node tests/validate-pipe.mjs
```

The individual guides give the units, grid sizes, boundaries, measured
errors and tolerances. [WebGPU checks and timings](lattice3d.md#optional-webgpu-checks)
are separate. A short benchmark or a match between implementations alone
cannot establish physical accuracy.

## I. Hydrostatics and analytical flows

Use metres, seconds, kilograms and pascals. Elevation increases
upwards. A positive gravity argument gives the magnitude of the downward
acceleration, defaulting to 9.81 m/s².

```js
import { floatingSphere, bernoulli, channelFlow } from '@tonyxtyan/cmkit/fluids';

const ball = floatingSphere(0.05, 0.2, 1000);  // radius, mass, fluid density
const throat = bernoulli({ density: 1000, pressure: 101325, velocity: 1,
  area: 0.004, outletArea: 0.001 });            // 4 m/s and 93825 Pa
const centre = channelFlow(0.005, { height: 0.01, viscosity: 0.001, gradient: -2 });
console.log(ball.depth, throat.pressure, centre.velocity);
```

### Pressure, displacement and transport

- `hydrostaticPressure(density, depth, gravity, surfacePressure)` gives
  p₀ + ρgh. Surface pressure defaults to zero for gauge readings.
  `buoyancy(density, displacedVolume, gravity)` gives the upward force ρgV.
- `floatingSphere(radius, mass, density)` solves πh²(R − h/3) = m/ρ by
  bisection of the smaller cap. The result has `depth` from the waterline
  to the bottom, `displacedVolume` and `state`. For `neutral` or `sinks`,
  the depth is the diameter at first full immersion. Air buoyancy, menisci
  and dynamic forces are neglected.
- `volumeFlux(area, meanVelocity)` gives the signed volume rate Q = Av.
  `bernoulli` uses Q to find the outlet velocity, then conserves
  p/ρ + v²/2 + gz with optional `rise` and `gravity`. This assumes uniform
  section velocities, steady incompressible flow and no losses or pumps.
  Check the resulting absolute pressure against vapour pressure separately.
- `reynoldsNumber(density, velocity, length, viscosity)` gives ρ|v|L/μ.
  The dynamic viscosity μ is in Pa s. The kinematic viscosity ν = μ/ρ
  used by the grid solvers is in m²/s.

### Reference solutions

- `channelFlow(y, {height, viscosity, gradient, lower, upper})` integrates
  μu″ = dp/dx between no-slip plates at 0 and H. Add the linear wall
  speed profile to −(dp/dx)y(H − y)/(2μ). The signed gradient and wall
  speeds default to zero. The result contains `velocity`, `shear` = μu′,
  `mean` and `fluxPerWidth` in m²/s.
- `pipeFlow(r, {radius, viscosity, gradient})` solves the axisymmetric
  version μ(ru′)′ = r dp/dx with regular centre and stationary wall.
  Its parabolic profile is −(dp/dx)(R² − r²)/(4μ), with mean half
  the centre speed. The result gives `flux` in m³/s in place of flux per
  width. Both profiles assume steady, fully developed laminar flow.
- `cylinderFlow(x, y, {radius, speed, circulation})` gives the exterior
  inviscid velocities `u, v` and pressure coefficient `cp`. Superpose a
  uniform stream U along +x, a doublet cancelling the normal velocity on
  the circle, and a vortex Γ/(2πr) positive anticlockwise. Γ defaults to
  zero. This potential flow has no separation or viscous drag.
- `taylorGreen2D(x, y, time, {speed, waveNumber, kinematicViscosity, density})`
  returns `u, v, pressure, vorticity`. On a periodic square use
  A = U exp(−2νk²t), u = A sin(kx) cos(ky), v = −A cos(kx) sin(ky)
  and zero-mean p = ρA²(cos(2kx) + cos(2ky))/4. Density defaults to 1.
- `sloshingMode({width, depth, mode, gravity, surfaceTension, density})`
  returns `waveNumber` k = mode × π/width, `omega` in rad/s and
  `period` in seconds. The linear dispersion relation is
  ω² = (gk + σk³/ρ) tanh(k × depth). Defaults are the first mode, zero
  surface tension σ in N/m and ρ = 1000 kg/m³. This assumes small waves
  in a stationary rectangular tank, inviscid water and freely moving
  contact lines. A bottle has a different spectrum.

`tests/fluids.test.mjs` integrates pressure over immersed rings, flux over
cross-sections and lift around the cylinder. Checks use 10⁻¹² times the
larger of one and the reference magnitude unless specified. Centred
differences at spacing 10⁻⁴ check the Taylor–Green momentum residual
to 10⁻⁷ and divergence to 10⁻¹⁰. The dispersion checks include both
shallow and deep limits.
