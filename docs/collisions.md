# Collisions and boundaries

Use `@tonyxtyan/cmkit/collisions` or import from `./js/cmkit.js` in a checkout.
A ball is a disc in 2D or a sphere in 3D. Use ordinary arrays of two or three
finite numbers, one inertial frame and consistent units. The examples use metres,
seconds and kilograms. The functions leave the inputs unchanged.

## Catch a fast disc

In one second this disc would travel from −3 m to +7 m. Neither endpoint
overlaps the wall. A sweep finds the first contact between them.

```js
import { sweepSegment, resolveContact } from './js/cmkit.js';

const disc = { m: 1, r: 0.5, x: [-3, 0], v: [10, 0] };
const wall = { start: [0, -1], end: [0, 1] };
const move = (p, t) => ({ ...p, x: p.x.map((x, i) => x + p.v[i] * t) });
const dt = 1;
const hit = sweepSegment(disc, wall, dt);
let end;
if (hit) {
  const atWall = move(disc, hit.time);
  const out = resolveContact(atWall, null, hit, { restitution: 0.5 });
  end = move(out.a, dt - hit.time);
} else {
  end = move(disc, dt);
}
console.log(end.x, end.v); // [-4.25, 0] and [-5, 0]
```

The near edge starts 2.5 m from the wall, so contact occurs at 0.25 s.
The centre is then at −0.5 m. Rebounding at 5 m/s for 0.75 s takes it
another 3.75 m to the left.

## Find a contact

Give `a` a centre `x` and positive radius `r`. For sweeps also give every
ball a velocity `v` and supply a finite, non-negative duration `dt`.

| Second argument | Contact now | First contact in [0, dt] |
| --- | --- | --- |
| Another ball | `ballContact(a, b)` | `sweepBalls(a, b, dt)` |
| Fixed half-space boundary `{ point, normal }` | `planeContact(a, plane)` | `sweepPlane(a, plane, dt)` |
| Fixed two-sided segment `{ start, end }` | `segmentContact(a, segment)` | `sweepSegment(a, segment, dt)` |
| Solid axis-aligned obstacle `{ min, max }` | `boxContact(a, box)` | `sweepBox(a, box, dt)` |

A miss returns `null`. A hit returns `{ point, normal, depth }`. The point lies
on the second surface. The unit normal points in the direction that moves
`a` clear. The depth is the separation distance needed along that normal,
zero at tangency. Sweeps also return `time` in the original time units.

- For two balls the relevant distance is the sum of the radii. Coincident
  centres use the positive first axis as a reproducible fallback.
- A plane's non-zero normal points into the allowed half-space. CMKit
  normalises it. A centre behind the plane counts as penetrating.
- A segment includes its endpoints. Equal endpoints define a point obstacle.
  A centre on the segment uses a deterministic perpendicular, or the first
  axis for a degenerate segment.
- Box bounds must increase on every axis. A centre inside the solid exits
  through the nearest face, with ties resolved by axis order then lower face.
  The sweep checks edges and vertices so it can distinguish a corner hit
  from a near miss.

Sweeps assume constant velocity. For two balls CMKit uses relative motion
and intersects the line of flight with a sphere of the summed radius.
The half-chord has length √(R² − h²), where h is the closest distance
to the centre. Subtract it from the distance along the line to closest
approach and divide by relative speed. Segment sweeps use the same calculation
perpendicular to the segment and separately at each endpoint.

## Resolve an impact

Advance both bodies to the impact time first. Call
`resolveContact(a, b, hit, { restitution: 1, friction: 0 })` with positive
masses `m`, positions `x` and velocities `v`. Use `null` for a stationary
obstacle. The result is a new `{ a, b }` with the same extra fields and
a null `b` for a fixed obstacle. The response uses only `normal` and `depth`
from the hit. It does not advance time.

Let u be the relative velocity of a with respect to b, and s = u · n.
For s < 0 the normal relative speed changes by −(1 + e)s, giving a final
speed of −es. Restitution e ranges from 0 to 1 and defaults to 1. Friction
reduces tangential speed by at most μ times that normal change, stopping
at zero slip. The dimensionless coefficient μ defaults to zero and must
be non-negative. The two bodies share the change in inverse proportion to
their masses. The same shares correct penetration even for separating bodies,
which receive no impulse. A fixed obstacle takes no share.

## Keep a ball inside a box

`advanceInBox(a, box, dt, options)` advances one ball for the full interval.
Set `mode` for all axes or give one mode per axis. Each axis has the same
rule at both ends.

```js
import { advanceInBox } from './js/cmkit.js';

const box = { min: [0, 0], max: [10, 10] };
const ball = { x: [5, 5], v: [7, 7], r: 1 };
const end = advanceInBox(ball, box, 1, { mode: ['reflect', 'periodic'] });
console.log(end.x, end.v); // [6, 2] and [-7, 7]
```

| Mode | Behaviour |
| --- | --- |
| `'reflect'` (default) | The centre travels to 9 on the first axis in the example, then back by 3. Only the normal speed changes, by a factor of −`restitution` (default 1). |
| `'periodic'` | Wrap the centre into [min, max). The second coordinate in the example wraps from 12 to 2. |
| `'absorb'` | Return `null` on touching or crossing a wall, including an initial touch or a start outside. |
| `'open'` | Continue freely, including outside the box. |

Reflecting and absorbing axes must be wider than the diameter. For reflection
the ball must start inside or touching. An outward hit counts at either end
of the step. Elastic round trips are reduced modulo twice the available width.
For inelastic motion reduce the step if it would exceed 10,000 hits on one axis.

## Limits and checks

- Sweeps include existing contact at time zero, even when separating. In
  an event loop, skip resolved zero-depth contacts with non-negative normal
  speed to avoid repeating them. Recompute other potential hits after each
  impulse. There is no simultaneous multi-body solver or spin model.
- For [motion under forces](nbody.md), a straight sweep is exact during
  a free drift. Subdivide curved trajectories and check convergence as
  the duration decreases. Wrapping a centre does not test other balls
  across periodic boundaries.
- Use scales where gaps, travel distances and times are resolvable in double
  precision. Contact and sweep calculations allow 16 times `Number.EPSILON`
  relative to the limiting radius or duration for round-off at tangency or
  the step endpoint. The overall error depends on the geometry and scales.
  The response accepts normal lengths within 10⁻¹² of one and normalises again.
- Run `npm test`. Tests compare with geometric solutions, elastic conservation
  laws using `nbodyTotals`, and the empty [billiard table](billiards.md).
  Approximate comparisons generally use 10⁻¹² times the larger of one and
  the magnitude of the expected value.
