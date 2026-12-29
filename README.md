# CMKit

Computational and interactive classical mechanics.

> CMKit splits particle kinetic energy and models a nonlinear pendulum. There are no labs yet.

## Planned scope

- Newtonian mechanics and conservation laws
- Oscillations, rigid bodies and constrained motion
- Lagrangian and Hamiltonian mechanics, nonlinear dynamics and chaos

See [the nonlinear pendulum](docs/pendulum.md) for the equations, units and a comparison with MathKit.

Explore [double pendulum sensitivity](docs/double-pendulum.md) and [two-body orbits](docs/orbit.md).
Try [coupled masses and pendulum waves](docs/oscillations.md) for two experiments in synchronisation.
The guides include JavaScript, Python, Rust, Julia and Wolfram Language examples or entry points,
with symbolic checks in SymPy and algorithm proofs in Lean.

## Try it

Node 22 or later, with nothing to install. Run the tests with `npm test`, or from the repository root:

```js
import { splitKineticEnergy, numericalPeriod, smallAnglePeriod } from './js/cmkit.js';

splitKineticEnergy([{ m: 1, v: [3, 0] }, { m: 2, v: [0, 3] }]);
// { centreOfMass: 7.5, relative: 6 } up to rounding

// A one-metre pendulum released from rest at 90°.
numericalPeriod(Math.PI / 2, 1, 9.81); // ≈ 2.368 s
smallAnglePeriod(1, 9.81);             // ≈ 2.006 s
```

## Related projects

- [PhysicsKits](https://github.com/TonyXTYan/PhysicsKits)
- [PhysLib Extensions](https://github.com/TonyXTYan/physlib_Extensions)
- [PhysLib](https://github.com/leanprover-community/physlib)
- [physlib_ClassicalMechanics](https://github.com/TonyXTYan/physlib_ClassicalMechanics), the companion Lean library
- [MathKit](https://github.com/TonyXTYan/MathKit), for mathematics

Notes for contributors: [docs/contributing.md](docs/contributing.md). Still to be decided:
[open questions](.ai/memory/project_open-questions.md). Released under the [MIT licence](LICENSE).
