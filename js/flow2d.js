import { finite, positive, nonnegative, integer } from './fluid-values.js';
import { grid2D, field2D, projection2D } from './fluid-grid.js';

function pair(v) {
  if (!v || v.length !== 2 || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) {
    throw new RangeError('Expected two finite components');
  }
  return v;
}

// Both momentum equations use the same stencil, with the two axes
// interchanged. Normal fluxes advect the component by itself. Transverse
// fluxes interpolate the other component to the edge of the control volume.
function momentum(grid, p, axis, walls, nu, upwind, acceleration) {
  const { nx, ny, dx, dy } = grid;
  const horizontal = axis === 0;
  const open = horizontal ? p.openU : p.openV;
  const face = k => horizontal ? p.face[k] : k;
  const normal = horizontal ? 1 : nx;
  const wrap = horizontal ? nx : ny*nx;
  const lateral = horizontal ? nx : 1;
  const before = horizontal ? p.west : p.south;
  const below = horizontal ? p.south : p.west;
  const above = horizontal ? p.north : p.east;
  const a = 1 / (horizontal ? dx : dy), b = 1 / (horizontal ? dy : dx);
  const data = [];
  for (const k of p.cells) {
    const f = face(k);
    if (!open[f]) continue;
    const i = k % nx, j = (k-i) / nx;
    const s = horizontal ? i : j, t = horizontal ? j : i;
    const left = s === 0 ? f + wrap - normal : f - normal;
    const lower = below[k] !== k && open[face(below[k])] ? face(below[k]) : -1;
    const upper = above[k] !== k && open[face(above[k])] ? face(above[k]) : -1;
    const q0 = horizontal ? before[k] : p.face[before[k]];
    const q1 = horizontal ? k : p.face[k];
    const lowWall = t === 0 ? (horizontal ? walls.bottom : walls.left) : 0;
    const highWall = t === (horizontal ? ny : nx) - 1 ? (horizontal ? walls.top : walls.right) : 0;
    data.push({ f, left, lower, upper, q0, q1, lowWall, highWall,
      x: (i + 0.5*axis)*dx, y: (j + 0.5*(1-axis))*dy });
  }

  // Centred momentum flux or a first-order donor-cell flux.
  const flux = (l, r, speed) => speed * (upwind ? (speed > 0 ? l : r) : (l+r)/2);
  return function advance(out, start, u, v, time, dt, weight) {
    for (let m = 0; m < data.length; m++) {
      const { f, left, lower, upper, q0, q1, lowWall, highWall, x, y } = data[m];
      const c = u[f], l = u[left], r = u[f+normal];
      // Reflected ghost velocities put the tangential wall speed halfway
      // between the face centre and the ghost. No advection through solids.
      const d = lower < 0 ? 2*lowWall - c : u[lower];
      const t = upper < 0 ? 2*highWall - c : u[upper];
      const bottom = lower < 0 ? 0 : (v[q0] + v[q1]) / 2;
      const top = upper < 0 ? 0 : (v[q0+lateral] + v[q1+lateral]) / 2;
      const advection = a * (flux(c, r, (c+r)/2) - flux(l, c, (l+c)/2)) +
                        b * (flux(c, t, top) - flux(d, c, bottom));
      const diffusion = nu * (a*a * (l - 2*c + r) + b*b * (d - 2*c + t));
      const force = typeof acceleration === 'function' ? pair(acceleration(x, y, time))[axis] : acceleration[axis];
      out[f] = (1-weight)*start[f] + weight * (c + dt * (force + diffusion - advection));
    }
  };
}

function tracer(grid, p, diffusivity) {
  const { n, nx, dx, dy } = grid;
  const { cells, west, east, south, north, face } = p;
  const sx = new Float64Array(n), sy = new Float64Array(n);
  const slope = (l, r) => l*r <= 0 ? 0 : Math.abs(l) < Math.abs(r) ? l/2 : r/2;
  const flux = (speed, l, r, sl, sr) => speed * (speed > 0 ? l + sl : r - sr);
  return function advance(out, start, { dye: c, u, v }, dt, weight) {
    for (let m = 0; m < cells.length; m++) {
      const k = cells[m];
      sx[k] = slope(c[k] - c[west[k]], c[east[k]] - c[k]);
      sy[k] = slope(c[k] - c[south[k]], c[north[k]] - c[k]);
    }
    for (let m = 0; m < cells.length; m++) {
      const k = cells[m], l = west[k], r = east[k], b = south[k], t = north[k];
      const x = flux(u[face[k]+1], c[k], c[r], sx[k], sx[r]) -
                flux(u[face[k]], c[l], c[k], sx[l], sx[k]);
      const y = flux(v[k+nx], c[k], c[t], sy[k], sy[t]) -
                flux(v[k], c[b], c[k], sy[b], sy[k]);
      const diff = (c[l] - 2*c[k] + c[r]) / (dx*dx) + (c[b] - 2*c[k] + c[t]) / (dy*dy);
      out[k] = finite((1-weight)*start[k] + weight * (c[k] + dt * (diffusivity*diff - x/dx - y/dy)));
    }
  };
}

/** Constant-density incompressible 2D Navier–Stokes and a passive tracer.
 * See docs/flow2d.md for layout, callbacks and boundary conditions. */
