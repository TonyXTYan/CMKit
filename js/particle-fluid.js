import { particleKernel } from './particle-kernel.js';
import { finite, integer, nonnegative, positive } from './fluid-values.js';

const names = ['x', 'y', 'z', 'vx', 'vy', 'vz'];
function vector(x, d) {
  if (!(Array.isArray(x) || x instanceof Float64Array) || x.length !== d) {
    throw new RangeError('Wrong particle vector dimension');
  }
  return Array.from(x, finite);
}

function initialState(positions, velocities, d) {
  const n = positions.length;
  const p = Object.fromEntries(names.map(key => [key, new Float64Array(n)]));
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const x = vector(positions[i], d);
    const key = x.join(',');
    if (seen.has(key)) throw new RangeError('Coincident particle centres');
    seen.add(key);
    const v = velocities === undefined ? [0,0,0] : vector(velocities[i], d);
    for (let k = 0; k < d; k++) {
      p[names[k]][i] = x[k];
      p[names[k+3]][i] = v[k];
    }
  }
  return p;
}

// Restore the missing Wendland support beside a stationary rectangular
// wall. At a flat face sum one layer of ghost sites, aligned tangentially
// with the fluid particle. Subtract edges counted twice and restore corners.
// The negative derivative of this wall contribution enters the pressure
// solve and supplies the reaction on the box. There is no tangential drag.
export function boxSupport(bounds, n, h, d) {
  const lo = vector(bounds[0], d), hi = vector(bounds[1], d);
  const bx = new Float64Array(n), by = new Float64Array(n), bz = new Float64Array(n);
  const gradients = [bx, by, bz], separation = new Float64Array(6);
  const scale = 0.25 / (h*h);
  let reaction;
  function fill(p, density) {
    bx.fill(0); by.fill(0); bz.fill(0);
    for (let i = 0; i < n; i++) {
      let mask = 0;
      for (let a = 0; a < d; a++) {
        const q = p[names[a]][i];
        separation[2*a] = q - lo[a] + h/2;
        separation[2*a+1] = q - hi[a] - h/2;
        if (separation[2*a] < 2*h) mask |= 1 << (2*a);
        if (separation[2*a+1] > -2*h) mask |= 2 << (2*a);
      }
      for (let set = mask; set; set = (set-1)&mask) {
        // A ghost cannot be on two opposite sides at once.
        if (set & (set >> 1) & 21) continue;
        let r2 = 0, count = 0;
        for (let j = 0; j < 2*d; j++) if (set & (1<<j)) {
          r2 += separation[j] ** 2;
          count++;
        }
        const sign = count === 2 ? -1 : 1;
        for (let k = 0; k <= d-count; k++) {
          const q = Math.sqrt((r2 + k*h*h) * scale);
          if (q >= 1) break;
          const copies = k === 0 ? sign : k === 1 ? sign*2*(d-count) : 4*sign;
          const t = 1-q, cube = t*t*t*copies;
          density[i] += cube*t*(1+4*q);
          for (let j = 0; j < 2*d; j++) if (set & (1<<j)) {
            gradients[j >> 1][i] += 20*scale*cube*separation[j];
          }
        }
      }
    }
  }
  function react(i, impulse) {
    reaction[0] -= impulse*bx[i];
    reaction[1] -= impulse*by[i];
    reaction[2] -= impulse*bz[i];
  }
  return { bx, by, bz, fill, react, setImpulse: v => { reaction = v; } };
}

