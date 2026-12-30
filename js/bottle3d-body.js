// Axisymmetric shell. Vectors and angular momenta are in the world frame.
// R maps local to world, row-major. Its middle column is the symmetry axis.
import { shape, createCavity } from './bottle3d-shape.js';

function rotation(b) {
  const { q, R } = b;
  const length = Math.hypot(...q);
  for (let i = 0; i < 4; i++) q[i] /= length;
  const [a, x, y, z] = q;
  R[0] = 1 - 2 * (y*y + z*z);
  R[1] = 2 * (x*y - z*a);
  R[2] = 2 * (x*z + y*a);
  R[3] = 2 * (x*y + z*a);
  R[4] = 1 - 2 * (x*x + z*z);
  R[5] = 2 * (y*z - x*a);
  R[6] = 2 * (x*z - y*a);
  R[7] = 2 * (y*z + x*a);
  R[8] = 1 - 2 * (x*x + y*y);
}

export function shell(position, velocity, orientation, omega, mass) {
  const T = mass * shape.transverse, A = mass * shape.axial;
  const b = { p: position, v: velocity, q: orientation, w: omega, mass,
    R: new Float64Array(9), T, A, inv: 1 / T, diff: 1 / A - 1 / T };
  rotation(b);
  const { R } = b;
  const parallel = (A - T) * (R[1]*omega[0] + R[4]*omega[1] + R[7]*omega[2]);
  b.L = omega.map((w, i) => T*w + parallel*R[3*i + 1]);
  return b;
}

export function updateSpin(b) {
  const { R, L, inv, diff, w } = b;
  const parallel = diff * (R[1]*L[0] + R[4]*L[1] + R[7]*L[2]);
  w[0] = inv*L[0] + parallel*R[1];
  w[1] = inv*L[1] + parallel*R[4];
  w[2] = inv*L[2] + parallel*R[7];
}

// Exact torque-free symmetric top. Precess about fixed L in the world,
// then spin about local y. Both rates are constant through this drift.
export function rotate(b, dt) {
  const { q, L, R, inv, diff } = b;
  const norm = Math.sqrt(L[0]**2 + L[1]**2 + L[2]**2);
  if (norm === 0) return;
  const precession = 0.5 * dt * inv * norm;
  const spin = 0.5 * dt * diff * (L[0]*R[1] + L[1]*R[4] + L[2]*R[7]);
  const k = Math.sin(precession) / norm;
  const a = Math.cos(precession), x = k*L[0], y = k*L[1], z = k*L[2];
  const t = a*q[0] - x*q[1] - y*q[2] - z*q[3];
  const u = x*q[0] + a*q[1] + y*q[3] - z*q[2];
  const v = y*q[0] + a*q[2] + z*q[1] - x*q[3];
  const w = z*q[0] + a*q[3] + x*q[2] - y*q[1];
  const c = Math.cos(spin), s = Math.sin(spin);
  q[0] = c*t - s*v;
  q[1] = c*u - s*w;
  q[2] = c*v + s*t;
  q[3] = c*w + s*u;
  rotation(b);
  updateSpin(b);
}

// Effective inverse mass along direction n, with a = r × n.
export function inverseMass(b, ax, ay, az) {
  const R = b.R;
  const parallel = R[1]*ax + R[4]*ay + R[7]*az;
  return 1 / b.mass + b.inv*(ax*ax + ay*ay + az*az) + b.diff*parallel*parallel;
}

export function impulse(b, x, y, z, jx, jy, jz) {
  b.v[0] += jx / b.mass;
  b.v[1] += jy / b.mass;
  b.v[2] += jz / b.mass;
  b.L[0] += y*jz - z*jy;
  b.L[1] += z*jx - x*jz;
  b.L[2] += x*jy - y*jx;
  updateSpin(b);
}

// Each frustum is linear in height and radius. Its lowest point lies on
// one of its end rings. Horizontal rings can support a distributed load.
export function floorHeight(R) {
  const tilt = Math.hypot(R[1], R[7]);
  let h = -Infinity;
  for (let i = 0; i < shape.profile.length; i++) {
    const ring = shape.profile[i];
    h = Math.max(h, tilt*ring[1] - R[4]*ring[0]);
  }
  return h;
}

function solve(b, point, mu) {
  const { v, w } = b;
  const { x, y, z } = point;
  const vy = v[1] + w[2]*x - w[0]*z;
  const j = Math.max(0, point.j + (point.target - vy) / inverseMass(b, -z, 0, x));
  impulse(b, x, y, z, 0, j - point.j, 0);
  point.j = j;

  const vx = v[0] + w[1]*z - w[2]*y, vz = v[2] + w[0]*y - w[1]*x;
  const speed = Math.sqrt(vx*vx + vz*vz);
  let tx = point.tx, tz = point.tz;
  if (speed > 0) {
    const dx = vx / speed, dz = vz / speed;
    const k = inverseMass(b, y*dz, z*dx - x*dz, -y*dx);
    tx -= vx / k;
    tz -= vz / k;
  }
  const length = Math.sqrt(tx*tx + tz*tz);
  if (length > mu*j) {
    tx *= mu*j / length;
    tz *= mu*j / length;
  }
  impulse(b, x, y, z, tx - point.tx, 0, tz - point.tz);
  point.tx = tx;
  point.tz = tz;
}

