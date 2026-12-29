// Circular pipe oriented along z. Compare the D3Q19 steady profile
// with Hagen–Poiseuille flow under the equivalent pressure gradient.
import assert from 'node:assert/strict';
import { createLatticeBoltzmann3D, pipeFlow } from '@tonyxtyan/cmkit/fluids';

for (const d of [8,12,16,20,24,32]) {
  const radius = d/2, relaxationTime = 0.8, viscosity = (relaxationTime-0.5)/3;
  const acceleration = 4*viscosity*0.04/radius**2;
  const r = (x,y) => Math.hypot(x-radius,y-radius);
  const exact = { radius, viscosity, gradient: -acceleration };
  const sim = createLatticeBoltzmann3D({
    nx: d, ny: d, nz: 3, periodic: [false,false,true],
    solid: (x,y) => r(x,y) > radius, relaxationTime, acceleration: [0,0,acceleration],
    velocity: (x,y) => [0,0,pipeFlow(r(x,y),exact).velocity],
  });
  sim.step(2*d*d);
  const earlier = sim.snapshot();
  sim.step(d*d);
  const s = sim.snapshot();
  let squaredError = 0, norm = 0, flux = 0, drift = 0;
  for (let k = 0; k < d*d; k++) {
    if (s.solid[k]) continue;
    const expected = pipeFlow(r(k%d+0.5, Math.floor(k/d)+0.5),exact).velocity;
    squaredError += (s.w[k]-expected)**2;
    norm += expected**2;
    flux += s.w[k];
    drift = Math.max(drift, Math.abs(s.w[k]-earlier.w[k]));
  }
  const profileError = Math.sqrt(squaredError/norm);
  const fluxError = flux/pipeFlow(0,exact).flux-1;
  console.log({ d, profileError, fluxError, drift, maxMach: s.maxMach });
  // Stepped walls introduce non-monotone errors under refinement.
  assert.ok(profileError < 0.08 && Math.abs(fluxError) < 0.08 && drift < 2e-5);
  if (d === 32) assert.ok(profileError < 0.01 && Math.abs(fluxError) < 0.005);
}
