// Sealed 3D bottle flip. SI units, world y upwards, active scalar-first
// quaternions. The shell origin is its own centre of mass.
import { createFluid3D, sound } from './particle-kernel.js';
import { createWasmFluid3D } from './bottle3d-wasm.js';
import { prepareBottle, bottleSnapshot, rotate, inverseMass, impulse, updateSpin, floorHeight, createFloor } from './bottle3d-body.js';

// Projection by d_i changes the centre and adds m Σ d_i × (v_i − V)
// to angular momentum about it. Restore both by a translation and a common
// rigid velocity field. This leaves all wall-normal relative speeds unchanged.
function correct(b, p, dx, dy, dz, lx, ly, lz) {
  const { x, y, z, vx, vy, vz, mass: m } = p;
  const M = b.mass + x.length*m;
  let cx = 0, cy = 0, cz = 0, px = 0, py = 0, pz = 0;
  let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
  for (let i = 0; i < x.length; i++) {
    const u = x[i] - b.p[0], v = y[i] - b.p[1], w = z[i] - b.p[2];
    cx += u; cy += v; cz += w;
    px += vx[i]; py += vy[i]; pz += vz[i];
    xx += u*u; yy += v*v; zz += w*w;
    xy += u*v; yz += v*w; zx += w*u;
  }
  cx *= m/M; cy *= m/M; cz *= m/M;
  px = (m*px + b.mass*b.v[0])/M;
  py = (m*py + b.mass*b.v[1])/M;
  pz = (m*pz + b.mass*b.v[2])/M;
  // Inertia tensor about the combined centre via the parallel-axis theorem.
  const a = b.R[1], c = b.R[4], e = b.R[7], diff = b.A - b.T;
  const A = b.T + diff*a*a + m*(yy+zz) - M*(cy*cy+cz*cz);
  const B = b.T + diff*c*c + m*(zz+xx) - M*(cz*cz+cx*cx);
  const C = b.T + diff*e*e + m*(xx+yy) - M*(cx*cx+cy*cy);
  const D = diff*a*c - m*xy + M*cx*cy;
  const E = diff*c*e - m*yz + M*cy*cz;
  const F = diff*e*a - m*zx + M*cz*cx;
  const scale = -m / (A*(B*C-E*E) + D*(E*F-D*C) + F*(D*E-B*F));
  lx -= dy*pz - dz*py;
  ly -= dz*px - dx*pz;
  lz -= dx*py - dy*px;
  const wx = scale*((B*C-E*E)*lx + (E*F-D*C)*ly + (D*E-B*F)*lz);
  const wy = scale*((E*F-D*C)*lx + (A*C-F*F)*ly + (D*F-A*E)*lz);
  const wz = scale*((D*E-B*F)*lx + (D*F-A*E)*ly + (A*B-D*D)*lz);
  const parallel = diff * (a*wx + c*wy + e*wz);
  b.L[0] += b.T*wx + parallel*a;
  b.L[1] += b.T*wy + parallel*c;
  b.L[2] += b.T*wz + parallel*e;
  updateSpin(b);
  dx *= m/M; dy *= m/M; dz *= m/M;
  for (let i = 0; i < x.length; i++) {
    const u = x[i] - b.p[0] - cx, v = y[i] - b.p[1] - cy, w = z[i] - b.p[2] - cz;
    vx[i] += wy*w - wz*v;
    vy[i] += wz*u - wx*w;
    vz[i] += wx*v - wy*u;
    x[i] -= dx; y[i] -= dy; z[i] -= dz;
  }
  b.v[0] -= wy*cz - wz*cy;
  b.v[1] -= wz*cx - wx*cz;
  b.v[2] -= wx*cy - wy*cx;
  b.p[0] -= dx; b.p[1] -= dy; b.p[2] -= dz;
}

function wall(b, p, i, rx, ry, rz, nx, ny, nz) {
  const { vx, vy, vz, mass } = p;
  const { w, v } = b;
  const ax = ry*nz - rz*ny, ay = rz*nx - rx*nz, az = rx*ny - ry*nx;
  const closing = ax*w[0] + ay*w[1] + az*w[2] +
    nx*(v[0] - vx[i]) + ny*(v[1] - vy[i]) + nz*(v[2] - vz[i]);
  if (closing > 0) {
    const j = closing / (1 / mass + inverseMass(b, ax, ay, az));
    vx[i] += nx*j/mass;
    vy[i] += ny*j/mass;
    vz[i] += nz*j/mass;
    impulse(b, rx, ry, rz, -nx*j, -ny*j, -nz*j);
  }
}