export function createFloor(b, friction) {
  const contacts = Array.from({ length: 4 * shape.profile.length }, () =>
    ({ x: 0, y: 0, z: 0, j: 0, tx: 0, tz: 0, target: 0 }));
  let count;
  const target = (speed, e) => speed < -0.025 ? -e * speed : 0;
  function add(x, y, z, e) {
    const p = contacts[count++];
    p.x = x;
    p.y = y;
    p.z = z;
    p.tx = p.tz = p.j = 0;
    const speed = b.v[1] + b.w[2]*x - b.w[0]*z;
    p.target = target(speed, e);
  }

  return function floor(height, restitution) {
    const { R, v, w, L, mass } = b;
    const tilt = Math.hypot(R[1], R[7]);
    count = 0;
    for (const [u, r] of shape.profile) {
      if (height + R[4]*u - tilt*r > 5e-5) continue;
      if (2 * tilt * r < 5e-5) {
        for (let k = 0; k <= 2; k += 2) {
          add(u*R[1] + r*R[k], -height, u*R[7] + r*R[6+k], restitution);
          add(u*R[1] - r*R[k], -height, u*R[7] - r*R[6+k], restitution);
        }
      } else {
        const offset = u + r * R[4] / tilt;
        add(offset * R[1], -height, offset * R[7], restitution);
      }
    }
    const [vx, vy, vz] = v, [wx, wy, wz] = w, [lx, ly, lz] = L;
    // Start a horizontal end ring with a distributed normal load. The four
    // equal impulses through opposing points have zero net torque. This
    // solves a centred drop exactly and avoids bias from the iteration order.
    if (count === 4 && tilt <= 64 * Number.EPSILON && vy < 0) {
      v[1] = target(vy, restitution);
      const share = mass * (v[1] - vy) / count;
      for (let i = 0; i < count; i++) contacts[i].j = share;
    }
    // Project accumulated impulses onto the unilateral friction cones.
    for (let pass = 0; pass < (count > 1 ? 10 : 5); pass++) {
      for (let i = 0; i < count; i++) solve(b, contacts[i], friction);
    }

    // Coupled normal restitution and sliding can inject energy. Scale all
    // impulses together, retaining the friction bounds. Twice the change in
    // kinetic energy at fraction f is f * (linear + f * quadratic).
    const dx = v[0] - vx, dy = v[1] - vy, dz = v[2] - vz;
    const ax = L[0] - lx, ay = L[1] - ly, az = L[2] - lz;
    const linear = 2 * (mass*(vx*dx + vy*dy + vz*dz) + wx*ax + wy*ay + wz*az);
    const quadratic = mass*(dx*dx + dy*dy + dz*dz) +
      ax*(w[0]-wx) + ay*(w[1]-wy) + az*(w[2]-wz);
    if (quadratic > 0 && linear + quadratic > 0) {
      const f = Math.max(0, -linear / quadratic);
      v[0] = vx + f*dx;
      v[1] = vy + f*dy;
      v[2] = vz + f*dz;
      L[0] = lx + f*ax;
      L[1] = ly + f*ay;
      L[2] = lz + f*az;
      updateSpin(b);
    }
    // A final sliding impulse can leave a closing normal speed, especially
    // at high friction. Each extra normal impulse removes kinetic energy
    // and can only widen the admissible tangent impulse interval.
    for (let pass = 0; pass < 4; pass++) {
      let corrected = false;
      for (let i = 0; i < count; i++) {
        const { x, y, z } = contacts[i];
        const speed = v[1] + w[2]*x - w[0]*z;
        if (speed < -1e-12) {
          const j = -speed / inverseMass(b, -z, 0, x);
          impulse(b, x, y, z, 0, j, 0);
          corrected = true;
        }
      }
      if (!corrected || count === 1) break;
    }
  };
}

// Initial conditions and observables shared by CPU and GPU bottle solvers.

function vector(v, length, limit) {
  if (!Array.isArray(v) || v.length !== length || !Array.from(v).every(Number.isFinite) ||
      Math.hypot(...v) > limit) throw new RangeError('Invalid launch vector');
  return [...v];
}

