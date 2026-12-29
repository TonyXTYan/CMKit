# Classical fluid mechanics

The existing [planar](bottle.md) and [three-dimensional](bottle3d.md) bottle
models give examples of sloshing in a moving shell. This work extends the
backend in five phases. Each phase adds an independently usable calculation,
tests against physical references, and notes on the limits of the model.
The public examples use SI units unless a lattice convention is explicit.

| Phase | Work | Checks |
| --- | --- | --- |
| I | Hydrostatics, buoyancy, continuity, Bernoulli, Reynolds number and analytical flows | Pressure integration, displacement, flux, energy and channel profiles |
| II | Two-dimensional incompressible flow on a staggered grid, projection, advection and diffusion | Divergence, Couette and Poiseuille flow, Taylor–Green decay and a driven cavity |
| III | Reusable SPH and PBF, divergence-free SPH, moving boundaries and surface tension | Conservation, density and divergence errors, capillarity and sloshing |
| IV | PIC, FLIP and APIC, lattice Boltzmann and shallow water | Transfer accuracy, channel flow, vortex shedding, waves and a dam break |
| V | Three-dimensional grids, WebGPU compute, compressible Euler flow, shock capturing and turbulence modelling | CPU comparisons, energy dissipation, a Sod shock tube and performance measurements |

## Verification

Use `npm test` with Node 22 or later. Keep hardware-dependent measurements
separate from the deterministic suite. Record the problem size, timestep,
boundary conditions and tolerances with the results. A short benchmark or a
match between implementations alone cannot establish physical accuracy.
