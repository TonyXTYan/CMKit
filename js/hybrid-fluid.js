// Marker-and-cell incompressible liquid with PIC, FLIP and APIC transfers.
import { grid2D, projection2D } from './fluid-grid.js';
import { finite, positive, nonnegative, integer } from './fluid-values.js';

function vector(v, n) {
  if (!v || v.length !== n) throw new RangeError('Invalid marker vector');
  return Array.from(v, finite);
}

const index = (i, n, periodic) => periodic ? (i+n) % n : Math.max(0, Math.min(n-1, i));

// One quadratic B-spline stencil per velocity component. Its zeroth,
// first and second moments in cell units are 1, 0 and 1/4 respectively.
function transfer(grid, count, horizontal, apic) {
  const { nx, ny, dx, dy, px, py } = grid;
  const stride = horizontal ? nx+1 : nx;
  const size = horizontal ? grid.nu : grid.nv;
  const sx = horizontal ? 0 : 0.5, sy = 0.5-sx;
  const cols = nx + (horizontal && !px ? 1 : 0);
  const rows = ny + (!horizontal && !py ? 1 : 0);
  const indices = new Int32Array(9*count);
  const weights = new Float64Array(9*count);
  const rx = new Float64Array(9*count), ry = new Float64Array(9*count);
  const mass = new Float64Array(size);
  const old = new Float64Array(size), current = new Float64Array(size);
  const weight = r => Math.abs(r) < 0.5 ? 0.75-r*r : 0.5*(1.5-Math.abs(r)) ** 2;
  const offset = horizontal ? 0 : 2;

  function scatter({ positions, velocities, affine }) {
    mass.fill(0);
    old.fill(0);
    let s = 0;
    for (let k = 0; k < count; k++) {
      const x = positions[k][0]/dx - sx, y = positions[k][1]/dy - sy;
      const l = Math.floor(x-0.5), b = Math.floor(y-0.5);
      const speed = velocities[k][horizontal ? 0 : 1];
      for (let j = b; j < b+3; j++) {
        const row = stride * index(j, rows, py);
        for (let i = l; i < l+3; i++,s++) {
          const f = indices[s] = row + index(i, cols, px);
          const w = weights[s] = weight(i-x)*weight(j-y);
          rx[s] = (i-x)*dx;
          ry[s] = (j-y)*dy;
          const correction = apic ? affine[k][offset]*rx[s] + affine[k][offset+1]*ry[s] : 0;
          mass[f] += w;
          old[f] += w * (speed + correction);
        }
      }
    }
    for (let i = 0; i < size; i++) if (mass[i] > 0) old[i] /= mass[i];
  }

  function force(change) {
    for (let k = 0; k < size; k++) current[k] = old[k] + change;
    if (horizontal && !px) {
      for (let j = 0; j < ny; j++) current[stride*j] = current[stride*j+nx] = 0;
    } else if (!horizontal && !py) {
      current.fill(0, 0, nx);
      current.fill(0, nx*ny);
    }
  }

  // Complete the velocity increment in the two layers of air that can
  // overlap a particle stencil. This prevents spurious gravity at rest.
  const valid = new Uint8Array(size), next = new Uint8Array(size);
  function extend(open) {
    valid.set(open);
    for (let pass = 0; pass < 2; pass++) {
      next.set(valid);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const f = i+j*stride;
        if (valid[f] || !mass[f]) continue;
        if (horizontal ? (!px && (i === 0 || i === nx)) : (!py && (j === 0 || j === ny))) continue;
        const a = index(i-1,cols,px) + j*stride, b = index(i+1,cols,px) + j*stride;
        const c = i + stride*index(j-1,rows,py), d = i + stride*index(j+1,rows,py);
        const total = valid[a]+valid[b]+valid[c]+valid[d];
        if (!total) continue;
        current[f] = old[f] + (valid[a]*(current[a]-old[a]) + valid[b]*(current[b]-old[b]) +
          valid[c]*(current[c]-old[c]) + valid[d]*(current[d]-old[d])) / total;
        next[f] = 1;
      }
      valid.set(next);
    }
  }

  function gather(p, k, blend) {
    let pic = 0, delta = 0, cx = 0, cy = 0;
    for (let s = 9*k; s < 9*k+9; s++) {
      const f = indices[s], value = current[f]*weights[s];
      pic += value;
      delta += (current[f]-old[f]) * weights[s];
      cx += rx[s]*value;
      cy += ry[s]*value;
    }
    const axis = horizontal ? 0 : 1;
    p.velocities[k][axis] = finite((1-blend)*pic + blend*(p.velocities[k][axis]+delta));
    if (apic) {
      p.affine[k][offset] = finite(4*cx/(dx*dx));
      p.affine[k][offset+1] = finite(4*cy/(dy*dy));
    }
    return pic;
  }
  return { scatter, force, extend, gather, current };
}