function seed(b, sites, fill) {
  const n = fill ? Math.max(1, Math.round(sites.length * fill)) : 0;
  const mass = n ? 1000 * shape.volume * fill / n : 0;
  if (n && !Number.isFinite(1 / mass)) throw new RangeError('Water mass too small');
  const array = () => new Float64Array(n);
  const x = array(), y = array(), z = array(), vx = array(), vy = array(), vz = array();
  const { R, w } = b;
  let sx = 0, sy = 0, sz = 0;
  for (let i = 0; i < n; i++) {
    const [u, v, a] = sites[i];
    const rx = R[0]*u + R[1]*v + R[2]*a;
    const ry = R[3]*u + R[4]*v + R[5]*a;
    const rz = R[6]*u + R[7]*v + R[8]*a;
    x[i] = b.p[0] + rx;
    y[i] = b.p[1] + ry;
    z[i] = b.p[2] + rz;
    vx[i] = w[1]*rz - w[2]*ry;
    vy[i] = w[2]*rx - w[0]*rz;
    vz[i] = w[0]*ry - w[1]*rx;
    sx += vx[i];
    sy += vy[i];
    sz += vz[i];
  }
  // Keep the prescribed velocity at the combined centre as fill changes.
  const share = mass / (b.mass + n * mass);
  b.v[0] -= share*sx;
  b.v[1] -= share*sy;
  b.v[2] -= share*sz;
  for (let i = 0; i < n; i++) {
    vx[i] += b.v[0];
    vy[i] += b.v[1];
    vz[i] += b.v[2];
  }
  return { x, y, z, vx, vy, vz, mass };
}

function totals(b, p, gravity) {
  const { x, y, z, vx, vy, vz, mass: m } = p;
  const mass = b.mass + m*x.length;
  const centre = b.p.map(u => b.mass*u);
  const momentum = b.v.map(u => b.mass*u);
  let kinetic = 0;
  for (let k = 0; k < 3; k++) kinetic += (b.mass*b.v[k]**2 + b.L[k]*b.w[k])/2;
  for (let i = 0; i < x.length; i++) {
    centre[0] += m*x[i]; centre[1] += m*y[i]; centre[2] += m*z[i];
    momentum[0] += m*vx[i]; momentum[1] += m*vy[i]; momentum[2] += m*vz[i];
    kinetic += m*(vx[i]**2 + vy[i]**2 + vz[i]**2)/2;
  }
  for (let k = 0; k < 3; k++) centre[k] /= mass;
  const angularMomentum = [...b.L];
  function orbital(rx, ry, rz, u, v, w, mass) {
    angularMomentum[0] += mass*(ry*w - rz*v);
    angularMomentum[1] += mass*(rz*u - rx*w);
    angularMomentum[2] += mass*(rx*v - ry*u);
  }
  orbital(b.p[0]-centre[0], b.p[1]-centre[1], b.p[2]-centre[2], ...b.v, b.mass);
  for (let i = 0; i < x.length; i++) {
    orbital(x[i]-centre[0], y[i]-centre[1], z[i]-centre[2], vx[i], vy[i], vz[i], m);
  }
  return { mass, centre, momentum, angularMomentum, kinetic, potential: gravity*mass*centre[1] };
}

export function prepareBottle(options, allowDFSPH = false) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('Invalid options');
  const { columns = 7, fill = 0.35, emptyMass = 0.025, method = 'pbf', wasm,
    position = [0, 0.6, 0], velocity = [0, 2.5, 0], orientation = [1, 0, 0, 0],
    omega = [2, 1, 25], gravity = 9.81, floor = true, friction = 0.5, restitution = 0.15,
    refinement = 1 } = options;
  if (!Number.isInteger(columns) || columns < 5 || columns > 11 ||
      !Number.isInteger(refinement) || refinement < 1 || refinement > 4 ||
      ![fill, emptyMass, gravity, friction, restitution].every(Number.isFinite) ||
      fill < 0 || fill > 1 || emptyMass < 0.01 || emptyMass > 0.5 || gravity < 0 || gravity > 25 ||
      friction < 0 || friction > 2 || restitution < 0 || restitution > 1 || typeof floor !== 'boolean' ||
      (method !== 'sph' && method !== 'pbf' && !(allowDFSPH && method === 'dfsph'))) {
    throw new RangeError('Invalid bottle parameters');
  }
  const q = vector(orientation, 4, 2);
  if (Math.abs(Math.hypot(...q) - 1) > 1e-10) throw new RangeError('Expected a unit quaternion');
  const b = shell(vector(position, 3, 100), vector(velocity, 3, 15), q, vector(omega, 3, 50), emptyMass);
  if (floor && b.p[1] < floorHeight(b.R) - 1e-14) throw new RangeError('Bottle starts below floor');
  const spacing = shape.diameter / columns;
  const { project, sites } = createCavity(spacing);
  const p = seed(b, sites, fill);
  const count = p.x.length;
  const radius = Math.max(...shape.profile.map(([h, r]) => Math.hypot(h, r)));
  return { b, p, count, method, spacing, project, gravity, floor, friction, restitution, refinement, radius, wasm };
}

export function bottleSnapshot(b, p, frame, spacing, gravity, contact, firstImpact) {
  return { time: frame/60, spacing, profile: shape.profile.map(ring => [...ring]), volume: shape.volume,
    body: { position: [...b.p], velocity: [...b.v], orientation: [...b.q], omega: [...b.w],
      mass: b.mass, inertia: [b.T, b.A, b.T] },
    particles: { mass: p.mass, x: p.x.slice(), y: p.y.slice(), z: p.z.slice(),
      vx: p.vx.slice(), vy: p.vy.slice(), vz: p.vz.slice() },
    totals: totals(b, p, gravity), contact, firstImpact: firstImpact && structuredClone(firstImpact) };
}
