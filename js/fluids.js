// Closed-form reference flows and hydrostatics. SI units, y upwards.
// Gravity denotes a non-negative magnitude. See docs/fluids.md.
import { finite, positive, nonnegative, integer } from './fluid-values.js';

/** Pressure in Pa at depth below a horizontal free surface. */
export function hydrostaticPressure(density, depth, gravity = 9.81, surfacePressure = 0) {
  return finite(finite(surfacePressure) + positive(density) * nonnegative(gravity) * nonnegative(depth));
}

/** Upward force in N in a homogeneous fluid. */
export function buoyancy(density, displacedVolume, gravity = 9.81) {
  return finite(positive(density) * nonnegative(gravity) * nonnegative(displacedVolume));
}

/** Static immersion of a sphere. Ignore air buoyancy, wetting and surface tension. */
export function floatingSphere(radius, mass, density) {
  const diameter = 2 * positive(radius);
  const volume = positive(4/3 * Math.PI * radius ** 3);
  const fullMass = positive(volume * positive(density));
  if (positive(mass) >= fullMass) {
    return { depth: diameter, displacedVolume: volume, state: mass > fullMass ? 'sinks' : 'neutral' };
  }
  // Spherical cap of height h. Its derivative π h (2R − h) is positive
  // inside (0,2R). Solve in fractions of diameter to keep the bracket fixed.
  // For nearly submerged spheres solve for the exposed cap instead.
  const exposed = mass > fullMass / 2;
  const fraction = positive((exposed ? fullMass - mass : mass) / fullMass);
  let lo = 0, hi = Math.sqrt(fraction);
  for (let i = 0; i < 64; i++) {
    const t = (lo + hi) / 2;
    if (t * t * (3 - 2 * t) < fraction) lo = t;
    else hi = t;
  }
  const t = (lo + hi) / 2;
  return { depth: positive(diameter * (exposed ? 1 - t : t)), displacedVolume: positive(mass / density), state: 'floats' };
}

/** Positive flow is along the chosen section normal. */
export function volumeFlux(area, meanVelocity) {
  return finite(positive(area) * finite(meanVelocity));
}

/** Downstream state along a steady, inviscid, incompressible stream tube. */
export function bernoulli({ density, pressure, velocity, area, outletArea, rise = 0, gravity = 9.81 }) {
  const flux = volumeFlux(area, velocity);
  const speed = finite(flux / positive(outletArea));
  const head = (velocity - speed) * (velocity + speed) / 2 - nonnegative(gravity) * finite(rise);
  return { flux, velocity: speed, pressure: finite(finite(pressure) + positive(density) * head) };
}

/** Dynamic viscosity in Pa s. For pipe flow use mean speed and diameter. */
export function reynoldsNumber(density, velocity, length, viscosity) {
  return finite(positive(density) * Math.abs(finite(velocity)) * positive(length) / positive(viscosity));
}

function interior(x, extent) {
  if (nonnegative(x) > positive(extent)) throw new RangeError('Point outside flow domain');
}

/** Steady planar Couette–Poiseuille solution. gradient is dp/dx in Pa/m. */
export function channelFlow(y, { height, viscosity, gradient = 0, lower = 0, upper = 0 }) {
  interior(y, height);
  const slope = finite((finite(upper) - finite(lower)) / height);
  const c = finite(-finite(gradient) / positive(viscosity) / 2);
  const mean = finite((lower + upper) / 2 + c * height ** 2 / 6);
  return {
    velocity: finite(lower + slope * y + c * y * (height - y)),
    shear: finite(viscosity * (slope + c * (height - 2 * y))),
    mean, fluxPerWidth: finite(mean * height),
  };
}

/** Fully developed flow in a straight circular pipe with no slip. */
export function pipeFlow(r, { radius, viscosity, gradient }) {
  interior(r, radius);
  const c = finite(-finite(gradient) / positive(viscosity) / 4);
  const mean = finite(c * radius ** 2 / 2);
  return {
    velocity: finite(c * (radius - r) * (radius + r)),
    shear: finite(gradient * r / 2),
    mean, flux: finite(Math.PI * radius ** 2 * mean),
  };
}

/** Exterior potential flow, uniform stream along +x, positive circulation anticlockwise. */
export function cylinderFlow(x, y, { radius, speed, circulation = 0 }) {
  const r = positive(Math.hypot(finite(x), finite(y)));
  if (r < positive(radius) * (1 - 8 * Number.EPSILON)) throw new RangeError('Inside cylinder');
  const a = (radius / r) ** 2, c = x/r, s = y/r;
  const swirl = finite(circulation) / (2 * Math.PI * r);
  const u = finite(positive(speed) * (1 - a * (c*c - s*s)) - swirl * s);
  const v = finite(-2 * speed * a * c * s + swirl * c);
  return { u, v, cp: finite(1 - (u/speed) ** 2 - (v/speed) ** 2) };
}

/** Exact periodic Navier–Stokes solution, pressure relative to its spatial mean. */
export function taylorGreen2D(x, y, time, { speed, waveNumber, kinematicViscosity, density = 1 }) {
  const k = positive(waveNumber);
  const a = finite(speed) * Math.exp(-2 * nonnegative(kinematicViscosity) * k*k * nonnegative(time));
  const X = finite(k * finite(x)), Y = finite(k * finite(y));
  return {
    u: finite(a * Math.sin(X) * Math.cos(Y)),
    v: finite(-a * Math.cos(X) * Math.sin(Y)),
    pressure: finite(positive(density) * a*a * (Math.cos(2*X) + Math.cos(2*Y)) / 4),
    vorticity: finite(2 * k * a * Math.sin(X) * Math.sin(Y)),
  };
}

/** Linear gravity–capillary modes of a rectangular tank with free contact lines. */
export function sloshingMode({ width, depth, mode = 1, gravity = 9.81, surfaceTension = 0, density = 1000 }) {
  const k = positive(integer(mode) * Math.PI / positive(width));
  const restoring = nonnegative(gravity) + nonnegative(surfaceTension) * k*k / positive(density);
  const omega = positive(Math.sqrt(k * restoring * Math.tanh(k * positive(depth))));
  return { waveNumber: k, omega, period: positive(2 * Math.PI / omega) };
}

export { createFlow2D } from './flow2d.js';
export { createParticleFluid } from './particle-fluid.js';
export { createHybridFluid2D } from './hybrid-fluid.js';
export { createLatticeBoltzmann2D } from './lattice-boltzmann.js';
export { createShallowWater } from './shallow-water.js';
export { createEulerFlow, gasRiemann } from './euler-flow.js';
export { createLatticeBoltzmann3D } from './lattice3d.js';
export { createWebGPULattice3D } from './lattice-webgpu.js';
