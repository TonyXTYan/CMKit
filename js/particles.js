// Systems of point particles. A particle is { m, v }: a positive mass and a velocity as an array, with
// the same number of components for every particle. Any consistent units, and one inertial frame.
// Input that isn't finite is refused, and so is a result too large for a double.

function check(particles) {
  if (!particles.length) throw new RangeError('A system needs at least one particle');
  const d = particles[0].v.length;
  for (const { m, v } of particles) {
    if (!(m > 0 && Number.isFinite(m))) throw new RangeError('Each mass must be positive and finite');
    if (v.length !== d) throw new RangeError('Velocities must have the same number of components');
    // Array.from fills the holes of a sparse array, which `every` would skip.
    if (!Array.from(v).every(Number.isFinite)) throw new RangeError('Velocity components must be finite');
  }
  return d;
}

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('The result is too large for a double');
  return x;
}

// m |v|² / 2. The products run from the mass outwards, so none of them is larger than both m and the result.
const energy = (m, v) => v.reduce((sum, x) => sum + m * x * x / 2, 0);

/** Total mass M. */
export function totalMass(particles) {
  check(particles);
  return finite(particles.reduce((sum, { m }) => sum + m, 0));
}

/** Velocity of the centre of mass, V = Σ m v / M. Only the ratios of the masses enter. */
export function centreOfMassVelocity(particles) {
  const d = check(particles);
  const largest = particles.reduce((most, { m }) => Math.max(most, m), 0);
  const total = particles.reduce((sum, { m }) => sum + m / largest, 0);
  return Array.from({ length: d }, (_, i) =>
    finite(particles.reduce((sum, { m, v }) => sum + (m / largest) * v[i], 0) / total));
}

/** Kinetic energy, T = Σ m |v|² / 2. */
export function kineticEnergy(particles) {
  check(particles);
  return finite(particles.reduce((sum, { m, v }) => sum + energy(m, v), 0));
}

/**
 * The kinetic energy in two parts: M |V|² / 2 of the centre of mass and Σ m |v − V|² / 2 relative to it.
 * They add up to `kineticEnergy` (König's theorem).
 */
export function splitKineticEnergy(particles) {
  const V = centreOfMassVelocity(particles);
  return {
    centreOfMass: finite(energy(totalMass(particles), V)),
    relative: kineticEnergy(particles.map(({ m, v }) => ({ m, v: v.map((x, i) => x - V[i]) }))),
  };
}
