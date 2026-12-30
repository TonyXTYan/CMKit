// Sealed 3D bottle flip. SI units, world y upwards, active scalar-first
// quaternions. The shell origin is its own centre of mass.
import { shape, createCavity } from './bottle3d-shape.js';
import { createFluid3D, sound } from './particle-kernel.js';
import { createWasmFluid3D } from './bottle3d-wasm.js';
import { shell, rotate, inverseMass, impulse, updateSpin, floorHeight, createFloor } from './bottle3d-body.js';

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

/** Headless 3D flip. See docs/bottle3d.md for the model, controls and benchmark. */
export function createBottleFlip3D(options = {}) {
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
      (method !== 'sph' && method !== 'pbf')) {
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
  const kick = wasm === undefined ? createFluid3D(count, spacing, method) : createWasmFluid3D(wasm)(count, spacing, method);
  const out = new Float64Array(6), contacts = new Float64Array(4 * count);
  const solveFloor = createFloor(b, friction);
  const radius = Math.max(...shape.profile.map(([h, r]) => Math.hypot(h, r)));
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
    return { time: frame/60, spacing, profile: shape.profile.map(ring => [...ring]), volume: shape.volume,
      body: { position: [...b.p], velocity: [...b.v], orientation: [...b.q], omega: [...b.w],
        mass: b.mass, inertia: [b.T, b.A, b.T] },
      particles: { mass: p.mass, x: p.x.slice(), y: p.y.slice(), z: p.z.slice(),
        vx: p.vx.slice(), vy: p.vy.slice(), vz: p.vz.slice() },
      totals: totals(b, p, gravity), contact, firstImpact: firstImpact && structuredClone(firstImpact) };
  }
  return { step, snapshot };
}
