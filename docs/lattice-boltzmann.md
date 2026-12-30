# Lattice Boltzmann flow

Use `createLatticeBoltzmann2D` for isothermal, low-Mach flow past fixed
obstacles or through a channel. Quantities here are in **lattice units**
with spacing and timestep one. For a physical cell size Δx and tick Δt,
multiply physical speeds by Δt/Δx, accelerations by Δt²/Δx and kinematic
viscosity by Δt/Δx². This leaves the Reynolds number unchanged.

```js
import { createLatticeBoltzmann2D } from '@tonyxtyan/cmkit/fluids';

const channel = createLatticeBoltzmann2D({
  nx: 8, ny: 12, acceleration: [0.0001,0], relaxationTime: 0.8,
});
channel.step(5000);
const { u, maxMach } = channel.snapshot();
console.log(u[8*5], maxMach);
```

## API

Give integer `nx, ny` of at least 3. The remaining options are as follows.

| Option | Default | Meaning |
| --- | --- | --- |
| `density` | 1 | Uniform initial density |
| `velocity(x,y)` | [0,0] or inlet velocity | Two components at cell centres (i+½, j+½) |
| `solid(x,y)` | false | Boolean obstacle mask |
| `obstacleBoundary` | 'halfway' | Use 'interpolated' for the intersection of each link with a curved obstacle |
| `periodic` | [true,false] | Wrap x and y independently, otherwise apply halfway bounce-back |
| `inletSpeed` | omitted | Positive x inlet, requiring [false,true], no forcing and two unobstructed columns at each end |
| `acceleration` | [0,0] | Uniform body acceleration |
| `relaxationTime` | 0.8 | τ > ½, giving kinematic viscosity (τ − ½)/3 |
| `collision` | 'trt' | Two relaxation times or 'bgk' for one |

`step(ticks = 1)` advances an integer number of ticks. It returns the
current `time` and `obstacleForce`, the summed force on the masked solids
during the last tick, excluding exterior walls. `snapshot()` also gives
`nx, ny`, copies of `density, pressure, u, v, solid` indexed by i + nx j,
total `mass, momentum`, `kinematicViscosity` and `maxMach`. Masked sites
have zero entries. The origin is at the lower left, y upwards.

## Numerical choices

Nine populations stream along the rest, axial and diagonal directions.
Their weights are 4/9, 1/9 and 1/36 respectively. Density is their sum,
pressure is ρ/3 and velocity is population momentum divided by ρ plus half
the applied acceleration. The equilibrium in direction e is
wρ[1 + 3s + 4.5s² − 1.5|u|²], s = e·u. The Guo forcing term before
relaxation weighting is wρ[(3+9s)e − 3u]·a.

Relax symmetric and antisymmetric parts of opposite populations with
times τ and τ₋. In BGK they coincide. In TRT choose
(τ − ½)(τ₋ − ½) = 3/16 for halfway walls. Weight each force component
by 1 − 1/(2τᵢ). A population hitting a solid link reverses and transfers
twice its momentum. Optional open ends use a Zou–He uniform inlet and
copy incoming populations from the adjacent column at the outlet. This
approximate outlet can reflect disturbances and open systems exchange mass.

Keep local Mach numbers small (sound speed 1/√3) and check sensitivity
to lattice spacing, domain size and τ. The guard rejecting speeds of 0.3
or above on collision is a failure check, not an accuracy criterion.
Near τ = ½, or for poorly resolved obstacles, instability and significant
boundary errors are possible. A failed call may have completed earlier ticks.

## Curved obstacles

Both this solver and the [3D lattice](lattice3d.md) can locate a stationary
wall between cell centres. Set `obstacleBoundary: 'interpolated'` and pass
a deterministic mask such as `solid: (x,y) => Math.hypot(x-8,y-8) <= 3`.
The mask must accept fractional coordinates and return a Boolean.
The method assumes that a link from fluid to solid crosses the wall once.
Features lying entirely between fluid centres are unresolved. Leave a ring
of solid cells around a curved tank. Exterior box walls and links without
a fluid neighbour behind them retain the halfway rule.

At initialisation, bisect each crossing 36 times for its fractional
distance q from the fluid site. Use linear interpolated bounce-back
(Bouzidi, Firdaouss and Lallemand, 2001). Let A be the population heading
towards the wall after collision, B the corresponding population one
site behind, and C the population heading the opposite way at the original
site. The incoming reflected population is

- 2q A + (1 − 2q) B for q < ½,
- A/(2q) + (1 − 1/(2q)) C for q ≥ ½.

Here the change from A is also subtracted from the local rest population.
This preserves mass without affecting momentum. The force calculation
uses the sum of the outgoing and reflected populations times the outgoing
direction. At q = ½ both formulas give ordinary bounce-back.

## Channel and wake checks

`tests/lattice-boltzmann.test.mjs` compares the TRT channel above with
Poiseuille flow to 10⁻¹⁰ lattice speed, checks momentum exchange to
10⁻¹¹, and compares both collision rules against Taylor–Green decay.
For a 10-row channel with wall fractions ¼ and ¾, the interpolated
profile errors are 0.000169 and 0.0000813 respectively. Both are below
0.00018 and less than a seventh of the corresponding halfway errors.
The tests also check a curved obstacle across a periodic seam.

Run `node tests/validate-wake.mjs 10 14 18` for the longer cylinder check.
Repeat with `node tests/validate-wake.mjs --interpolated 10 14 18`.
The cylinder diameter D is 10, 14 or 18 cells, the box is 24D by 10D and
the centre is 5D from the inlet. The speed U = 0.06 and viscosity UD/100
give Re = 100. A one-time transverse perturbation breaks symmetry. After
60D/U ticks measure lift for another 50D/U. Compare upward zero crossings
with the peak of a Hann-windowed spectrum. Report St = fD/U.

| Wall | D | Spectral St | Crossing St | Mean drag coefficient | Final peak Mach |
| --- | ---: | ---: | ---: | ---: | ---: |
| Halfway | 10 | 0.1760 | 0.17588 | 1.539 | 0.145 |
| Halfway | 14 | 0.1760 | 0.17610 | 1.601 | 0.147 |
| Halfway | 18 | 0.1775 | 0.17743 | 1.556 | 0.146 |
| Interpolated | 10 | 0.1765 | 0.17646 | 1.511 | 0.144 |
| Interpolated | 14 | 0.1775 | 0.17710 | 1.518 | 0.146 |
| Interpolated | 18 | 0.1785 | 0.17835 | 1.513 | 0.147 |

The check requires agreement within 0.01 and distance below 0.025 from
the approximate unconfined value 0.167 (Roshko's low-Re relation
0.212(1 − 21.2/Re)). The frequency resolves alternating vortex shedding.
Interpolation reduced the spread in mean drag across the three grids from
0.062 to 0.007. Periodic neighbours, 10% blockage, wall placement and the
outlet affect the load. The refinement check alone cannot establish the
drag in an unbounded domain.
