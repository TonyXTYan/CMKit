# Shallow water

Use `createShallowWater` for depth-averaged gravity waves, flooding and
dam breaks over a stationary bed. The free surface must be single valued,
vertical accelerations small and horizontal length scales large compared
with depth. Use the [particle methods](particle-fluid.md) for splashing.

```js
import { createShallowWater } from '@tonyxtyan/cmkit/fluids';

const dam = createShallowWater({ nx: 320, width: 10, depth: x => x < 5 ? 1 : 0 });
dam.step(0.5);
const { depth, u, volume } = dam.snapshot();
console.log(depth[160], u[160], volume);
```

## Controls

Give `nx` (at least 3) and a non-negative initial `depth(x,y)` in metres.
For a one-dimensional slice omit `ny`. In 2D both x and y are horizontal,
increasing rightwards and upwards in plan view. Bed elevation is positive
upwards from a fixed datum. Units are SI.

| Option | Default | Meaning |
| --- | --- | --- |
| `ny` | 1 | Rows. A single row skips the y flux |
| `width`, `height` | 1, 1 | Horizontal lengths in m. Height is the transverse span in 1D |
| `bed(x,y)` | 0 | Bed elevation in m |
| `velocity(x,y)` | [0,0] | Initial velocity in m/s. Set to zero on dry cells |
| `periodic` | [false,false] | Wrap each axis or use reflecting walls |
| `gravity` | 9.81 | Positive acceleration in m/s² |
| `manning` | 0 | Manning roughness coefficient in s/m¹ᐟ³ |
| `order` | 2 | Linear reconstruction with a slope limiter, or 1 for piecewise constant |
| `dryTolerance` | 10⁻⁹ | At or below this depth in m set momentum to zero, retaining the water |
| `maxStep` | automatic | Optional internal timestep cap in s |

`step(seconds)` advances by a positive interval. `snapshot()` includes
`time, substeps, nx, ny, dx, dy` and copies of `depth, bed, u, v`. These
are cell-centred arrays at index i + nx j, starting at the lower left.
`volume` integrates depth over area. `momentum` and `energy` are per unit
density. Potential energy uses the specified bed datum. `maxFroude` is
the peak wet-cell speed divided locally by √(gh) and can be very large
near a drying front.

## Balance and validation

Mass flux is q = hu. Momentum flux is q⊗u + gh²I/2 and the bed source
is −gh∇b. Reconstruct the free surface and velocities using minmod slopes.
At an interface set b* = max(bₗ,bᵣ), h* = max(0,h+b−b*) on each side.
Use the HLL flux with signal speeds bounding uₙ ± √(gh), extending to
uₙ ± 2√(gh) for expansion onto a dry bed. Add g(h² − h*²)/2 to the
normal momentum flux on each side. At rest the resulting pressures balance
even across bed jumps. This is hydrostatic reconstruction following
[Audusse et al. (2004)](https://doi.org/10.1137/S1064827503431090).

Both stages of the second-order Runge–Kutta update use the same conservative
flux. The step starts with a Courant target of 0.4 including both axes and
the dry-front speed. A negative candidate depth causes halving and retry.
Split off the exact local drag update q → q/(1 + Δt g n² |q| / h⁷ᐟ³)
in two half-steps for Manning coefficient n.

Run `node --test tests/shallow-water.test.mjs`. Checks include a partially
dry lake at rest, a periodic gravity wave, momentum and volume conservation,
axis symmetry and quadratic drag. For a dam at x = 5 m, initial depths
1 m and 0 or 0.15 m and time 0.5 s, compare to the Ritter dry-front
solution or the Stoker rarefaction and shock. The latter matches the
intermediate depth by bisection of the shallow-water jump conditions.
The tests require mean absolute depth error below 0.009 m, decreasing
by a factor above 1.7 per doubling from 80 to 320 cells. At 320 cells the
wet-bed error was 0.00167 m. These comparisons check the depth-averaged
equations. A steep laboratory dam break can violate their assumptions.
