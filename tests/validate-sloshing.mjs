// Optional longer tank check. Pass one or more multiples of three for
// the number of columns. Use the same initial flow for each method.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { sloshingMode, createParticleFluid } from '@tonyxtyan/cmkit/fluids';

const width = 0.6, depth = 0.2, amplitude = 0.02;
const { period, waveNumber: k, omega } = sloshingMode({ width, depth });
const { values, positionals } = parseArgs({
  options: { iterations: { type: 'string' } }, allowPositionals: true,
});
const maxIterations = values.iterations === undefined ? undefined : Number(values.iterations);
if (maxIterations !== undefined) assert.ok(Number.isSafeInteger(maxIterations) && maxIterations > 0);
const sizes = positionals.length ? positionals.map(Number) : [18,24,36];
console.log('Linear theory period (s)', period);
for (const columns of sizes) {
  assert.ok(Number.isInteger(columns) && columns >= 18 && columns % 3 === 0);
  const h = width / columns;
  const positions = Array.from({ length: columns**2 / 3 }, (_, i) =>
    [(i % columns + 0.5) * h, (Math.floor(i / columns) + 0.5) * h]);
  // Gradient of cos(kx)cosh(ky) scaled to give maximum vertical free
  // surface speed amplitude × ω, and no normal speed on the other walls.
  const speed = amplitude * omega / Math.sinh(k * depth);
  const velocities = positions.map(([x,y]) =>
    [-speed*Math.sin(k*x)*Math.cosh(k*y), speed*Math.cos(k*x)*Math.sinh(k*y)]);
  for (const method of ['sph','pbf','dfsph']) {
    const sim = createParticleFluid({ method, positions, velocities, spacing: h,
      bounds: [[0,0],[width,width]], soundSpeed: 18, artificialViscosity: 0.02,
      maxStep: h / (method === 'pbf' ? 20 : 10), maxIterations });
    let previous = 0, peak = 0, closing = 0;
    let limited = 0, densityError = 0, rateError = 0, passes = 0;
    const crossings = [];
    for (let i = 0; i < 120; i++) {
      sim.step(period / 60);
      const { centre, maxCompression, maxCompressionRate, densityResidual,
        divergenceResidual, converged, iterations } = sim.snapshot();
      const x = centre[0] - width/2;
      if (previous*x < 0) crossings.push(period/60 * (i + previous / (previous-x)));
      previous = x;
      peak = Math.max(peak, maxCompression);
      closing = Math.max(closing, maxCompressionRate);
      if (converged === false) limited++;
      passes += iterations;
      densityError = Math.max(densityError,densityResidual);
      rateError = Math.max(rateError,divergenceResidual);
    }
    const measured = crossings[2] - crossings[0]; // first two crossings in the same direction
    const relativeError = measured/period - 1;
    console.log({ method, columns, particles: positions.length, measured, relativeError, peak, closing });
    if (method === 'dfsph') {
      console.log({ maxIterations: maxIterations ?? 'default', limited, densityError, rateError, passes });
      if (maxIterations === undefined && [18,24,36,48,60].includes(columns)) assert.equal(limited,0);
    }
    assert.ok(Math.abs(relativeError) < 0.2 && peak < 0.1);
  }
}
