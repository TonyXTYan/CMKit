# Selecting a fluid backend

Use `createSimulation(kind, options, { device })` from
`@tonyxtyan/cmkit/gpu` to run a fluid solver through the shared
[selection API](gpu.md). Omit the device for CPU execution. Set
`backend` to `'cpu'` or `'webgpu'` to request one explicitly.
`profileSimulation` accepts the same physics options. Each profiling
run creates fresh simulations, so initial fields, obstacles and force
callbacks must be deterministic and the inputs must stay unchanged.

```js
import { createSimulation } from '@tonyxtyan/cmkit/gpu';

async function liftOnPlane(device, backend = 'auto') {
  const sim = await createSimulation('particle', {
    positions: [[0,0.05]], spacing: 0.1, method: 'sph', dt: 0.002,
    planes: [{ normal: [0,1], offset: 0, velocity: [0,0.2] }],
  }, { device, backend });
  try {
    await sim.step(3);
    const { time, positions, wallImpulse } = await sim.snapshot();
    return { backend: sim.backend, time, height: positions[0][1], impulse: wallImpulse[1] };
  } finally {
    sim.destroy();
  }
}
```

The particle starts on the support. At 0.006 s its centre is 0.0512 m
above the origin. The impulse on the support per metre of depth is about
−2.589 N s/m. Each metre of depth contributes 10 kg of water, which
acquires 0.2 m/s of vertical speed while gravity acts downwards at
9.81 m/s².

## Shared settings

`step(ticks = 1)` takes a non-negative integer. A zero count keeps the
last diagnostics. Both lattices use integer lattice time and reject
`dt`. For every other kind supply a positive `dt` in seconds. Each CPU
tick advances its native solver by `dt`, including any adaptive internal
substeps. A WebGPU tick uses a fixed step and can fail its stability
checks. Choose a smaller `dt` if this happens. Destroy a failed
simulation and start from valid data.

The table lists the common physics settings. Follow the linked solver
pages for the units, defaults, array layouts and numerical limits.
For the Cartesian grids in `flow2d`, `hybrid2d` and `shallow`, specify
`nx`, `ny`, `width`, `height` and `periodic` as in the native solvers.
The shallow model defaults to one row. Unknown options are rejected.

| Kind | Inputs shared between CPU and WebGPU |
| --- | --- |
| [`particle`](gpu-particle.md) | 2D or 3D `positions`, `velocities`, `spacing`, `method`, `density`, `gravity`, `soundSpeed`, `artificialViscosity`, `kinematicViscosity`, `surfaceTension`, `bounds` and `planes` |
| [`flow2d`](gpu-flow2d.md) | Grid, `velocity`, `dye`, `solid`, `density`, `kinematicViscosity`, `diffusivity`, constant or time-dependent `acceleration`, `walls`, `advection` and `tolerance` |
| [`hybrid2d`](gpu-hybrid.md) | Grid, `positions`, `velocities`, `spacing`, `density`, `acceleration`, `method`, APIC `affine`, FLIP `flipRatio` and `tolerance` |
| [`lattice2d`](gpu-lattice2d.md) | `nx`, `ny`, `periodic`, `density`, `velocity`, `solid`, `relaxationTime`, `acceleration`, `obstacleBoundary`, `collision` and `inletSpeed` |
| [`lattice3d`](lattice3d.md) | `nx`, `ny`, `nz`, `periodic`, `density`, `velocity`, `solid`, `relaxationTime`, `acceleration`, `obstacleBoundary` and `smagorinsky` |
| [`shallow`](gpu-shallow.md) | Grid, `gravity`, `depth`, `velocity`, `bed`, `manning`, `dryTolerance` and `order` |
| [`euler`](gpu-euler.md) | `nx`, `ny`, `nz`, `width`, `height`, `depth`, `initial`, `solid`, `boundaries`, `gamma`, `method`, `order` and `cfl` |

### Backend-specific controls

- WebGPU uses `capacity` and `iterations` on particles, `solver` and
  `iterations` for both grid projections, and `cycles` for flow multigrid.
  The CPU keeps its own projection and convergence strategy. A supplied
  grid `tolerance` sets the CPU projection target and checks the achieved
  WebGPU divergence.
- Only the CPU accepts `maxStep` for particle, hybrid, shallow and Euler
  solvers, `maxIterations` for particle, flow and hybrid solvers, and
  particle `boundaries` callbacks, `maxWallSpeed`, `densityTolerance`
  and `divergenceTolerance`. Supplying these excludes WebGPU. An explicit
  WebGPU request reports the unsupported key.
- Snapshots retain native fields. Solver counters such as `iterations`
  and `substeps` reflect the native call, which on the CPU is the final
  tick of a batch. Use `time` for the elapsed simulation time.

### Moving particle boundaries

Supply up to eight `planes` for both backends, alongside optional fixed
box `bounds`. Each plane has a unit inward `normal` n, a signed initial
`offset` b in metres and optional constant `velocity` v in m/s. The
[CPU particle solver](particle-fluid.md) receives the equivalent
boundary callback with signed distance n · x − b − t(n · v). The adapter
derives a normal speed bound from these planes. Tangential motion is
frictionless. `wallImpulse` covers the last positive batch on both
backends. For a multi-tick CPU batch with walls, it equals the momentum
before the batch plus the gravity impulse minus the final momentum.

## Checks

[Host tests](../tests/gpu-fluid-backends.test.mjs) compare the seven
elapsed times and full snapshots against direct native CPU calls, plus
oblique plane motion, reaction impulses and unsupported settings.
[Device tests](../tests/validate-gpu-fluid-backends.mjs) exercise both
explicit backends at initialisation, after three ticks, after a no-op and
after a final single tick. They compare fields, masks and diagnostics
using the [per-field tolerances](gpu-parity.md) and check time within
10⁻¹⁴ s or exactly in lattice units.
