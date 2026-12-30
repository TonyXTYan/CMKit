// A sealed rectangular shell and a free surface in the vertical plane.
// World coordinates in SI units, y up, positive rotation anticlockwise.
import { createFluid, sound } from './particle-kernel.js';
import { solveFloor } from './bottle-floor.js';

function checkRange(x, lo, hi, name) {
  if (!Number.isFinite(x) || x < lo || x > hi) throw new RangeError(`Invalid ${name}`);
}

function pair(v, name) {
  if (!Array.isArray(v) || v.length !== 2 || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) {
    throw new RangeError(`Expected two finite components for ${name}`);
  }
  return v;
}

// The water initially shares the shell's rigid motion. Centre a partial row
// across the bottle to avoid giving an upright launch an artificial lean.
function water(b, count, columns, spacing, height, mass) {
  const x = new Float64Array(count), y = new Float64Array(count);
  const vx = new Float64Array(count), vy = new Float64Array(count);
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / columns);
    const n = Math.min(columns, count - row * columns);
    const u = (i % columns + 0.5 - n / 2) * spacing;
    const v = (row + 0.5) * spacing - height / 2;
    const rx = c * u - s * v, ry = s * u + c * v;
    x[i] = b.x + rx;
    y[i] = b.y + ry;
    vx[i] = b.vx - b.omega * ry;
    vy[i] = b.vy + b.omega * rx;
  }
  // Specify the launch velocity at the combined centre of mass. Remove the
  // net momentum of the initial rotation about the shell centre.
  let ux = 0, uy = 0;
  for (let i = 0; i < count; i++) {
    ux += vx[i] - b.vx;
    uy += vy[i] - b.vy;
  }
  ux *= mass / (b.mass + count * mass);
  uy *= mass / (b.mass + count * mass);
  b.vx -= ux;
  b.vy -= uy;
  for (let i = 0; i < count; i++) {
    vx[i] -= ux;
    vy[i] -= uy;
  }
  return { x, y, vx, vy, mass };
}

// Free-slip wall. Cancel the closing speed at the particle, including the
// shell's rotation. Apply equal and opposite impulses at the same world point.
function wall(b, p, i, rx, ry, nx, ny) {
  const arm = rx * ny - ry * nx;
  const speed = (p.vx[i] - b.vx) * nx + (p.vy[i] - b.vy) * ny - b.omega * arm;
  if (speed >= 0) return;
  const j = -speed / (1 / p.mass + 1 / b.mass + arm * arm / b.inertia);
  p.vx[i] += nx * j / p.mass;
  p.vy[i] += ny * j / p.mass;
  b.vx -= nx * j / b.mass;
  b.vy -= ny * j / b.mass;
  b.omega -= arm * j / b.inertia;
}

// Remove the small changes in centre of mass and angular momentum introduced
// by projecting penetrations. A common translation and a rigid velocity field
// preserve the relative normal speeds at the walls.
function correctProjection(b, p, dx, dy, dl) {
  const { x, y, vx, vy, mass: m } = p;
  const total = b.mass + m * x.length;
  let sx = 0, sy = 0, px = 0, py = 0, moment = 0;
  for (let i = 0; i < x.length; i++) {
    const rx = x[i] - b.x, ry = y[i] - b.y;
    sx += rx;
    sy += ry;
    px += vx[i];
    py += vy[i];
    moment += rx * rx + ry * ry;
  }
  const cx = m * sx / total, cy = m * sy / total;
  const ux = (m * px + b.mass * b.vx) / total, uy = (m * py + b.mass * b.vy) / total;
  const inertia = b.inertia + m * moment - total * (cx * cx + cy * cy);
  const dw = -m * (dl - dx * uy + dy * ux) / inertia;
  const tx = -m * dx / total, ty = -m * dy / total;
  for (let i = 0; i < x.length; i++) {
    vx[i] -= dw * (y[i] - b.y - cy);
    vy[i] += dw * (x[i] - b.x - cx);
    x[i] += tx;
    y[i] += ty;
  }
  b.x += tx;
  b.y += ty;
  b.vx += dw * cy;
  b.vy -= dw * cx;
  b.omega += dw;
}

