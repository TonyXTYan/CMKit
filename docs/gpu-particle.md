# Free-surface particle flow on WebGPU

Use `createWebGPUParticleFluid(device, options)` from
`@tonyxtyan/cmkit/gpu` for a liquid with prescribed walls in two or three
dimensions. The device holds particle state, neighbour lists, pressure
data and scratch space. Await each operation. After a failed step discard
the solver and start from fresh initial data.

```js
import { createWebGPUParticleFluid } from '@tonyxtyan/cmkit/gpu';

async function pushColumn(device) {
  const h = 0.01;
  const positions = Array.from({ length: 72 }, (_,i) =>
    [(i%12 + 0.5)*h, (Math.floor(i/12) + 0.5)*h]);
  const water = await createWebGPUParticleFluid(device, {
    positions, spacing: h, method: 'pbf', dt: 0.00025,
    bounds: [[-0.1,0],[0.4,0.3]],
    planes: [{ normal: [1,0], offset: 0, velocity: [0.2,0] }],
  });
  try {
    await water.step(20);
    return await water.snapshot(); // 5 ms of physical time
  } finally {
    water.destroy();
  }
}
```

## Fixed ticks

One `step(ticks = 1)` call advances an integer number of fixed `dt` steps
in seconds. Zero ticks leaves the state unchanged. Keep `dt` between
10⁻¹² and 10³ s and below the stability limits for your problem.
Use the [CPU input conventions](particle-fluid.md#inputs-and-output)
for `positions`, `velocities`, `spacing`, `method`, `density`, `gravity`,
`soundSpeed`, `artificialViscosity`, `kinematicViscosity`, `surfaceTension`
and `bounds`. The solver subtracts the midpoint of the initial particle
extents from particles and walls before conversion to single precision.
Centres must remain distinct in that frame. Snapshots restore the world
coordinates, including the reference for angular momentum.
Spacing h lies in [10⁻⁶, 10³] m and the numerical sound
speed in [10⁻³, 10⁴] m/s. In 2D mass and momenta are per metre of depth.

The default is DFSPH. Use `iterations` from 1 to 256 (default 12) for
each of its two fixed-budget pressure solves. PBF always uses two sweeps.
SPH uses an explicit pressure force. Set `capacity` from 1 to 1024
(default 64) for the maximum number of other particles at distance
≤ 2h, including those at zero kernel weight. See the
[pressure algorithm and memory requirements](gpu-particle-kernel.md).
The CPU solver's adaptive step, stopping tolerances and arbitrary boundary
callbacks are unavailable here.

Choose `dt` using the [same travel, sound, gravity, shear, cohesion and
artificial viscosity estimates](particle-fluid.md#inputs-and-output) as
the CPU solver. Wall speed is the maximum absolute normal plane speed.
Initial travel and the velocity used for each drift are checked.
A stability estimate can still miss rapid changes of force.
Reduce `dt` and repeat to check sensitivity. Keep world and local particle
coordinates and world plane offsets within 2¹⁹h and speeds below 10⁶ m/s.
The solver reads back a four-byte fault word after each batch and rejects
excessive travel, invalid states, unresolved contacts and neighbour overflow.
Each tick checks the post-drift centres too. SPH and PBF reuse those
neighbour and density rows for the next tick.

## Box and planes

The optional stationary box contributes the same layer of ghost sites as
the CPU solver. The density calculation subtracts duplicate edge sites
and restores corners. The derivative of that sum supplies the pressure
reaction. Gravity acts in two half steps along −y.

Use up to eight additional `planes` with unit inward `normal` n,
initial signed `offset` in metres and optional constant `velocity` u
in m/s. The permitted region at time t satisfies

    n · position ≥ offset + (n · u)t + h/2.

Each plane allows free slip. Only the normal component of its velocity
affects motion. Planes contribute contact impulses alone, so particles
near an isolated plane can have reduced density support. The clock for
moving planes is limited to 2²³ ticks. Use smaller coordinates and
shorter runs when the per-tick displacement approaches float32 rounding.

At simultaneous contacts a projected Gauss–Seidel solve enforces
n · v ≥ n · u for each contacting plane, allowing redundant impulses
to decrease to zero. DFSPH repeats this projection after every pressure
iteration. Position and velocity projection allow 256 sweeps each.
The position tolerance scales with h and the local coordinates at the
contact, up to 10⁻⁴h. A very large domain can still make individual
displacements too small to represent. Check that the local float32
spacing is small relative to the wall clearance and displacement.
The velocity tolerance is 10⁻⁶ times the greatest of 1 m/s, the incoming
speed and the greatest wall speed.

## Snapshots and accuracy

A snapshot reads positions and velocities. It measures densities,
compression rates and other [physical diagnostics](particle-fluid.md#inputs-and-output)
on the CPU in double precision. Inspect `maxCompression` and
`maxCompressionRate` and vary the iteration budget to check DFSPH.
There is no convergence flag or residual-based stopping rule. With walls,
a copy of pre-step velocities lets the snapshot infer `wallImpulse`
over the last positive step call from initial momentum plus gravity
impulse minus final momentum. This includes any rounding error in the
momentum balance.

[The device checks](../tests/validate-gpu-particle.mjs) use a 6 × 6 square
and a 4 × 4 × 4 cube at 1 cm spacing. Each method advances eight
0.25 ms ticks in a full stationary box, a water column released into a
larger box, and free flight with shear and cohesion. The following are
maximum absolute differences from the CPU solver over these cases on
SwiftShader 5.0.0, a software adapter. DFSPH uses 24 accelerated Jacobi
sweeps per solve on WebGPU and the CPU's default successive
over-relaxation with early stopping.

| Method | Position component (m) | Velocity component (m/s) | Density (kg/m³) |
| --- | ---: | ---: | ---: |
| SPH | 3.55 × 10⁻⁹ | 4.65 × 10⁻⁷ | 0.000148 |
| PBF | 3.54 × 10⁻⁹ | 3.08 × 10⁻⁷ | 0.000174 |
| DFSPH | 2.66 × 10⁻⁶ | 0.00207 | 0.143 |

SPH and PBF limits are 10⁻⁷ m, 10⁻⁵ m/s and 0.005 kg/m³.
DFSPH limits are 10⁻⁵ m, 0.005 m/s and 0.5 kg/m³. The free-flight
checks allow 10⁻⁶ for each component of momentum and 10⁻⁷ for angular
momentum in SI units. A contracting patch must reduce peak compression
by a factor of at least 20 when increasing from one to 64 pressure sweeps.
Independent checks cover a translating wedge and a piston, with velocity
errors below 2 × 10⁻⁶ m/s and wall impulse errors below 10⁻⁷ in SI units.
For a wall at x = 5,000 m the initial gap is 4 mm. Two 2 ms steps
at 1 m/s must leave the particle in free flight after the first step
and stop its normal motion on the second. The test allows 10⁻⁸ m in
position and 10⁻⁸ in wall impulse for both a plane and a box.
