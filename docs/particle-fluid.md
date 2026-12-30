# Free surfaces with particles

Use `createParticleFluid` from `@tonyxtyan/cmkit/fluids` for an equal-mass
liquid in two or three dimensions. The [planar](bottle.md) and
[3D](bottle3d.md) bottles use the same JavaScript kernel with their own
coupled shell dynamics. Their launch controls and defaults are unchanged.

```js
import { createParticleFluid } from '@tonyxtyan/cmkit/fluids';

const h = 0.01;
const positions = Array.from({ length: 200 }, (_,i) =>
  [(i % 20 + 0.5)*h, (Math.floor(i/20) + 0.5)*h]);
const water = createParticleFluid({
  positions, spacing: h, bounds: [[0,0],[0.4,0.3]], method: 'dfsph',
});
water.step(1/60);
const s = water.snapshot();
console.log(s.centre, s.maxCompression, s.maxCompressionRate, s.converged);
```

## Inputs and output

Supply an array of distinct initial `positions` in metres. Each row has
two or three components. Optional `velocities` in m/s have the same layout
and default to zero. Choose `spacing` h in m at the initial lattice scale.
Particle mass is ρ₀hᵈ for d dimensions. Quantities in 2D are per metre
normal to the plane. Use 1–65,535 particles, leaving a half-spacing gap to
walls. Memory also depends on the number of neighbours. Excessively dense
clusters can exhaust the pair cache.

| Option | Default | Meaning |
| --- | --- | --- |
| `method` | 'dfsph' | Also 'sph' or 'pbf' |
| `gravity` | 9.81 | Acceleration downwards along −y, m/s² |
| `density` | 1000 | Reference density ρ₀ in kg/m³ |
| `soundSpeed` | 6 | Numerical speed c in m/s |
| `artificialViscosity` | 0.05 | Dimensionless damping of approaching pairs |
| `kinematicViscosity` | 0 | Shear diffusivity ν in m²/s |
| `surfaceTension` | 0 | Cohesion strength σ in N/m |
| `bounds` | none | Two opposite corners of a stationary box, low then high |
| `boundaries` | [] | Additional signed-distance callbacks |
| `maxWallSpeed` | 0 | Bound on absolute normal wall speeds, m/s |
| `maxStep` | automatic | Optional upper bound on internal Δt in s |
| `maxIterations` | 256 | DFSPH sweep limit per solve, with early stopping |
| `densityTolerance` | 10⁻⁴ | Predicted fractional density error for DFSPH |
| `divergenceTolerance` | 10⁻³ | DFSPH fractional density rate error in s⁻¹ |

`step(seconds)` uses positive time intervals with gravity half-kicks. The
step is limited by particle and wall travel, sound speed for SPH, artificial
viscosity, gravity, capillarity and shear diffusion. The code uses
0.25h/(U + Uwall + cSPH), 0.1h/(αc), 0.25√(h/g), 0.05√(ρ₀h³/σ) and
0.01h²/ν as conservative estimates. Reduce `maxStep` for fast forcing.

`snapshot()` copies positions, velocities, `densities` in kg/m³ and
`compressionRate` = (dρ/dt)/ρ₀. It includes time, `particleMass`, total
`mass`, `centre`, `momentum`, three-component `angularMomentum` about the
world origin, and `kineticEnergy`. `wallImpulse` is the impulse delivered
to all walls during the last call. Each solve reports its worst residual
over that call in `densityResidual` or `divergenceResidual`. Inspect
`substeps`, total `iterations` and `converged` (null outside DFSPH).
When the iteration cap binds, the solver returns the approximate state
with `converged` false. Actual `maxCompression` and `maxCompressionRate`
at snapshot time are separate from the linearised solver residuals.

## Moving and curved walls

A callback `(position, time)` returns a signed `distance` in metres,
positive on the permitted side. At contacts it must also return a unit
`normal` towards that side and optionally the wall `velocity`. For a
plane advancing in +x at 0.2 m/s use the following options in 2D.

```js
const piston = {
  maxWallSpeed: 0.2,
  boundaries: [([x], t) => ({
    distance: x - 0.2*t, normal: [1,0], velocity: [0.2,0],
  })],
};
```

A free-slip impulse cancels the relative approach speed and projection
maintains half a spacing of clearance. At simultaneous contacts, project
the incoming velocity onto the intersection of the allowed half-spaces
n·v ≥ n·vwall. Projected Gauss–Seidel updates the impulse at each wall,
allowing it to decrease to zero when another wall makes it redundant.
The solve stops at an impulse change per unit mass of 64 machine epsilons
times the largest component speed or 1 m/s, whichever is greater.
If position or velocity projection needs more than 512 sweeps, the step
fails without advancing the fluid. This can happen in very narrow wedges
or between walls that close on a trapped particle.

Supply smooth distances with valid normals near contacts. Resolve thin
features and changes in motion with small timesteps. The box includes
a layer of ghost sites in the density sum. Their offsets along a face
are integer multiples of h. Subtract overlapping layers at edges and
add the common corner in 3D. Differentiate
the same sum to obtain pressure reactions. A custom moving boundary has
contact impulses alone, so density estimates there can be low. Its motion
is prescribed. Use the bottle solvers when fluid should move a free shell.