function drift(b, p, dt, g, halfWidth, halfHeight, reverse) {
  const { x, y, vx, vy } = p;
  const dv = g * dt;
  b.x += dt * b.vx;
  b.y += dt * (b.vy - dv / 2);
  b.vy -= dv;
  b.angle += b.omega * dt;
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  let dx = 0, dy = 0, dl = 0;
  for (let k = 0; k < x.length; k++) {
    const i = reverse ? x.length - 1 - k : k;
    x[i] += dt * vx[i];
    y[i] += dt * (vy[i] - dv / 2);
    vy[i] -= dv;
    const rx = x[i] - b.x, ry = y[i] - b.y;
    const u = c * rx + s * ry, v = -s * rx + c * ry;
    const du = Math.max(-halfWidth, Math.min(halfWidth, u)) - u;
    const dvLocal = Math.max(-halfHeight, Math.min(halfHeight, v)) - v;
    if (du === 0 && dvLocal === 0) continue;
    if (du) wall(b, p, i, rx, ry, Math.sign(du) * c, Math.sign(du) * s);
    if (dvLocal) wall(b, p, i, rx, ry, -Math.sign(dvLocal) * s, Math.sign(dvLocal) * c);
    const ex = c * du - s * dvLocal, ey = s * du + c * dvLocal;
    x[i] += ex;
    y[i] += ey;
    dx += ex;
    dy += ey;
    dl += ex * vy[i] - ey * vx[i];
  }
  if (dx || dy || dl) correctProjection(b, p, dx, dy, dl);
}

// Iterate the two interacting contact constraints while the shell is
// supported, so the floor reaction reaches particles resting on the base.
function support(b, p, width, height, halfWidth, halfHeight, friction) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 0; k < p.x.length; k++) {
      const i = pass % 2 ? k : p.x.length - 1 - k;
      const rx = p.x[i] - b.x, ry = p.y[i] - b.y;
      const u = c * rx + s * ry, v = -s * rx + c * ry;
      if (Math.abs(u) >= halfWidth - 1e-12) wall(b, p, i, rx, ry, -Math.sign(u) * c, -Math.sign(u) * s);
      if (Math.abs(v) >= halfHeight - 1e-12) wall(b, p, i, rx, ry, Math.sign(v) * s, -Math.sign(v) * c);
    }
    solveFloor(b, width, height, 0, friction);
  }
}

function totals(b, p, gravity) {
  const { x, y, vx, vy, mass: m } = p;
  const mass = b.mass + x.length * m;
  let cx = b.mass * b.x, cy = b.mass * b.y;
  let px = b.mass * b.vx, py = b.mass * b.vy;
  let twiceK = b.inertia * b.omega ** 2 + b.mass * (b.vx ** 2 + b.vy ** 2);
  for (let i = 0; i < x.length; i++) {
    cx += m * x[i];
    cy += m * y[i];
    px += m * vx[i];
    py += m * vy[i];
    twiceK += m * (vx[i] ** 2 + vy[i] ** 2);
  }
  cx /= mass;
  cy /= mass;
  let inertia = b.inertia + b.mass * ((b.x - cx) ** 2 + (b.y - cy) ** 2);
  let angularMomentum = b.inertia * b.omega + b.mass * ((b.x - cx) * b.vy - (b.y - cy) * b.vx);
  for (let i = 0; i < x.length; i++) {
    inertia += m * ((x[i] - cx) ** 2 + (y[i] - cy) ** 2);
    angularMomentum += m * ((x[i] - cx) * vy[i] - (y[i] - cy) * vx[i]);
  }
  return { mass, centre: [cx, cy], momentum: [px, py], inertia, angularMomentum,
    kinetic: twiceK / 2, potential: mass * gravity * cy };
}