// Positive signed distance on the fluid side. Each boundary may move.
// Contacts cache normals and normal speeds during a pressure solve.
function makeWalls(d, h, bounds, boundaries, maxWallSpeed) {
  const lo = bounds && vector(bounds[0], d), hi = bounds && vector(bounds[1], d);
  if ((bounds !== undefined && (!Array.isArray(bounds) || bounds.length !== 2 ||
      lo.some((x,i) => hi[i]-x < h))) || !Array.isArray(boundaries) ||
      !Array.from(boundaries).every(f => typeof f === 'function')) {
    throw new RangeError('Invalid particle boundaries');
  }
  const shapes = boundaries.slice();
  const radius = h/2, tolerance = 1e-10 * h;
  const axes = [[1,0,0], [0,1,0], [0,0,1]];
  const negative = axes.map(x => x.map(v => -v));
  const contacts = [];

  function collect(p, time, initial = false) {
    const { x, y, z } = p;
    contacts.length = 0;
    if (!bounds && !shapes.length) return;
    for (let i = 0; i < x.length; i++) {
      const q = [x[i], y[i], z[i]];
      const start = contacts.length;
      for (let pass = 0; ; pass++) {
        if (pass === 512) throw new RangeError('Unresolved wall intersection');
        contacts.length = start;
        let moved = false;
        if (bounds) for (let k = 0; k < d; k++) {
          const a = lo[k]+radius, b = hi[k]-radius;
          if (q[k] < a-tolerance || q[k] > b+tolerance) moved = true;
          q[k] = Math.max(a, Math.min(b, q[k]));
          if (q[k] <= a+tolerance) contacts.push({ i, normal: axes[k], speed: 0 });
          if (q[k] >= b-tolerance) contacts.push({ i, normal: negative[k], speed: 0 });
        }
        for (const shape of shapes) {
          const result = shape(q.slice(0,d), time);
          const distance = finite(result?.distance);
          if (distance > radius + tolerance) continue;
          const normal = vector(result.normal, d);
          const length = Math.hypot(...normal);
          if (Math.abs(length-1) > 1e-9) throw new RangeError('Invalid wall normal');
          for (let k = 0; k < d; k++) normal[k] /= length;
          const speed = result.velocity === undefined ? 0 : vector(result.velocity, d)
            .reduce((s, v, k) => s + v*normal[k], 0);
          if (!Number.isFinite(speed) || Math.abs(speed) > maxWallSpeed*(1+1e-9)) {
            throw new RangeError('Wall speed above maxWallSpeed');
          }
          if (d === 2) normal.push(0);
          if (distance < radius - tolerance) {
            for (let k = 0; k < d; k++) q[k] += (radius-distance) * normal[k];
            moved = true;
          }
          contacts.push({ i, normal, speed });
        }
        if (!moved) break;
        if (initial) throw new RangeError('Initial particle intersects a wall');
      }
      x[i] = q[0]; y[i] = q[1]; z[i] = q[2];
    }
  }

  function resolve({ vx, vy, vz }, impulse) {
    for (let start = 0; start < contacts.length;) {
      const { i } = contacts[start];
      let end = start+1;
      while (end < contacts.length && contacts[end].i === i) end++;
      // Project onto all n·v >= wall speed constraints for this particle.
      // At an oblique corner a later contact can undo an earlier one or
      // make it redundant. Permit each accumulated impulse to decrease
      // back to zero. Single contacts and box normals need only one pass.
      const coupled = shapes.length && end > start+1;
      let scale = Math.max(1,Math.abs(vx[i]),Math.abs(vy[i]),Math.abs(vz[i]));
      for (let pass = 0; ; pass++) {
        if (pass === 512) throw new RangeError('Unresolved wall velocities');
        let change = 0;
        for (let k = start; k < end; k++) {
          const contact = contacts[k];
          const [a,b,c] = contact.normal;
          const previous = pass ? contact.lambda : 0;
          const closing = contact.speed - (vx[i]*a + vy[i]*b + vz[i]*c);
          const delta = Math.max(-previous,closing);
          if (coupled) {
            contact.lambda = previous+delta;
            scale = Math.max(scale,Math.abs(contact.speed));
            change = Math.max(change,Math.abs(delta));
          }
          if (!delta) continue;
          vx[i] += delta*a; vy[i] += delta*b; vz[i] += delta*c;
          impulse[0] -= delta*a; impulse[1] -= delta*b; impulse[2] -= delta*c;
        }
        if (change <= 64*Number.EPSILON*scale) break;
      }
      start = end;
    }
  }
  return { collect, resolve };
}

// Shared by adaptive CPU steps and fixed WebGPU ticks. Both signs of
// zero disable a term. Dividing by -0 could invalidate all four limits.
export function forceStepLimit(h,density,soundSpeed,gravity,artificialViscosity,kinematicViscosity,surfaceTension) {
  return Math.min(
    nonnegative(gravity) ? 0.25 * Math.sqrt(h / gravity) : Infinity,
    nonnegative(surfaceTension) ? 0.05 * Math.sqrt(density*h**3 / surfaceTension) : Infinity,
    nonnegative(kinematicViscosity) ? 0.01 * h*h / kinematicViscosity : Infinity,
    nonnegative(artificialViscosity) ? 0.1*h / (artificialViscosity*soundSpeed) : Infinity);
}

/** Equal-mass 2D or 3D particle fluid. Positions and velocities use SI
 * units, and 2D results are per metre of depth. See docs/particle-fluid.md. */
