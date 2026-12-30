# D2Q9 flow on WebGPU

`createWebGPULattice2D(device, options)` uses the same [lattice units,
boundary conditions and collision parameters](lattice-boltzmann.md) as
`createLatticeBoltzmann2D`. It models a single low-Mach isothermal fluid.
The origin is at the lower left and positive y points upwards.

```js
import { createWebGPULattice2D } from '@tonyxtyan/cmkit/gpu';

async function cylinderForce(device) {
  const sim = await createWebGPULattice2D(device, {
    nx: 32, ny: 16, periodic: [false,true], inletSpeed: 0.035,
    obstacleBoundary: 'interpolated',
    solid: (x,y) => Math.hypot(x-15,y-8) < 3.2,
  });
  try {
    const { time, obstacleForce } = await sim.step(180);
    const { maxMach } = await sim.snapshot();
    return { time, obstacleForce, maxMach };
  } finally {
    sim.destroy();
  }
}
```

## Using the solver

Await each operation. A tick has unit duration and the lattice spacing is
one. `step(ticks = 1)` returns the accumulated time and the force on all
masked obstacles **during the last tick**. Positive components point along
the coordinate axes. External walls are excluded. Both components start at
zero. For an impulse history call `step()` once per tick.

`snapshot()` returns the same diagnostics, plus the dimensions, cell fields
`density`, `pressure`, `u`, `v` and `solid`, total mass and momentum,
kinematic viscosity and peak Mach number. Cell index i + nx j refers to
the centre (i + ½, j + ½). The pressure is ρ/3 and the sound speed is
1/√3. Velocity includes half the acceleration. Field values at solid
sites are zero.

Both collision modes accept periodic axes, halfway walls, stationary
obstacles, optional curved-link interpolation and a constant acceleration.
Alternatively prescribe a positive inlet speed with periodic y, open x,
zero acceleration and two clear columns at each end. The Zou–He inlet
and zero-difference outlet exchange mass with the surroundings. The outlet
can reflect waves. A grid with no fluid sites is invalid.

## Device arithmetic

The device stores each direction in its own plane of single-precision
values gᵢ = fᵢ/ρ₀ − wᵢ, with initial density ρ₀ and lattice weight wᵢ.
The density ratio R is 1 + Σgᵢ, and momentum in these units is
M = Σgᵢ eᵢ. This keeps small departures from equilibrium resolvable.
Use the CPU symmetric and antisymmetric relaxation rules for opposite
pairs, including the Guo force. Their zeroth and first moments prescribe
the local post-collision density ratio R and momentum M′ = M + R a.

To reduce round-off, calculate the rest population from R − 1 minus
twice the sum of the four even parts. Let oᵢ be half the difference
between opposite populations. After relaxing the diagonal odd parts,
obtain the axial ones from momentum conservation,
o₁ = M′ₓ/2 − o₅ + o₆ and o₂ = M′ᵧ/2 − o₅ − o₆.
Directions 1, 2, 5 and 6 are east, north, north-east and north-west.
These substitutions are exact over the reals for both TRT and BGK.

Each site needs one routing word in place of nine destination indices.
Two bytes encode reflections and open exits. Ordinary streaming uses
the lattice coordinates. Each population has a single writer. One
invocation handles all interpolated reflections at a site and subtracts
their change from the rest population to preserve mass.

The force on a reflected link is its outgoing direction times the sum
of its outgoing and incoming populations. The constant contribution
2wᵢρ₀ is included even where an obstacle meets an exterior wall.
The device reduces the changing part over the obstacle links on the
final tick of a call. At most twelve bytes cross back per batch of up
to 256 ticks before a snapshot. A snapshot reads all nine populations
and reconstructs the fields in JavaScript.

## Limits and tests

Allow 76 bytes per site for the two population buffers and routing flags,
24 bytes per obstacle link for geometry and force components, additional
reduction scratch and a further 36 bytes per site for snapshot staging.
The CPU also builds the initial geometry and streaming map. Each buffer
must fit the device's binding and size limits. Workgroups cover 128 sites
or obstacle links. The grid has at most 2²² sites.

Both relaxation rates must remain between zero and two in single precision.
Nonzero accelerations, rates and inlet speeds must be at least 2⁻¹²⁶
in magnitude. Keep speeds well below the failure threshold of 0.3.
Each collision checks the speed and density ratio (positive and below
10²⁰), and snapshots check the macroscopic speed and density. Destroy
and recreate the solver after a failed batch.

[Device checks](../tests/validate-gpu-lattice2d.mjs) compare BGK and TRT
against the double-precision CPU solver with periodic, closed and open
ends, both obstacle rules and a 1,024-link force reduction. The curved
periodic test sums 32 reaction impulses and compares them to the change
in fluid momentum. The channel test compares 1,600 TRT ticks to
u(y) = aₓ y (8 − y)/(2ν) with aₓ = 0.0002 and ν = 0.1.

| Maximum error | Test limit | Dawn on SwiftShader (software) |
| --- | ---: | ---: |
| Density, pressure or velocity component | 2 × 10⁻⁵ | 2.83 × 10⁻⁸ |
| Obstacle force component | 2 × 10⁻⁵ | 1.13 × 10⁻⁶ |
| Relative mass drift in closed or periodic comparisons | 10⁻⁵ | 1.85 × 10⁻⁹ |
| Curved periodic momentum balance | 2 × 10⁻⁵ | 3.52 × 10⁻⁸ |
| Channel speed | 2 × 10⁻⁶ | 8.30 × 10⁻⁸ |
