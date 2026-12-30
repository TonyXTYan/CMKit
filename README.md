# CMKit

CMKit works out how things move: pendulums, springs, orbits and systems of many bodies, billiards
and collisions, bodies that spin, solid bodies with joints, ropes, gears and water, and a bottle
that flips with water in it. Motion can start from forces, from a Lagrangian or from a Hamiltonian.

> **Status:** Early. The JavaScript, Python and Rust versions are tested; the Julia and Wolfram ones have not been run yet. The shared repository, documentation and build architecture of PhysicsKits and PhysLib Extensions is still being reorganized, so other structure waits until the shared conventions settle.

## Labs

- [Mechanics sandbox](docs/mechanics-sandbox.md): machines to build and break, and 36 exam problems that play themselves
  out after you guess the answer.
- [Catching an inverted oscillator](docs/inverted-oscillator.md): balance a cat on a pole.

Build the unpublished pages with `node tools/site.mjs OUT` and serve `OUT/` over HTTP.
Open `lab/mechanics-sandbox/` or `lab/inverted-oscillator/` to start. The [contributor guide](docs/contributing.md#adding-a-lab) explains how to add a lab.

## Planned scope

- Newtonian mechanics and conservation laws
- Oscillations, rigid bodies and constrained motion
- [Classical fluid mechanics](docs/fluids.md)
- Lagrangian and Hamiltonian mechanics, nonlinear dynamics and chaos

See [the nonlinear pendulum](docs/pendulum.md) for the equations, units and a comparison with MathKit.
For general systems, use [N-body dynamics](docs/nbody.md) with
[built-in or custom force laws](docs/forces.md).
Use [collisions and boundaries](docs/collisions.md) in JavaScript to find the first
impact of a disc or sphere, resolve it or follow a ball inside a box.
Derive motion from a [Lagrangian or Hamiltonian](docs/mechanics.md),
[constrain bond lengths](docs/constraints.md), move [solid bodies with joints, ropes, gears, contacts
and water](docs/planar.md), follow [rays of light](docs/light-rays.md) through them or integrate
[rigid bodies and charged particles](docs/rigid.md).
For larger particle systems see [Barnes–Hut gravity, neighbour lists and Hermite steps](docs/spatial.md).
The [bottle flip backend](docs/bottle.md) couples a rotating shell to a free
water surface and includes a benchmark for 60 Hz simulation.
The [3D bottle flip backend](docs/bottle3d.md) adds a shaped 500 mL bottle,
free rotation and two fluid solvers benchmarked in Node and Chromium.
For other flows, the [fluid mechanics guide](docs/fluids.md) covers
analytical solutions, free surfaces, viscous flow, waves, shocks and
three-dimensional lattice Boltzmann simulations on CPU and WebGPU.

Explore [double pendulum sensitivity](docs/double-pendulum.md) and [two-body orbits](docs/orbit.md).
Try [coupled masses and pendulum waves](docs/oscillations.md) for two experiments in synchronisation,
or test [when two damped oscillators settle](docs/coupled-stability.md).
Race a [cycloid against a straight ramp](docs/brachistochrone.md), find the
[normal modes of a vibrating chain](docs/chain.md) or compare
[billiard trajectories with and without an obstacle](docs/billiards.md).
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
