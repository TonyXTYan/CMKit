// Optional longer spatial refinement check at Re = 100.
// Unit square, lid speed 1 m/s, kinematic viscosity 0.01 m²/s.
import assert from 'node:assert/strict';
import { createFlow2D } from '@tonyxtyan/cmkit/fluids';

const centre = ({ u, v, nx: n }) => {
  const x = n/2*(n+1) + n/2, y = n/2*n + n/2;
  return [(u[x] + u[x-n-1])/2, (v[y] + v[y-1])/2];
};
let previous = Infinity;
for (const n of [16,24,32]) {
  const sim = createFlow2D({ nx: n, ny: n, walls: { top: 1 }, kinematicViscosity: 0.01, tolerance: 1e-7 });
  sim.step(15);
  const [a,b] = centre(sim.snapshot());
  sim.step(5);
  const state = sim.snapshot();
  const [u,v] = centre(state);
  const drift = Math.hypot(u-a, v-b);
  const error = Math.hypot(u+0.20581, v-0.05454);
  console.log({ n, u, v, drift, error, maxDivergence: state.maxDivergence });
  assert.ok(drift < 3e-5 && error < previous);
  previous = error;
}
assert.ok(previous < 0.004);