/** Incompressible marker fluid in a rectangular box. See docs/hybrid-fluid.md. */
export function createHybridFluid2D(options) {
  const grid = grid2D(options);
  const { nx, ny, dx, dy, px, py, n } = grid;
  const { positions, velocities, affine, method = 'apic', spacing = Math.min(dx,dy)/2,
    density = 1000, acceleration = [0,-9.81], tolerance = 1e-8, maxIterations = 4*(nx+ny),
    flipRatio = 1, maxStep } = options;
  const count = positions?.length;
  const apic = method === 'apic';
  if (!Array.isArray(positions) || !count || count > 65535 || !['pic','flip','apic'].includes(method) ||
      (velocities !== undefined && velocities?.length !== count) ||
      (affine !== undefined && (!apic || affine?.length !== count)) ||
      positive(spacing) > Math.min(dx,dy) || nonnegative(flipRatio) > 1 ||
      (method !== 'flip' && options.flipRatio !== undefined)) {
    throw new RangeError('Invalid marker fluid options');
  }
  const mass = positive(positive(density)*spacing*spacing);
  const limit = maxStep === undefined ? Infinity : positive(maxStep);
  const [ax,ay] = vector(acceleration, 2);
  const blend = method === 'flip' ? flipRatio : 0;
  const width = nx*dx, height = ny*dy, r = spacing/2;
  let state = {
    positions: Array.from(positions, p => vector(p, 2)),
    velocities: Array.from(positions, (_,i) => velocities ? vector(velocities[i],2) : [0,0]),
    affine: apic ? Array.from(positions, (_,i) => affine ? vector(affine[i],4) : [0,0,0,0]) : null,
  };
  for (const [x,y] of state.positions) {
    if ((px ? x < 0 || x >= width : x < r || x > width-r) ||
        (py ? y < 0 || y >= height : y < r || y > height-r)) throw new RangeError('Marker outside domain');
  }
  positive(tolerance);
  integer(maxIterations);
  const u = transfer(grid, count, true, apic), v = transfer(grid, count, false, apic);
  const field = { u: u.current, v: v.current };
  const mask = new Uint8Array(n);
  let time = 0, last = null;

  function move(p, k, axis, displacement, length, periodic) {
    const q = finite(p.positions[k][axis] + displacement);
    if (periodic) {
      p.positions[k][axis] = q >= length ? q-length : q < 0 ? q+length : q;
    } else {
      p.positions[k][axis] = Math.min(length-r, Math.max(r, q));
      const speed = p.velocities[k][axis];
      if ((q <= r && speed < 0) || (q >= length-r && speed > 0)) {
        p.velocities[k][axis] = 0;
        if (apic) p.affine[k][axis*2] = p.affine[k][axis*2+1] = 0;
      }
    }
  }

  function step(seconds) {
    const end = finite(time + positive(seconds));
    if (end === time) throw new RangeError('Unresolvable marker time');
    const p = structuredClone(state);
    let t = time, steps = 0, iterations = 0, projection, dt, previous;
    while (t < end) {
      mask.fill(0);
      for (const [x,y] of p.positions) {
        mask[Math.min(nx-1, Math.floor(x/dx)) + nx*Math.min(ny-1, Math.floor(y/dy))] = 1;
      }
      if (!previous || mask.some((v,i) => v !== previous[i])) {
        previous = mask.slice();
        projection = projection2D(grid, previous, tolerance, maxIterations, { freeSurface: true });
      }
      u.scatter(p);
      v.scatter(p);
      dt = Math.min(end-t, limit);
      for (;;) {
        if (!(t+dt > t) || ++steps > 100000) throw new RangeError('Unresolvable marker step');
        u.force(dt*ax);
        v.force(dt*ay);
        iterations += projection.project(field);
        u.extend(projection.openU);
        v.extend(projection.openV);
        projection.seams(field);
        let rate = 0;
        for (const speed of field.u) rate = Math.max(rate, Math.abs(speed)/dx);
        for (const speed of field.v) rate = Math.max(rate, Math.abs(speed)/dy);
        if (dt * finite(rate) <= 0.4) break;
        dt = Math.min(dt/2, 0.4/rate);
      }
      for (let k = 0; k < count; k++) {
        // Advect with the interpolated grid velocity even for FLIP. The
        // residual unresolved particle velocity is carried into the next step.
        const x = u.gather(p, k, blend), y = v.gather(p, k, blend);
        move(p, k, 0, dt*x, width, px);
        move(p, k, 1, dt*y, height, py);
      }
      t += dt;
    }
    last = { u: field.u.slice(), v: field.v.slice(), fluid: mask.slice(), iterations,
      pressure: Float64Array.from(projection.phi, phi => finite(density*phi/dt)),
      maxDivergence: projection.maxDivergence(field), time: end-dt, dt };
    state = p;
    time = end;
  }

  function snapshot() {
    let x = 0, y = 0, angular = 0, kinetic = 0;
    for (let k = 0; k < count; k++) {
      const [a,b] = state.positions[k], [u,v] = state.velocities[k];
      x += u;
      y += v;
      angular += a*v-b*u;
      kinetic += u*u+v*v;
      if (apic) {
        const [xx,xy,yx,yy] = state.affine[k];
        angular += (yx*dx*dx - xy*dy*dy)/4;
        kinetic += ((xx*xx+yx*yx)*dx*dx + (xy*xy+yy*yy)*dy*dy)/4;
      }
    }
    return { ...structuredClone(state), time, nx, ny, dx, dy, mass: mass*count,
      momentum: [finite(x*mass),finite(y*mass)], angularMomentum: finite(mass*angular),
      kineticEnergy: finite(mass*kinetic/2), grid: structuredClone(last) };
  }
  return { step, snapshot };
}