## Pressure, shear and cohesion

The Wendland kernel and linearised position-based fluids (PBF) passes
follow the [3D formulation](bottle3d.md). The interior reference sum
uses a square lattice in 2D and a cubic one in 3D. Weakly compressible
SPH uses a one-sided pressure law. PBF uses two relaxed sweeps. Both
allow compression, especially at impact.

They also compress at rest. In still water of depth H the weight alone
gives a fractional compression near gH/c², or 5.5% at the default
c = 6 m/s and H = 0.2 m. The median peak compression in a settled 0.32 m
wide tank of 160 particles was 6.8% for SPH and 19% for PBF, whose two
sweeps stop short of the pressure solution. At c = 18 m/s these fell to
0.7% and 2.6%. DFSPH gave 1.5% and below 0.1%. For buoyancy or water
levels use DFSPH or raise `soundSpeed`, which shortens the steps.

The divergence-free SPH (DFSPH) variant applies two one-sided pressure
solves. With density sums S, reference S₀ and Jacobian G, constrain
S + Δt Gv ≤ S₀ before advection. After drift and wall projection, rebuild
neighbours and constrain Gv ≤ 0 for supported particles (S ≥ 0.98 S₀).
The same support criterion defines `maxCompressionRate`. Solve for
non-negative pressure multipliers by projected successive over-relaxation
on GGᵀ, interleaving wall impulses. For signed violation rᵢ and row
norm squared Aᵢᵢ, set λᵢ ← max(0, λᵢ + ωrᵢ/Aᵢᵢ). Take two ordinary
Gauss–Seidel sweeps (ω = 1), then use ω = 1.6 in a fixed order.
Limit correction of existing overlap by using at least 0.25h/c for
that term. Free surfaces may separate.
This controls positive divergence of mass density only. Large expansions
and density deficits at exposed surfaces remain possible.

For the optional shear and cohesion terms write g(r) = −W′(r)/r and
d = xᵢ − xⱼ. Shear adds −Cνg(r)[(vᵢ − vⱼ)·d]d/r². Choose C such that
C Σg(r)dₓ²dᵧ²/r² = 2 on the regular lattice, matching the Laplacian
of u = y². For cohesion use pair potential −2σhᵈ⁻¹ W(r)/B. Here B sums
the bonds crossing a lattice plane per surface site, so cleaving a unit
area costs 2σ at fixed spacing. All pair impulses are central and opposite.
These are discrete calibrations. An irregular droplet can show anisotropy
and excess compression. There is no air, contact angle or wetting model.

## Validation and limits

`tests/particle-fluid.test.mjs` checks free-flight momenta, wall impulse
balance and velocities in a translating wedge to 10⁻¹¹, a density
derivative to 2 × 10⁻⁷ s⁻¹, surface force against a numerical energy
derivative to 5 × 10⁻¹⁰ and shear acceleration to 10⁻⁹ in SI units.
It checks both converged and iteration-limited cases.

Run `node tests/validate-sloshing.mjs` to compare a 0.6 m wide tank of depth
0.2 m with [linear wave theory](fluids.md). The initial velocity is the
gradient of a first-mode potential with amplitude 0.02 m. Time two
same-direction crossings of the centre of mass. Linear theory predicts
a period of 0.9922 s. The particle simulations use a numerical sound
speed of 18 m/s and artificial viscosity 0.02.

| Particles | SPH period (s) | PBF period (s) | DFSPH period (s) |
| ---: | ---: | ---: | ---: |
| 108 | 0.8537 | 0.8895 | 0.8687 |
| 192 | 0.9118 | 0.9128 | 0.9090 |
| 432 | 0.9226 | 0.9544 | 0.9410 |
| 768 | 0.9196 | 0.9510 | 0.9463 |
| 1,200 | 0.9315 | 0.9632 | 0.9382 |

The first three rows run by default. Use `node tests/validate-sloshing.mjs 48 60`
for the finer grids. At 432 particles the peak sampled compressions were
1.45%, 2.89% and 0.079% respectively. The check allows 20% period error
and 10% peak compression at these coarse resolutions. Numerical damping
and the finite-amplitude initial condition affect the results. The period
errors need not decrease monotonically with spacing.

The DFSPH solves reached both tolerances in all 120 sampled frames at each
size. At 432 particles the default took 69,681 sweeps over all substeps.
In a comparison with the same initial conditions, using ω = 1.5, 1.55
and 1.6 after the first two sweeps with a 96-sweep cap took 78,749, 73,762
and 69,681 sweeps respectively. The last two reached tolerance throughout.
The chosen 1.6 is an empirical setting for this tank.

Run `node tests/validate-sloshing.mjs --iterations 32 36` to see the cost
of a tighter iteration budget. All 120 frames had at least one limited
solve and the largest rate residual was 0.0201 s⁻¹. Raising the cap to
256 brought this below 0.001 s⁻¹. The resulting period was still 5.2%
short of linear theory. This benchmark does not validate bottle landing
probabilities.
