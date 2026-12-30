# Continuous collision detection on WebGPU

Use `createWebGPUContacts(device, count, options)` for repeated searches
with a fixed number of discs or spheres. This uses the same frame, units
and normal directions as the [CPU contact functions](collisions.md).
The calculation assumes constant velocities over a closed interval
[0, dt]. Use metres and seconds consistently.

```js
import { createWebGPUContacts } from '@tonyxtyan/cmkit/gpu';

async function crossing(device) {
  const search = await createWebGPUContacts(device, 1, {
    dimension: 2, dt: 1, maxRadius: 0.5, maxSpeed: 10,
    segments: [{ start: [0,-1], end: [0,1] }],
  });
  try {
    const balls = [{ x: [-3,0], v: [10,0], r: 0.5 }];
    const [hit] = await search.query(balls);
    return hit; // time 0.25 s, point [0,0], normal [-1,0]
  } finally {
    search.destroy();
  }
}
```

The initial gap is 2.5 m and the closing speed is 10 m/s. The disc
crosses the segment even though both ends of the sweep are clear.

## Queries

Give each ball an array `x`, a positive radius `r` and, for nonzero
`dt`, a velocity `v`. The dimension defaults to three. Use two for
discs. Set `maxRadius` and a bound `maxSpeed` on the **magnitude** of
each velocity. The default `maxSpeed` and `dt` are zero. For contact
at the initial instant omit both. Supply fixed `planes`, `segments`
and `boxes` in the [CPU formats](collisions.md#find-a-contact). These
arrays default to empty. Recreate the search to change the obstacles.

- `await search.query(balls)` returns the first hit for every colliding
  pair as `{ a, kind, b, time, normal, point, depth }`. The indices refer
  to ball `a` and item `b` of the chosen kind. Rows are ordered by `a`,
  then kind (ball, plane, segment, box), then `b`. Each ball pair appears
  once with `a < b`.
- `await search.summary(balls)` performs the same search with a 16-byte
  readback. It returns `{ count, firstTime }` with `firstTime: null` on a
  miss. Await each operation before starting another.
- A hit reports the point on the second surface and a normal pointing
  towards the permitted region for `a`. Depth is positive for initial
  penetration. At coincident centres the positive x direction breaks
  the tie. An interior box centre exits through its nearest face.
- Detection leaves the input state unchanged. To simulate an isolated
  impact advance to the earliest time, use [`resolveContact`](collisions.md#resolve-an-impact)
  and search again with the updated state. A prior bounce changes the
  flight path, so later hits on the original path may cease to apply.
  Simultaneous or resting contacts require a coupled response.

## Device algorithm

A moving ball fits inside a sphere of radius `maxRadius + dt*maxSpeed`
about its starting point. A [neighbour search](gpu-neighbours.md) with
twice this cutoff and a relative allowance of 2⁻¹⁶ gives candidate pairs.
For each ball an invocation tests higher-index candidates and every
static obstacle. Use relatively few fixed obstacles. Large speeds or
long intervals can produce many candidates.

In the moving pair frame, let R be the sum of radii and h the distance
to the relative line of flight. The first entry is half a chord
√((R−h)(R+h)) before closest approach. Near contact the kernel evaluates
the distance to entry by rationalising the subtraction. A segment sweep
tests its end caps and the intervening cylinder. A solid axis-aligned box
uses its faces, edges and vertices so a ball can skim a rounded corner
without a false hit against an enlarged rectangular slab. The initial
box bounds check includes the rounding allowance for both the radius
and the distance travelled along each axis. This keeps endpoint hits
in the search when a long sweep finishes close to a face.

Count accepted contacts per row, find the minimum non-negative time by
an atomic minimum of unsigned float bits and scan the counts to obtain
disjoint output ranges. A second pass emits only from nonempty rows,
preserving order even if spatial hash insertions are reordered.

For resident data use `await createGPUContacts(ctx, count, options)`
with a [GPU context](gpu.md#i-device-resources-and-parallel-operations).
Call `encode(encoder, positions, velocities)` with separate or shared
context buffers holding one `vec4f` per body. Position w holds radius,
velocity w is ignored and the z components are ignored in two dimensions.
Submit commands, then await `summary()` or `read()` to check for errors.
Keep the buffers alive and unchanged through readback.

Each 48-byte record in `events` has a `vec4u` (a, kind 0–3, b, zero)
followed by `vec4f(normal, time)` and `vec4f(point, depth)`. The `status`
buffer holds three unsigned words (contact faults, hit count, neighbour
faults) followed by the earliest time in seconds as f32. Use that time
only for positive counts. Read only the live prefix and discard results
if either fault word is nonzero. After a device-side failure recreate
the detector. The context owns all low-level resources.

## Limits and checks

- `capacity` defaults to 64 candidates per ball, including lower-index
  neighbours. `maxContacts` limits the total output and defaults to
  eight records per ball or fewer if there are fewer candidates and
  obstacles. Both bounds cause explicit errors on overflow.
- Use radii from 10⁻⁸ to 10⁸ m, coordinates up to 10⁹ m in magnitude,
  speeds up to 10⁸ m/s, and zero or 10⁻¹² to 10⁸ seconds for dt.
  Limit the maximum displacement to 10⁸ m. The spatial hash also limits
  ball coordinates to 2¹⁸ times the cutoff. The maximum number of balls
  and the combined obstacle count are each limited to 2²². Device buffer
  limits apply.
- Choose a nearby origin and scales at which float32 can resolve the
  gaps, radii and segments. Projected distances and end times allow
  16 single-precision spacings at one, relative to the radius or dt.
  Very close tangencies and almost coincident features can change
  classification under rounding.
- [Device tests](../tests/validate-gpu-contacts.mjs) compare 1,254 records
  across nine searches against exhaustive CPU sweeps. Cases include
  static and moving bodies, tangencies, a near miss at a box corner and
  a zero-length segment. A 19.8 m sweep reaches a box face exactly at
  the end of the interval while a sweep 0.1 mm shorter misses it. The
  component tolerances are 2 × 10⁻⁵ m for depth and point, 2 × 10⁻⁵ s
  for time and 2 × 10⁻⁴ for the normal.
  On SwiftShader 5.0.0 the largest differences were below 4.16 × 10⁻⁷ m,
  2.04 × 10⁻⁷ s and 1.12 × 10⁻⁶ respectively.

The optional [benchmark](../tests/benchmark-gpu-contacts.mjs) checks
every pair, time and contact point for up to 32,768 spheres. Each pair
starts with a 0.75 m gap and closes at 1 m/s. It times repeated searches
of the same scene with a status check per batch of four and separate
readback of the raw contact records. These are detection costs only.
