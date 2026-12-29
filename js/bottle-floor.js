// Internal drift-end solve. The stepper supplies validated SI data and a
// uniform rectangular shell centred at (x, y). Positive angles are anticlockwise.
const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x));

// Newton restitution with coupled sliding and rotation can add energy in
// oblique impacts. In that case repeat the solve with a plastic normal law.
function apply(body, vx, vy, omega, e) {
  if (e > 0) {
    const before = body.mass * (body.vx ** 2 + body.vy ** 2) + body.inertia * body.omega ** 2;
    const after = body.mass * (vx ** 2 + vy ** 2) + body.inertia * omega ** 2;
    if (after > before * (1 + 64 * Number.EPSILON)) return false;
  }
  body.vx = vx;
  body.vy = vy;
  body.omega = omega;
  return true;
}

/** Lift any penetration and resolve a single corner or a nearly flat face at y = 0. */
export function solveFloor(body, width, height, restitution, friction) {
  const s = Math.sin(body.angle), c = Math.cos(body.angle);
  const halfSpan = (width * Math.abs(s) + height * Math.abs(c)) / 2;
  if (body.y > halfSpan) return false;
  const penetration = halfSpan - body.y;
  body.y = halfSpan;

  // Horizontal offsets of the lowest vertex and possibly its neighbour.
  // Count both when both crossed during the drift, with a small tolerance
  // for a settling face. Cap the patch for a deeply embedded initial state.
  const gap = Math.min(Math.max(penetration, 5e-5), 0.05 * Math.min(width, height));
  const u = (s < 0 ? 0.5 : -0.5) * width * c;
  const v = (c < 0 ? 0.5 : -0.5) * height * s;
  const r = u - v;
  const other = width * Math.abs(s) <= gap ? -u - v : height * Math.abs(c) <= gap ? u + v : r;
  const left = Math.min(r, other), right = Math.max(r, other);
  const { vx, vy, omega, mass, inertia } = body;
  const vl = vy + omega * left, vr = vy + omega * right;
  const closing = -Math.min(vl, vr);
  if (closing <= 0) return true;

  // Suppress low-speed rebounds when the shell is settling.
  let e = closing < 0.025 ? 0 : restitution;
  const h = halfSpan;
  const slip = vx + omega * h;
  for (;;) {
    let arm = r;
    if (left !== right) {
      // Prescribe both outgoing normal velocities. The resulting normal
      // impulse must act within the face, otherwise only one corner can carry it.
      const bl = -e * Math.min(0, vl), br = -e * Math.min(0, vr);
      const spin = (br - bl) / (right - left);
      const rise = bl - spin * left;
      const normal = mass * (rise - vy);
      if (normal > 0) {
        const tangent = clamp(-mass * (vx + h * spin), friction * normal);
        const moment = inertia * (spin - omega) - h * tangent;
        if (moment >= left * normal && moment <= right * normal) {
          if (apply(body, vx + tangent / mass, rise, spin, e)) return true;
          e = 0;
          continue;
        }
        arm = moment < left * normal ? left : right;
      }
      if (normal <= 0 || vy + omega * arm >= 0) arm = vl < vr ? left : right;
    }

    // At (arm, -h) the effective inverse mass in (normal, tangent)
    // coordinates is [[a,b],[b,d]]. Try sticking, then sliding on |T| = μN.
    const a = 1 / mass + arm * arm / inertia;
    const b = arm * h / inertia;
    const d = 1 / mass + h * h / inertia;
    const det = (a + h * h / inertia) / mass;
    const change = -(1 + e) * (vy + omega * arm);
    let normal = (d * change + b * slip) / det;
    let tangent = -(a * slip + b * change) / det;
    if (Math.abs(tangent) > friction * normal || normal <= 0) {
      const ratio = Math.sign(tangent) * friction;
      normal = change / (a + ratio * b);
      tangent = ratio * normal;
    }
    const spin = omega + (arm * normal + h * tangent) / inertia;
    if (apply(body, vx + tangent / mass, vy + normal / mass, spin, e)) return true;
    e = 0;
  }
}
