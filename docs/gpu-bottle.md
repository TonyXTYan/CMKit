# A coupled bottle on WebGPU

Use `createWebGPUBottleFlip3D(device, options)` for the [500 mL bottle](bottle3d.md).
It uses the same profile, moments of inertia, centre-of-mass launch convention,
particle seeding and SI units as the CPU version. A simulation frame advances
1/60 s of physical time. Measure the wall time per frame separately.

```js
import { createWebGPUBottleFlip3D } from '@tonyxtyan/cmkit/gpu';

async function throwBottle(device) {
  const sim = await createWebGPUBottleFlip3D(device, {
    method: 'pbf', columns: 7, fill: 0.35, omega: [2,1,25],
  });
  try {
    await sim.step(2);
    const { time, body, totals } = await sim.snapshot();
    return { time, omega: body.omega, momentum: totals.momentum };
  } finally {
    sim.destroy();
  }
}
```

Await one operation at a time. The CPU settings apply, except for `wasm`.
There is also a `'dfsph'` method. Its `iterations` option (1 to 256,
default 12) fixes the number of sweeps for each density and divergence solve.
[Particle pressure](gpu-particle-kernel.md) explains the accuracy trade-off.
The shell exchanges impulses between these solves. A subsequent divergence
correction can leave a closing velocity to be resolved on the next substep.
The solver stores up to `capacity` neighbours per particle (1 to 1024, default
96). Overflow invalidates the simulation. Recreate it with a larger capacity.
For a non-empty bottle each water particle must have mass at least 10⁻²⁰ kg.

## One substep

1. Reduce relative speeds in one workgroup. The shell shader sets the
   step from fluid and wall travel limits, remaining frame time and floor
   proximity. It advances the centre under gravity and rotates the
   symmetric top by precession in the inertial frame and spin in body axes.
2. Rebuild [neighbour rows](gpu-neighbours.md) and apply the particle
   impulses. Drift and find [wall contacts](gpu-cavity.md) in parallel.
3. One invocation resolves the shell's contacts in alternating order.
   A normal impulse on a particle has an equal and opposite reaction on
   the shell, including its torque. Correct the combined centre and angular
   momentum for particle displacement using the combined inertia tensor.
4. Find ground support on the profile rings. Apply restitution and friction,
   cap any kinetic energy gain and pass the reaction back to active water
   contacts. The floor accepts gaps up to 0.1 µm to cover rounding
   of a pose at exact support. For DFSPH rebuild at the new positions and project divergence.

The ordered contact solve serialises access to one shell. The particle
search, pressure and geometry kernels run in parallel. The host estimates
how many substeps to submit together from recent frames. The device shortens
the final substep and masks spare ones. Twelve bytes per batch report the
remaining interval, substep count and error flags. Positions, velocities
and the shell remain on the device until `snapshot()` reads them for the
same diagnostics as the CPU. The caller owns the device.

Keep the origin near the flight. Float32 rounding can move a contact by a
substep and affect the later landing. This model does not predict a unique
physical landing from coarse particle samples. It rejects an unresolved
frame above 8,192 substeps or a shell reaching 1,000 m from the origin,
1,000 m/s or 10⁵ rad/s.

## Checks

The [device tests](../tests/validate-gpu-bottle.mjs) compare the first
frame with CPU SPH and PBF, check the impact of a dry vertical drop and
compare spinning frictional impacts with the CPU to 0.001 m/s and 0.01 rad/s.
They also check a slightly tilted shell at rest and neighbour overflow. Use `flight` in the [device runner](gpu.md#running-checks)
for the longer check. It simulates 72 frames at 35% fill, seven spacings
across the bottle and the default throw. It compares the centre with a
parabola, momentum with the gravity impulse and angular momentum with its
initial value until impact. It tests clearance from the inset profile and
the floor on every frame. Bounds are 30 µm, 2 × 10⁻⁵ kg m/s, 10⁻⁶ kg m²/s
and 1 µm respectively. For SPH and PBF the first hit must be within 10 ms
of the double-precision run. DFSPH has no CPU bottle reference.