function drift(b, p, dt, gravity, project, out, reverse, contacts) {
  let n = 0;
  const { x, y, z, vx, vy, vz } = p;
  const { R, v } = b;
  const gdt = dt*gravity;
  b.p[0] += dt*v[0];
  b.p[1] += dt*(v[1] - gdt/2);
  b.p[2] += dt*v[2];
  v[1] -= gdt;
  rotate(b, dt);
  let dx = 0, dy = 0, dz = 0, lx = 0, ly = 0, lz = 0;
  for (let k = 0; k < x.length; k++) {
    const i = reverse ? x.length - k - 1 : k;
    x[i] += dt*vx[i];
    y[i] += dt*(vy[i] - gdt/2);
    z[i] += dt*vz[i];
    vy[i] -= gdt;
    const rx = x[i] - b.p[0], ry = y[i] - b.p[1], rz = z[i] - b.p[2];
    if (!project(R[0]*rx + R[3]*ry + R[6]*rz, R[1]*rx + R[4]*ry + R[7]*rz,
                 R[2]*rx + R[5]*ry + R[8]*rz, out)) continue;
    const nx = R[0]*out[3] + R[1]*out[4] + R[2]*out[5];
    const ny = R[3]*out[3] + R[4]*out[4] + R[5]*out[5];
    const nz = R[6]*out[3] + R[7]*out[4] + R[8]*out[5];
    wall(b, p, i, rx, ry, rz, nx, ny, nz);
    contacts[n++] = i;
    contacts[n++] = nx;
    contacts[n++] = ny;
    contacts[n++] = nz;
    const u = R[0]*out[0] + R[1]*out[1] + R[2]*out[2] - rx;
    const t = R[3]*out[0] + R[4]*out[1] + R[5]*out[2] - ry;
    const s = R[6]*out[0] + R[7]*out[1] + R[8]*out[2] - rz;
    x[i] += u; y[i] += t; z[i] += s;
    dx += u; dy += t; dz += s;
    lx += t*vz[i] - s*vy[i];
    ly += s*vx[i] - u*vz[i];
    lz += u*vy[i] - t*vx[i];
  }
  if (dx || dy || dz || lx || ly || lz) correct(b, p, dx, dy, dz, lx, ly, lz);
  return n;
}

/** Headless 3D flip. See docs/bottle3d.md for the model, controls and benchmark. */
export function createBottleFlip3D(options = {}) {
  const { b, p, count, method, spacing, project, gravity, floor, friction, restitution,
    refinement, radius, wasm } = prepareBottle(options);
  const kick = wasm === undefined ? createFluid3D(count, spacing, method) : createWasmFluid3D(wasm)(count, spacing, method);
  const out = new Float64Array(6), contacts = new Float64Array(4 * count);
  const solveFloor = createFloor(b, friction);
  let frame = 0, sinceFloor = Infinity, firstImpact = null, contact = false, reverse = false;

  function step(frames = 1) {
    if (!Number.isSafeInteger(frames) || frames < 0) throw new RangeError('Expected a non-negative frame count');
    for (let f = 0; f < frames; f++) {
      let left = 1/60;
      contact = false;
      while (left > 0) {
        let max2 = 0;
        for (let i = 0; i < count; i++) {
          const u = p.vx[i] - b.v[0], v = p.vy[i] - b.v[1], w = p.vz[i] - b.v[2];
          max2 = Math.max(max2, u*u + v*v + w*w);
        }
        const speed = Math.sqrt(max2) + radius*Math.hypot(...b.w);
        const limit = method === 'sph' ? 0.25 / (sound + speed) : 0.35 / (1 + speed);
        // Bound wall travel near the ground and resolve sustained pressure.
        const supportLimit = floor && b.p[1] < radius + 0.02
          ? 0.25 * spacing / (1.5 + Math.max(0, -b.v[1])) : Infinity;
        const dt = Math.min(left, Math.min(spacing*limit, supportLimit) / refinement);
        if (!(dt > 0) || left - dt === left) throw new RangeError('Unresolvable step');
        kick(p, dt);
        const n = drift(b, p, dt, gravity, project, out, reverse, contacts);
        reverse = !reverse;
        left -= dt;
        if (floor) {
          sinceFloor += dt;
          const height = floorHeight(b.R);
          if (b.p[1] <= height) {
            firstImpact ??= { time: (frame+1)/60 - left, orientation: [...b.q],
              velocity: [...b.v], omega: [...b.w] };
            const lift = height - b.p[1];
            b.p[1] = height;
            for (let i = 0; i < count; i++) p.y[i] += lift;
            solveFloor(height, sinceFloor > 0.01 ? restitution : 0);
            // Pass the ground reaction back to the active water contacts.
            if (n) {
              for (let k = n - 4; k >= 0; k -= 4) {
                const i = contacts[k];
                wall(b, p, i, p.x[i]-b.p[0], p.y[i]-height, p.z[i]-b.p[2],
                  contacts[k+1], contacts[k+2], contacts[k+3]);
              }
              solveFloor(height, 0);
            }
            contact = true;
            sinceFloor = 0;
          }
        }
      }
      frame++;
    }
  }

  function snapshot() {
    return bottleSnapshot(b, p, frame, spacing, gravity, contact, firstImpact);
  }
  return { step, snapshot };
}
