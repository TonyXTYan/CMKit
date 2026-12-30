# Rigid bodies and 3D joints

Use `createWebGPURigid(device, options)` for an ensemble of rotating bodies
or an articulated system. The following 2 kg body orbits a fixed hinge with
a 1 m arm. Its axis points along z and its initial spin is 1 rad/s.

```js
import { createWebGPURigid } from '@tonyxtyan/cmkit/gpu';

async function orbit(device) {
  const sim = await createWebGPURigid(device, {
    dt: 0.01,
    bodies: [
      { type: 'fixed' },
      { mass: 2, position: [1,0,0], velocity: [0,1,0], omega: [0,0,1] },
    ],
    joints: [
      { type: 'hinge', a: 0, b: 1, anchorB: [-1,0,0], axisA: [0,0,1], axisB: [0,0,1] },
    ],
  });
  try {
    await sim.step(50);
    return await sim.snapshot(); // centre near [cos(0.5), sin(0.5), 0] m
  } finally {
    sim.destroy();
  }
}
```

`createCPURigid(options)` runs the same algorithm synchronously in double
precision. `step(ticks = 1)` takes a non-negative integer number of fixed
ticks of `dt` seconds. Await each GPU operation before starting another.

## Coordinates and inputs

- Each entry of `bodies` describes a centre of mass and its right-handed
  principal axes. Use three-component vectors. World `position` is in m
  and `velocity` in m/s. The scalar-first Hamilton quaternion `orientation`
  rotates body vectors into the world and defaults to [1,0,0,0].
  The solver normalises it. Supply `omega` in rad/s in body axes.
- Type `'dynamic'` is the default. Set `mass` in kg and `inertia` to
  three principal moments about the centre of mass in kg m², each
  defaulting to 1. Constant `force` in N acts at the centre in world
  axes. Constant `torque` in N m acts in body axes. The top-level
  `gravity` is world acceleration in m/s². Vectors default to zero.
- Type `'fixed'` stays at rest. Type `'kinematic'` maintains its prescribed
  velocity and body spin. Neither accepts applied loads or responds to
  gravity or joint impulses.
- Optional `joints` connect distinct zero-based body indices `a` and `b`,
  at least one dynamic. Each `anchorA` or `anchorB` is a local offset in
  metres from that body's centre, defaulting to zero. The two anchors
  must start at the same world point to within 10⁻⁶ times the larger
  arm length or 1 m, whichever is greater.
- Type `'ball'` holds the anchors together with unrestricted relative
  rotation. This is the default. Type `'hinge'` also aligns the supplied
  local unit vectors `axisA` and `axisB`, allowing spin about the common
  axis. The initial world directions must agree to within 10⁻⁶. This
  joint model has no friction, motors, angle limits or collision response.

## Snapshots and accuracy

`snapshot()` returns elapsed `time` and copies of `position`, `velocity`,
`orientation` and `omega` in input order under `bodies`. Totals include
only dynamic bodies. `momentum` is linear momentum, `angularMomentum`
is about the world origin and includes both orbital and spin contributions,
and `kineticEnergy` includes translation and rotation. External loads and
prescribed supports can exchange both energy and momentum with the system.

Monitor `maxAnchorError` in m, `maxVelocityError` in m/s at the anchors,
`maxAxisError` (distance between unit hinge axes) and `maxAxisRateError`
(relative spin normal to the mean hinge axis in rad/s). These maxima are
zero for an empty set. `iterations` sets the number of sweeps per projection
from 1 to 64, default 8. Long chains or large mass ratios may need many
sweeps. Check these residuals as well as convergence under step halving.

Free flight uses constant-acceleration translation and
[RK4 for the Euler and quaternion equations](rigid.md#a-spinning-rigid-body).
The first positive step projects any incompatible starting velocities,
which can dissipate kinetic energy. During each tick, trial anchor errors
drive reciprocal impulses at the starting poses. The solver repeats the
drift with the corrected velocities, then projects velocities at the final
poses. Each joint solves a 3 × 3 effective mass system including the
rotational response of both lever arms. A hinge adds two angular equations
via a 2 × 2 Schur complement.

The solver colours joints in input order so that no body has two writers
within one colour. `colours` reports the count. Independent pairs iterate
in registers. A shared body requires separate dispatches for each colour
and sweep. Free ensembles run up to 128 ticks per dispatch. State stays on
the device between snapshots except for a four-byte error flag read after
each batch.

Use `dt` in [10⁻⁷, 10] s, masses and moments in [10⁻⁶, 10⁶], quaternion norm
above 10⁻¹² and absolute input vector components at most 10⁶. The maximum
body count is 2²² subject to device limits. Position, velocity and spin
components must stay within ±10⁶. For a dynamic body let
F = max(1, |Iⱼ − Iₖ|/Iᵢ) over cyclic indices. Require
Δt F (|ω| + Δt |I⁻¹τ|) ≤ 0.5, including after joint corrections. For
kinematic spin require Δt |ω| ≤ 0.5. An unsafe advance, ill-conditioned
joint or hinge trial angle of 90° or more ends the simulation. Destroy it
and revise the setup. On the GPU keep coordinates near the origin so that
the displacement per tick is well resolved in single precision.

## Validation

[CPU tests](../tests/gpu-rigid.test.mjs) check constant loads, shared
velocity, step refinement of the orbit above, invalid inputs and lifetime.
[Device tests](../tests/validate-gpu-rigid.mjs) cover 129 independent bodies,
65 pinned pairs, a freely tumbling pair, a translating hinge with different
local axes, a chain and failed steps. The asymmetric top in
[the rigid body example](rigid.md#a-spinning-rigid-body) gave 2.72999885 J
after 2 s on SwiftShader 5.0.0, a software adapter. The target is 2.73 J.
The maximum error in angular momentum was below 2 × 10⁻⁶ kg m²/s.

Four 1 m links started horizontal under gravity of 9.81 m/s². At 0.12 s
with Δt = 0.01 s the same adapter gave these maximum joint residuals.

| Sweeps | Anchor error (m) | Speed mismatch (m/s) |
| ---: | ---: | ---: |
| 1 | 7.66 × 10⁻⁴ | 2.11 × 10⁻² |
| 12 | 1.78 × 10⁻⁵ | 1.47 × 10⁻³ |
