// Circular pipe oriented along z. Compare the D3Q19 steady profile
// with Hagen–Poiseuille flow under the equivalent pressure gradient.
import assert from 'node:assert/strict';
import { createLatticeBoltzmann3D, pipeFlow } from '@tonyxtyan/cmkit/fluids';

function measure(d, obstacleBoundary) {
  const radius = d/2, relaxationTime = 0.8, viscosity = (relaxationTime-0.5)/3;
  const acceleration = 4*viscosity*0.04/radius**2;
  // Include an outer ring of masked sites so every wall is represented
  // by an obstacle link, including at the four axis tangencies.
  const n = d+2, r = (x,y) => Math.hypot(x-n/2,y-n/2);
  const exact = { radius, viscosity, gradient: -acceleration };
  const sim = createLatticeBoltzmann3D({
    nx: n, ny: n, nz: 3, periodic: [false,false,true], obstacleBoundary,
    solid: (x,y) => r(x,y) > radius, relaxationTime, acceleration: [0,0,acceleration],
    velocity: (x,y) => [0,0,pipeFlow(r(x,y),exact).velocity],
  });
  const mass = sim.snapshot().mass;
  sim.step(2*d*d);
  const earlier = sim.snapshot();
  sim.step(d*d);
  const s = sim.snapshot();
  let squaredError = 0, norm = 0, flux = 0, drift = 0;
  for (let k = 0; k < n*n; k++) {
    if (s.solid[k]) continue;
    const expected = pipeFlow(r(k%n+0.5, Math.floor(k/n)+0.5),exact).velocity;
    squaredError += (s.w[k]-expected)**2;
    norm += expected**2;
    flux += s.w[k];
    drift = Math.max(drift, Math.abs(s.w[k]-earlier.w[k]));
  }
  const profileError = Math.sqrt(squaredError/norm);
  const fluxError = flux/pipeFlow(0,exact).flux-1;
  console.log({ obstacleBoundary, d, profileError, fluxError, drift, maxMach: s.maxMach });
  assert.ok(Math.abs(s.mass/mass-1) < 1e-11 && drift < 2e-5);
  return { profileError, fluxError: Math.abs(fluxError) };
}

for (const d of [8,12,16,20,24,32]) {
  const plain = measure(d,'halfway'), curved = measure(d,'interpolated');
  // Stepped walls introduce non-monotone errors under refinement.
  assert.ok(plain.profileError < 0.08 && plain.fluxError < 0.08);
  assert.ok(curved.profileError < 0.012 && curved.fluxError < 0.011);
  assert.ok(curved.profileError < plain.profileError/3 && curved.fluxError < plain.fluxError/3);
  if (d === 32) {
    assert.ok(plain.profileError < 0.01 && plain.fluxError < 0.005);
    assert.ok(curved.profileError < 0.001 && curved.fluxError < 0.0005);
  }
}