export function createParticleFluid({ positions, velocities, spacing: h, method = 'dfsph',
  density = 1000, gravity = 9.81, soundSpeed = 6, artificialViscosity = 0.05,
  kinematicViscosity = 0, surfaceTension = 0, maxStep, bounds, boundaries = [], maxWallSpeed = 0,
  maxIterations = 256, densityTolerance = 1e-4, divergenceTolerance = 1e-3 }) {
  const n = positions?.length, d = positions?.[0]?.length;
  if (!Array.isArray(positions) || !n || n > 65535 || (d !== 2 && d !== 3) ||
      (velocities !== undefined && (!Array.isArray(velocities) || velocities.length !== n)) ||
      !['sph', 'pbf', 'dfsph'].includes(method)) throw new RangeError('Invalid fluid input');
  const particleMass = positive(positive(density) * positive(h) ** d);
  const mass = positive(n * particleMass);
  positive(soundSpeed);
  nonnegative(maxWallSpeed);
  positive(densityTolerance);
  positive(divergenceTolerance);
  integer(maxIterations);
  const limit = Math.min(maxStep === undefined ? Infinity : positive(maxStep),
    forceStepLimit(h,density,soundSpeed,gravity,artificialViscosity,kinematicViscosity,surfaceTension));
  const walls = makeWalls(d, h, bounds, boundaries, maxWallSpeed);
  const box = bounds && boxSupport(bounds, n, h, d);
  const kernel = particleKernel(n, h, { dimensions: d, box, method, soundSpeed,
    artificialViscosity, kinematicViscosity, surfaceTension, density });
  let state = initialState(positions, velocities, d), work = structuredClone(state);
  walls.collect(state, 0, true);
  let time = 0, wallImpulse = new Array(d).fill(0);
  let stats = { substeps: 0, iterations: 0, densityResidual: 0, divergenceResidual: 0 };

  function step(seconds) {
    const end = finite(time + positive(seconds));
    if (end === time) throw new RangeError('Unresolvable particle time');
    for (const name of names) work[name].set(state[name]);
    const { x, y, z, vx, vy, vz } = work;
    const impulse = [0,0,0];
    if (box) box.setImpulse(impulse);
    const resolve = () => walls.resolve(work, impulse);
    let t = time, substeps = 0, iterations = 0, densityResidual = 0, divergenceResidual = 0;
    walls.collect(work, t);
    while (t < end) {
      let speed = 0;
      for (let i = 0; i < n; i++) speed = Math.max(speed, vx[i]**2 + vy[i]**2 + vz[i]**2);
      const dtMax = Math.min(limit, 0.25*h / (Math.sqrt(speed) + maxWallSpeed +
        (method === 'sph' ? soundSpeed : 0)));
      const dt = (end-t) / Math.max(1, Math.ceil((end-t) / dtMax));
      if (!(t+dt > t) || ++substeps > 100000) throw new RangeError('Unresolvable particle step');
      for (let i = 0; i < n; i++) vy[i] -= 0.5 * dt * gravity;
      kernel.kick(work, dt);
      if (method === 'dfsph') {
        const result = kernel.solve(work, dt, resolve, densityTolerance, maxIterations);
        densityResidual = Math.max(densityResidual, result.residual);
        iterations += result.passes;
      } else resolve();
      for (let i = 0; i < n; i++) {
        x[i] = finite(x[i] + dt * vx[i]);
        y[i] = finite(y[i] + dt * vy[i]);
        z[i] = finite(z[i] + dt * vz[i]);
        vy[i] -= 0.5 * dt * gravity;
      }
      t += dt;
      walls.collect(work, t);
      if (method === 'dfsph') {
        const result = kernel.solve(work, 0, resolve, divergenceTolerance, maxIterations);
        divergenceResidual = Math.max(divergenceResidual, result.residual);
        iterations += result.passes;
      } else resolve();
    }
    for (const v of [vx, vy, vz]) for (let i = 0; i < n; i++) finite(v[i]);
    finite(densityResidual);
    finite(divergenceResidual);
    wallImpulse = impulse.slice(0,d).map(x => finite(particleMass * x));
    stats = { substeps, iterations, densityResidual, divergenceResidual };
    [state, work] = [work, state];
    time = end;
  }

  function snapshot() {
    const { x, y, z, vx, vy, vz } = state;
    const momentum = [0,0,0], angularMomentum = [0,0,0], centre = [0,0,0];
    const positions = [], velocities = [];
    let kineticEnergy = 0;
    for (let i = 0; i < n; i++) {
      positions.push([x[i],y[i],z[i]].slice(0,d));
      velocities.push([vx[i],vy[i],vz[i]].slice(0,d));
      for (let k = 0; k < d; k++) {
        centre[k] += positions[i][k]/n;
        momentum[k] += particleMass*velocities[i][k];
      }
      angularMomentum[0] += particleMass*(y[i]*vz[i] - z[i]*vy[i]);
      angularMomentum[1] += particleMass*(z[i]*vx[i] - x[i]*vz[i]);
      angularMomentum[2] += particleMass*(x[i]*vy[i] - y[i]*vx[i]);
      kineticEnergy += 0.5*particleMass*(vx[i]**2 + vy[i]**2 + vz[i]**2);
    }
    return { time, positions, velocities, particleMass, mass, centre: centre.slice(0,d),
      momentum: momentum.slice(0,d), angularMomentum, kineticEnergy: finite(kineticEnergy),
      wallImpulse: wallImpulse.slice(), ...stats,
      converged: method === 'dfsph' ? stats.densityResidual <= densityTolerance &&
        stats.divergenceResidual <= divergenceTolerance : null,
      ...kernel.measure(state) };
  }
  return { step, snapshot };
}