/** Create a deterministic, headless 2D bottle flip. See docs/bottle.md for resolution and limits. */
export function createBottleFlip(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('Expected options');
  const { width = 0.066, height = 0.21, capacity = 0.0005, emptyMass = 0.025,
    fill = 0.35, columns = 9, gravity = 9.81, floor = true, restitution = 0.15, friction = 0.5,
    position = [0, 0.6], velocity = [0, 2.5], angle = 0, omega = 25.5, refinement = 1 } = options;
  checkRange(width, 0.04, 0.12, 'width');
  checkRange(height, width, 6 * width, 'height');
  checkRange(capacity, 0.0001, 0.003, 'capacity');
  checkRange(emptyMass, 0.01, 0.5, 'emptyMass');
  checkRange(fill, 0, 1, 'fill');
  checkRange(columns, 4, 24, 'columns');
  checkRange(refinement, 1, 4, 'refinement');
  if (!Number.isInteger(columns) || !Number.isInteger(refinement)) throw new RangeError('Expected integer resolution');
  checkRange(gravity, 0, 25, 'gravity');
  if (typeof floor !== 'boolean') throw new RangeError('Expected a boolean floor flag');
  checkRange(restitution, 0, 1, 'restitution');
  checkRange(friction, 0, 2, 'friction');
  const [x, y] = pair(position, 'position');
  const [vx, vy] = pair(velocity, 'velocity');
  checkRange(Math.hypot(x, y), 0, 100, 'position');
  checkRange(Math.hypot(vx, vy), 0, 15, 'velocity');
  checkRange(angle, -100, 100, 'angle');
  checkRange(omega, -50, 50, 'omega');
  const bottom = (height * Math.abs(Math.cos(angle)) + width * Math.abs(Math.sin(angle))) / 2;
  if (floor && y < bottom - 1e-14) throw new RangeError('Bottle starts below the floor');

  // Uniform mass per length round the rectangular perimeter.
  const b = { x, y, vx, vy, angle, omega, mass: emptyMass, inertia: emptyMass * (width + height) ** 2 / 12 };
  const spacing = width / columns;
  const count = Math.max(fill > 0 ? 1 : 0, Math.round(fill * columns * Math.floor(height / spacing + 1e-12)));
  const p = water(b, count, columns, spacing, height, count ? 1000 * capacity * fill / count : 0);
  if (count && !Number.isFinite(1 / p.mass)) throw new RangeError('Water mass too small to resolve');
  const radius = Math.hypot(width, height) / 2;
  const kick = createFluid(count, spacing, width, height);
  const halfWidth = (width - spacing) / 2, halfHeight = (height - spacing) / 2;
  let sinceFloor = Infinity;
  let frame = 0, reverse = false, contact = false, firstImpact = null;

  function step(frames = 1) {
    if (!Number.isSafeInteger(frames) || frames < 0) throw new RangeError('Expected a non-negative frame count');
    for (let f = 0; f < frames; f++) {
      let left = 1 / 60;
      contact = false;
      while (left > 0) {
        let max2 = 0;
        for (let i = 0; i < count; i++) {
          const u = p.vx[i] - b.vx, v = p.vy[i] - b.vy;
          max2 = Math.max(max2, u * u + v * v);
        }
        const speed = Math.sqrt(max2) + Math.abs(b.omega) * radius;
        const dt = Math.min(left, 0.25 * spacing / (refinement * (sound + speed)));
        if (!(dt > 0) || left - dt === left) throw new RangeError('Unresolvable bottle step');
        kick(p, dt);
        drift(b, p, dt, gravity, halfWidth, halfHeight, reverse);
        reverse = !reverse;
        left -= dt;
        if (floor) {
          const oldY = b.y, oldVy = b.vy, oldOmega = b.omega;
          // Treat contacts within 10 ms as one sustained impact. Reapplying
          // restitution to every water impulse makes a supported shell chatter.
          sinceFloor += dt;
          if (solveFloor(b, width, height, sinceFloor > 0.01 ? restitution : 0, friction)) {
            sinceFloor = 0;
            const lift = b.y - oldY;
            if (lift) for (let i = 0; i < count; i++) p.y[i] += lift;
            if (count) support(b, p, width, height, halfWidth, halfHeight, friction);
            contact = true;
            firstImpact ??= { time: (frame + 1) / 60 - left, angle: b.angle, vy: oldVy, omega: oldOmega };
          }
        }
      }
      frame++;
    }
  }

  function snapshot() {
    return { time: frame / 60, width, height, spacing, body: { ...b },
      particles: { mass: p.mass, x: p.x.slice(), y: p.y.slice(), vx: p.vx.slice(), vy: p.vy.slice() },
      totals: totals(b, p, gravity), contact, firstImpact: firstImpact && { ...firstImpact } };
  }

  return { step, snapshot };
}
