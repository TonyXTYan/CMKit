# A planar world of solid bodies

[`planarWorld`](../js/planar.js) moves discs and polygons in a vertical plane, with joints, ropes over pulleys, gears, springs,
contacts with friction, water, trapped gas and motors. It is what the [mechanics sandbox](mechanics-sandbox.md) runs on, and
it knows nothing about drawing.

```js
import { planarWorld } from './js/planar.js';

const world = planarWorld({
  bodies: [
    { shape: { half: [0, 1] }, at: [0, 0], fixed: true, friction: 0.5 },    // the ground
    { shape: { disc: 0.2 }, at: [0, 2], mass: 1, bounce: 0.8 },
  ],
  joints: [{ kind: 'rod', a: { at: [1, 2] }, b: { body: 1 } }],
});
world.run(1);                 // a second, in steps of world.dt = 1 ms
const [, ball] = world.bodies;
[ball.x, ball.y, ball.vx, ball.vy];
world.joints[0].force;        // along the rod in newtons, negative where it is pulled. For a pin or weld, its size
world.energy().total;
```

SI units, angles in radians and anticlockwise, y upwards. The world is one metre deep, so a density in kg/m³ gives a mass
in kg. A description is plain data: `world.describe()` gives one of the world as it is now, and a world built from that plays on
in the same way.

## What it can hold

| Key | What it takes |
| --- | --- |
| `bodies` | `shape`: `{ disc }`, `{ box: [w, h] }`, `{ polygon }`, `{ half: [nx, ny] }`, `{ arc }`, or a list of parts. `at`, `angle`, `v`, `spin`, `mass` or `density`, `inertia`, `friction`, `bounce`, `fixed`, `upright` (never turns), `layer` (bodies of one layer pass each other), `moves` (shaken or turned whatever pushes it), `burns` (a rocket), `sweeps` (a growing drop), `sticky`, `weightless` |
| `joints` | `pin`, `weld`, `rod`, `slide`, `gear`, `belt`, `press` (two pistons on one liquid) and `rope` through any number of bodies and wheels. `breaks` in newtons, `least` and `most` for the ends of a slide |
| `springs` | `k`, `rest`, `damping`, `pullsOnly` |
| `pools` | `x`, `bottom`, `level`, `density` |
| `gases` | a gas between two bodies, with `pressure` and `gamma` |
| `motors` | `speed` and the largest `torque` |
| the world | `gravity`, `air`, `turning` (seen from above, on a turntable), `whirl` (turning about the upright line), `attraction: { G, power, core }` |

## A step

Between contacts this is velocity Verlet, in the form for constraints that is known as RATTLE. With half a step of force, the joints
$C(q)=0$ get pushes $\lambda$ along their old directions $J=\partial C/\partial q$ so that they hold at the end of the step:

$$
v' = v + \tfrac{h}{2}M^{-1}F(q) + M^{-1}J(q)^T\lambda,\qquad q_1 = q + h\,v',\qquad C(q_1) = 0
$$

Newton's method finds $\lambda$. Then the forces at the new place give the second half, and a second push takes out what
the joints forbid, $J(q_1)\,v_1=0$. The matrix is $S=JM^{-1}J^T$. The joints are ordered along their chains and
$S=LDL^T$ is stored as a skyline, so a chain of $n$ links costs a time in proportion to $n$. If a chain turns too far in a step for
Newton's method to find it, the step is cut into shorter ones.

A stick with its hinge at the distance $r$ from its middle turns back under a pull $F$ like a pendulum, with $\omega^2=\sum F r/I$. Bobs on
bars do the same with $\omega^2=2\sum F/(mL)$. Verlet can only follow that while $h\omega<2$: beyond it, every step makes the shaking larger.
So the world works out the largest $\omega$ from the forces of the last step, and takes shorter steps while $h\omega>1$. That matters for a
heavy weight on a light chain.

**Contacts** push but never pull. Each gets an impulse $p\ge 0$ and friction with $|t|\le\mu p$, swept over until nothing changes.
Before that, the answer of a body to a push is worked out *with its joints held*:

$$
v \to v + p\,\bigl(M^{-1}n - M^{-1}J^T S^{-1} J M^{-1} n\bigr)
$$

so a blow to one link moves the whole chain at once. What the joints give for this is added to their force afterwards.

**Impacts** cut the step. A body that would cross a surface faster than 2 cm/s is brought to the moment of the touch, and leaves with
$v_n\to -e\,v_n$. Where many bodies touch, impacts are handled one after another, the fastest first. That is how the
blow runs through Newton's cradle.

**Ends.** A slide between `least` and `most` stops at its ends as at a wall. **Ropes** are joints while they are taut and contacts while they are slack. One that would have to push lets go, also in a blow.

**Water** has a flat top. Its level follows from the volume, $w\,(y-y_0)=V+A(y)$, with $A(y)$ the exact area of the bodies under it, and
the push up acts at the middle of that area. **Gas** follows $pV^\gamma$.

A joint breaks on its force over the last twentieth of a second or so. Rigid bodies that hit each other do it in no time, so a
force at one instant would break anything.

## Limits

- Velocity Verlet has an error of second order in the step. Over long times the energy of a swinging or orbiting body wobbles and doesn't
  drift. A constant force has no error but rounding.
- Attraction acts as if all the mass were in one point, down to the distance `core`. Within it the pull falls evenly to nothing, as inside a
  ball of even density.
- With friction a set of contacts can have more than one answer, and here the order of the sweeps chooses. Many boxes in a heap move
  as a heap does, but no one box is a prediction.
- A blow that hits several places at once, like a block landing flat, is taken as a row of single blows. Real bodies bend, and what they do depends on that.
- Bounce and friction are single numbers for a pair of bodies, the geometric mean of the two.
- The water has no waves and drags nothing along with it. Its drag is a rough guess, there so that things come to rest. No drag takes more than
  half of the speed of a body in one step. The water is as deep as the picture, one metre.
- The liquid in a press has no weight. It pulls as well as it pushes, as a real one does until its pressure comes near to nothing. A rope has no mass, and a gas has the same pressure all through.
- Discs and convex polygons are exact. A hollow shape is cut into convex pieces, which is slower.
- A step costs about 0.2 ms for forty bodies with joints and about a millisecond for a hundred that all touch, in Node on one core of a
  cloud machine. More than about a hundred bodies in a heap are too many for real time in 1 ms steps.

`world.lost` counts the steps in which the joints could not be brought together even so. It should stay at zero.

## Checks

The [tests](../tests/planar.test.mjs) hold it against a fall, a slope with sliding and rolling, weights over a heavy wheel, the energy of a
pendulum, momentum and energy in an elastic blow, buoyancy, a breaking bar and the ends of a slide. Others
[pull at every scene of the sandbox](../tests/mechanics-hands.test.mjs) and let go. The
[36 problems](mechanics-sandbox.md#how-far-to-trust-it) go through every kind of joint. [Lean](../lean/Planar.lean) proves the identities behind a step in exact
arithmetic: what a push does to the speed, the momentum and the energy, that answering with the joints held is the same as solving for both at
once, two rows of the factorisation and its solution, that Verlet is exact for a constant force and can be run back, what it keeps on a spring, and that gears and pistons
pass on all the power. It says nothing about rounding or about whether the sweeps settle.
[SymPy](../symbolic/planar.py) checks the sums for the area and the moment of inertia against the integrals over a triangle, and the bound on the step.

There is only a JavaScript version so far. [Constraints](constraints.md) and [collisions](collisions.md) have the same ideas for point masses,
in five languages.
