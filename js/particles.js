// Systems of point particles. A particle is { m, v }: a positive mass and a velocity as an array, with
// the same number of components for every particle. Any consistent units, and one inertial frame.

function check(particles) {
  if (!particles.length) throw new RangeError('A system needs at least one particle');
  const d = particles[0].v.length;
  for (const { m, v } of particles) {
    if (!(m > 0 && Number.isFinite(m))) throw new RangeError('Each mass must be positive and finite');
    if (v.length !== d) throw new RangeError('Velocities must have the same number of components');
    if (!v.every(Number.isFinite)) throw new RangeError('Velocity components must be finite');
  }
  return d;
}

const squared = (v) => v.reduce((sum, x) => sum + x * x, 0);

/** Total mass M. */
export function totalMass(particles) {
  check(particles);
  return particles.reduce((sum, { m }) => sum + m, 0);
}

/** Velocity of the centre of mass, V = Σ m v / M. */
export function centreOfMassVelocity(particles) {
  const d = check(particles);
  const M = totalMass(particles);
  return Array.from({ length: d }, (_, i) => particles.reduce((sum, { m, v }) => sum + m * v[i], 0) / M);
}

/** Kinetic energy, T = Σ m |v|² / 2. */
export function kineticEnergy(particles) {
  check(particles);
  return particles.reduce((sum, { m, v }) => sum + m * squared(v), 0) / 2;
}

/**
 * The kinetic energy in two parts: M |V|² / 2 of the centre of mass and Σ m |v − V|² / 2 relative to it.
 * They add up to `kineticEnergy` (König's theorem).
 */
export function splitKineticEnergy(particles) {
  const V = centreOfMassVelocity(particles);
  return {
    centreOfMass: totalMass(particles) * squared(V) / 2,
    relative: kineticEnergy(particles.map(({ m, v }) => ({ m, v: v.map((x, i) => x - V[i]) }))),
  };
}
