// Axisymmetric shell. Vectors and angular momenta are in the world frame.
// R maps local to world, row-major. Its middle column is the symmetry axis.
import { shape } from './bottle3d-shape.js';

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
