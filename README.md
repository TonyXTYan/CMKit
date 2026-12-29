# CMKit

Computational and interactive classical mechanics.

> **Status:** Just started. There is one small module, for the kinetic energy of a system of particles, with its tests. There are no labs yet. The shared repository, UI, documentation and build architecture of PhysicsKits and PhysLib Extensions is being reorganized, so more structure waits until the shared conventions settle.

## Planned scope

- Newtonian mechanics and conservation laws
- Oscillations, rigid bodies and constrained motion
- Lagrangian and Hamiltonian mechanics, nonlinear dynamics and chaos

The proposed first cross-kit pilot is a nonlinear pendulum with analytical and numerical period comparisons.

## Try it

Node 22 or later, with nothing to install. Run the tests with `npm test`, or from the repository root:

```js
import { splitKineticEnergy } from './js/cmkit.js';

splitKineticEnergy([{ m: 1, v: [3, 0] }, { m: 2, v: [0, 3] }]);
// { centreOfMass: 7.5, relative: 6 } up to rounding
```

## Related projects

- [PhysicsKits](https://github.com/TonyXTYan/PhysicsKits)
- [PhysLib Extensions](https://github.com/TonyXTYan/physlib_Extensions)
- [PhysLib](https://github.com/leanprover-community/physlib)
- [physlib_ClassicalMechanics](https://github.com/TonyXTYan/physlib_ClassicalMechanics), the companion Lean library
- [MathKit](https://github.com/TonyXTYan/MathKit), for mathematics

Notes for contributors: [docs/contributing.md](docs/contributing.md). Still to be decided:
[open questions](.ai/memory/project_open-questions.md). Released under the [MIT licence](LICENSE).
