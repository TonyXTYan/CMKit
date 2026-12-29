// Optional cylinder wake, Re = 100. Samples are in lattice units.
// Example: node tests/validate-wake.mjs 10 14
import assert from 'node:assert/strict';
import { createLatticeBoltzmann2D } from '@tonyxtyan/cmkit/fluids';

const args = process.argv.slice(2);
const obstacleBoundary = args.includes('--interpolated') ? 'interpolated' : 'halfway';
const sizes = args.filter(x => x !== '--interpolated').map(Number);
if (!sizes.length) sizes.push(10);
const re = 100, u = 0.06, stride = 10;
for (const d of sizes) {
  assert.ok(Number.isInteger(d) && d >= 10);
  const nx = 24*d, ny = 10*d, x0 = 5*d, y0 = ny/2;
  const sim = createLatticeBoltzmann2D({
    nx, ny, obstacleBoundary, periodic: [false,true], inletSpeed: u, relaxationTime: 0.5 + 3*u*d/re,
    solid: (x,y) => (x-x0)**2 + (y-y0)**2 <= d*d/4,
    // Break reflection symmetry once. There is no periodic driving.
    velocity: (x,y) => [u,0.1*u * Math.exp(-(((x-x0-d)/d)**2 + ((y-y0)/d)**2))],
  });
  const lift = [], crossings = [];
  let drag = 0;
  sim.step(Math.round(60*d/u));
  const interval = stride*u/d;
  for (let i = 0; i*interval < 50; i++) {
    const { obstacleForce: [fx,fy] } = sim.step(stride);
    drag += 2*fx/(u*u*d);
    const cl = 2*fy/(u*u*d);
    if (lift.at(-1) < 0 && cl >= 0) crossings.push(interval * (i + lift.at(-1)/(lift.at(-1)-cl)));
    lift.push(cl);
  }

  // Independent frequency estimates from lift crossings and the peak
  // of a Hann-windowed spectrum over 0.02 ≤ f D / U ≤ 0.6.
  const mean = lift.reduce((a,b) => a+b) / lift.length;
  const signal = lift.map((v,i) => (v-mean) * (1-Math.cos(2*Math.PI*i/(lift.length-1))));
  let peak = 0, amplitude = 0;
  for (let k = 40; k <= 1200; k++) {
    const f = k/2000;
    let x = 0, y = 0;
    for (let i = 0; i < signal.length; i++) {
      const angle = 2*Math.PI*f*i*interval;
      x += signal[i]*Math.cos(angle);
      y += signal[i]*Math.sin(angle);
    }
    const a = 2*Math.hypot(x,y)/(signal.length-1);
    if (a > amplitude) { amplitude = a; peak = f; }
  }
  const crossingRate = (crossings.length-1)/(crossings.at(-1)-crossings[0]);
  const { maxMach, time } = sim.snapshot();
  console.log({ obstacleBoundary, d, time, peak, crossingRate, amplitude, meanDrag: drag/lift.length, maxMach });
  assert.ok(crossings.length >= 6 && amplitude > 0.1);
  assert.ok(Math.abs(peak-crossingRate) < 0.01 && Math.abs(peak-0.167) < 0.025);
}