export function createFlow2D(options) {
  const grid = grid2D(options);
  const { nx, ny, n, dx, dy, px, py } = grid;
  const { velocity = () => [0, 0], dye = () => 0, solid = () => false, density = 1,
    kinematicViscosity: nu = 0, diffusivity = 0, acceleration = [0, 0],
    advection = 'centred', tolerance = 1e-8, maxIterations = 4*(nx+ny) } = options;
  const walls = { bottom: 0, top: 0, left: 0, right: 0, ...options.walls };
  if (typeof velocity !== 'function' || typeof dye !== 'function' || typeof solid !== 'function' ||
      (advection !== 'centred' && advection !== 'upwind') ||
      (px && (walls.left || walls.right)) || (py && (walls.top || walls.bottom))) {
    throw new RangeError('Invalid initial fields, advection or walls');
  }
  const force = typeof acceleration === 'function' ? acceleration : Array.from(pair(acceleration));
  positive(density);
  const viscous = 4 * Math.max(nonnegative(nu), nonnegative(diffusivity)) * (1/(dx*dx) + 1/(dy*dy));
  const wallU = Math.max(Math.abs(finite(walls.bottom)), Math.abs(finite(walls.top)));
  const wallV = Math.max(Math.abs(finite(walls.left)), Math.abs(finite(walls.right)));
  const fluid = new Uint8Array(n);
  let state = field2D(grid), base = field2D(grid);
  const a = field2D(grid), b = field2D(grid);
  const pressure = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const i = k % nx, j = (k-i) / nx;
    const x = (i+0.5)*dx, y = (j+0.5)*dy;
    const obstacle = solid(x, y);
    if (typeof obstacle !== 'boolean') throw new RangeError('Expected a Boolean obstacle mask');
    if (!obstacle) {
      fluid[k] = 1;
      state.dye[k] = finite(dye(x, y));
    }
  }
  const p = projection2D(grid, fluid, positive(tolerance), integer(maxIterations));
  for (const k of p.cells) {
    const i = k % nx, j = (k-i) / nx;
    if (p.openU[p.face[k]]) state.u[p.face[k]] = pair(velocity(i*dx, (j+0.5)*dy))[0];
    if (p.openV[k]) state.v[k] = pair(velocity((i+0.5)*dx, j*dy))[1];
  }
  let iterations = p.project(state), time = 0, substeps = 0;
  const horizontal = momentum(grid, p, 0, walls, nu, advection === 'upwind', force);
  const vertical = momentum(grid, p, 1, walls, nu, advection === 'upwind', force);
  const transport = tracer(grid, p, diffusivity);

  function stage(out, src, t, dt, weight) {
    horizontal(out.u, base.u, src.u, src.v, t, dt, weight);
    vertical(out.v, base.v, src.v, src.u, t, dt, weight);
    transport(out.dye, base.dye, src, dt, weight);
    return p.project(out);
  }

  function rate({ u, v }) {
    let speedX = wallU, speedY = wallV;
    for (let i = 0; i < u.length; i++) speedX = Math.max(speedX, Math.abs(u[i]));
    for (let i = 0; i < v.length; i++) speedY = Math.max(speedY, Math.abs(v[i]));
    return finite(speedX / dx + speedY / dy + viscous);
  }

  function step(seconds) {
    const end = finite(time + positive(seconds));
    if (end === time) throw new RangeError('Unresolvable time increment');
    // Commit only when every Runge–Kutta stage and projection succeeds.
    base.u.set(state.u);
    base.v.set(state.v);
    base.dye.set(state.dye);
    let t = time, count = 0, attempts = 0, solves = 0, scale;
    while (t < end) {
      let dt = 0.4 / rate(base);
      // Avoid a tiny residual step which would amplify pressure round-off.
      if (end - t <= 1.01 * dt) dt = end - t;
      // Check stage speeds too, since external forces can accelerate a
      // motionless fluid. A retry is safe for deterministic callbacks.
      for (;;) {
        if (t+dt === t || ++attempts > 100000) throw new RangeError('Unresolvable flow step');
        solves += stage(a, base, t, dt, 1);
        if (dt * rate(a) > 0.5) { dt /= 2; continue; }
        solves += stage(b, a, t+dt, dt, 1/4);
        if (dt * rate(b) > 0.5) { dt /= 2; continue; }
        solves += stage(a, b, t+dt/2, dt, 2/3);
        if (dt * rate(a) > 0.5) { dt /= 2; continue; }
        scale = positive(1.5 * density / dt);
        break;
      }
      base.u.set(a.u);
      base.v.set(a.v);
      base.dye.set(a.dye);
      t += dt;
      count++;
    }
    for (let k = 0; k < n; k++) finite(p.phi[k] * scale);
    for (let k = 0; k < n; k++) pressure[k] = p.phi[k] * scale;
    [base, state] = [state, base];
    time = end;
    substeps = count;
    iterations = solves;
  }

  function snapshot() {
    const { u, v, dye } = state;
    let mass = 0, sum = 0;
    for (const k of p.cells) {
      mass += dye[k];
      sum += u[p.face[k]] ** 2 + v[k] ** 2;
    }
    return { time, nx, ny, dx, dy, u: u.slice(), v: v.slice(), dye: dye.slice(),
      pressure: pressure.slice(), fluid: fluid.slice(), substeps, iterations,
      maxDivergence: p.maxDivergence(state), dyeMass: finite(mass*dx*dy),
      kineticEnergy: finite(0.5 * density * sum * dx*dy) };
  }
  return { step, snapshot };
}
