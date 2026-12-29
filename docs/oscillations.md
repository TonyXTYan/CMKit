# Two experiments with synchronisation

Run these examples from the CMKit root. Both models neglect friction and external driving.

## Can a spring pass a motion from one mass to another?

Two equal masses move horizontally between fixed walls. Each outer spring has stiffness k,
and the spring between the masses has stiffness c. Displacements from equilibrium increase
to the right. Use metres, kg, seconds and N/m.

```js
import { coupledMotion } from './js/oscillations.js';

const pair = { mass: 1, spring: 1, coupling: 0.105 };
const release = { x1: 1, x2: 0, v1: 0, v2: 0 };
const halfway = coupledMotion(pair, release, 10 * Math.PI);
const returned = coupledMotion(pair, release, 20 * Math.PI);
```

The half-sum and half-difference oscillate at √(k/m) and √((k + 2c)/m) rad/s.
Here the frequencies are 1 and 1.1. After 10π seconds the modes have completed five
and five and a half cycles, so only the second mass is displaced. Try changing c to
see when transfer becomes incomplete. The returned state includes each mass's kinetic
and outer spring energy in joules (`energy1`, `energy2`). Add `couplingEnergy` once
to get the conserved total.

## Can an entire row of pendulums meet again?

Release every bob from the same nonzero angle strictly between −π and π. Choose a common
return time in seconds and consecutive positive integer cycle counts. At half time,
odd counts put the bob on the opposite side and even counts bring it back to release.

```js
import { pendulumWave, pendulumStep } from './js/cmkit.js';

const settings = { count: 5, firstCycles: 8, duration: 12, amplitude: Math.PI / 2, gravity: 9.81 };
const bobs = pendulumWave(settings);
const states = bobs.map(({ length }) => {
  let state = { angle: settings.amplitude, angularVelocity: 0 };
  for (let i = 0; i < 6000; i++) state = pendulumStep(state, 0.001, length, settings.gravity);
  return state;
});
```

For each bob the target period is duration divided by cycles. At fixed amplitude and
gravity the [nonlinear period](pendulum.md) scales as √L. Squaring the ratio of the
target period to the computed one-metre period gives the required length in metres.
The function returns up to 10,000 records of `{ cycles, period, length }`. Retune the
lengths after changing amplitude. Try keeping the old lengths to measure the timing error.
Use a time step short compared with the shortest swing and check it by halving the step.
