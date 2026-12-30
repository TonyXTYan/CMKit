# Direct gravity on CPU and WebGPU

Use `createCPUNBody(options)` for a synchronous double-precision simulation,
or `await createWebGPUNBody(device, options)` for tiled single-precision
gravity. Both return `step(ticks = 1)`, `snapshot()` and `destroy()`.
Await each GPU operation before starting another. Supply your own device.
The caller retains it after destroying the simulation.

```js
import { createCPUNBody, createWebGPUNBody } from '@tonyxtyan/cmkit/gpu';

async function orbit(device) {
  const options = {
    m: [1, 1], q: [[1, 0], [-1, 0]], v: [[0, 1], [0, -1]],
    G: 4, dt: 2*Math.PI/512,
  };
  const sim = device ? await createWebGPUNBody(device, options) : createCPUNBody(options);
  try {
    await sim.step(512);
    return await sim.snapshot();
  } finally {
    sim.destroy();
  }
}
```

## State and force

Use a single inertial frame. The following units assume SI. Consistent
rescaled units can help with single precision.

| Option | Meaning |
| --- | --- |
| `m` | Positive masses in kg, one per particle |
| `q`, `v` | Arrays of position and velocity rows, in m and m/s |
| `dt` | Signed step in seconds. Zero leaves the state unchanged |
| `G` | Gravitational constant in m³/(kg s²), default 1. Set to 0 to disable gravity |
| `softening` | Non-negative Plummer length ε in m, default 0 |
| `acceleration` | Constant external acceleration vector in m/s², default zero |

Supply at least one body, one to three coordinates per row and a common
dimension for all vectors. Use arrays, Float32Array or Float64Array for
vectors. The factories copy the inputs. A snapshot returns independent
plain arrays `q`, `v` and elapsed `time` in seconds from tick zero. The GPU
uses a float32 step internally and the clock reports ticks × supplied dt.
Pass a non-negative safe integer tick count.

For r = qⱼ − qᵢ add G mⱼ r / (r·r + ε²)^(3/2) to the acceleration of i
for each j ≠ i. Add the external field and apply
[velocity Verlet](nbody.md#choose-a-solver). A half kick at the original
position precedes the drift and another half kick at the new position
finishes the tick. The final acceleration is reused on the next tick.
Positive softening changes the short-range potential. For a conservation
check, add −G mᵢ mⱼ / √(r·r + ε²) per unordered pair to kinetic energy,
and −mᵢ **a**·qᵢ per body for a constant external field **a**.
There is no adaptive step or contact handling. Halve the step to check
whether a close approach is resolved.

## Computation and limits

The CPU visits each unordered pair once. The GPU assigns each body to one
invocation and processes source tiles of 128 through workgroup memory.
Each invocation sums its own accelerations, so roundoff can break the exact
cancellation of internal forces. Both methods take quadratic work with
gravity enabled and linear work for free particles. A gravitational tick
requires a drift pass and a force pass, with one extra force pass on the
first tick. Only a four-byte error flag returns per batch of up to 128
ticks. A GPU snapshot copies 32 bytes per body. The state occupies 48 bytes
per body and must fit one storage binding. The number of workgroups,
⌈N/128⌉, must fit the device's dispatch limit.

Use well-scaled values. For the GPU, non-zero input coordinates, velocities,
accelerations, G mᵢ, squared softening, step and half step must be normal
float32 values. G mᵢ and squared softening may reach 10³⁶. Keep absolute
step, coordinates, velocities (including the intermediate half step) and
accelerations within 10¹⁸. This keeps squared distances and drift products
inside the float32 range. The shader rejects softened squared distances
below max(2⁻¹²⁶, 10⁻²⁸ maxᵢ G mᵢ). This avoids subnormal denominators and
bounds each pair's contribution by about 10²⁸, leaving room for intermediate
sums. Small force contributions can still underflow or be lost in rounding.
The CPU also requires finite G mᵢ and squared distances in double precision.

Coincident bodies with gravity enabled and zero softening fail at force
evaluation, including after a drift. Positions distinct in double precision
can coincide after upload. Discard the simulation after a failed batch.
A zero count or zero dt skips force evaluation.

## Checks

The [CPU tests](../tests/gpu-nbody.test.mjs) compare against independent
calls to `pairForces`, `gravity` and `nbodyVerlet` in one to three
dimensions within 10⁻¹³ per component after 40 backwards ticks.
[WebGPU checks](../tests/validate-gpu-nbody.mjs) use 2 × 10⁻⁵ per
component for positions and velocities, including 257 unequal masses in
three dimensions, softening and ballistic motion. They check singularities
at upload precision and after drift.

In the example the inward acceleration is 4/2² = 1 m/s². At radius 1 m
and speed 1 m/s each body completes an exact orbit in 2π seconds. The test
requires return errors below 5 × 10⁻⁴ per position and velocity component,
total momentum below 10⁻⁶ kg m/s and absolute energy and angular momentum
drifts below 2 × 10⁻⁵ J and 2 × 10⁻⁵ kg m²/s. On SwiftShader 5.0.0,
a software adapter, the largest component error after 512 ticks was
3.31 × 10⁻⁴ and both drifts were below 2.61 × 10⁻⁶ in those units.
