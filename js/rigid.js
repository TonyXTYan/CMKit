// State [wx, wy, wz, qw, qx, qy, qz]. Body angular velocity and a scalar-first
// Hamilton quaternion rotating body vectors into the inertial frame. See docs/rigid.md.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function vector(x, n = 3) {
  if (!(Array.isArray(x) || x instanceof Float64Array) || x.length !== n) {
    throw new RangeError(`Expected ${n} components`);
  }
  return Array.from(x, finite);
}

const cross = ([a, b, c], [x, y, z]) => [b*z-c*y, c*x-a*z, a*y-b*x];
const dot = (a, b) => a.reduce((sum, x, i) => sum + x*b[i], 0);
const add = (a, h, b) => a.map((x, i) => finite(x + h*b[i]));

function checked(state, inertia) {
  const s = vector(state, 7), I = vector(inertia);
  if (I.some(x => x <= 0)) throw new RangeError('Expected positive principal moments');
  const norm = finite(Math.hypot(...s.slice(3)));
  if (!norm) throw new RangeError('Expected a nonzero quaternion');
  return { s, I, norm };
}

function normalise({ s, norm }) {
  return s.map((x, i) => i < 3 ? x : x / norm);
}

function derivative(s, I, torque) {
  const w = s.slice(0, 3), a = s[3], u = s.slice(4);
  const gyro = cross(w, I.map((m, i) => m*w[i]));
  const spin = cross(u, w);
  return [
    ...torque.map((t, i) => (t - gyro[i])/I[i]),
    -dot(u, w)/2, ...w.map((x, i) => (a*x + spin[i])/2),
  ].map(finite);
}

/** Euler equations and quaternion kinematics. Torque is in body axes. */
export function rigidDerivative(state, inertia, torque = [0, 0, 0]) {
  const { s, I } = checked(state, inertia);
  return derivative(s, I, vector(torque));
}

/** One RK4 step with constant body torque. Normalise at the endpoints only. */
export function rigidStep(state, dt, inertia, torque = [0, 0, 0]) {
  const initial = checked(state, inertia);
  const s = normalise(initial), t = vector(torque);
  if (finite(dt) === 0) return s;
  const f = z => derivative(z, initial.I, t);
  const k1 = f(s), k2 = f(add(s, dt/2, k1)), k3 = f(add(s, dt/2, k2)), k4 = f(add(s, dt, k3));
  const rate = k1.map((a, i) => a/6 + k2[i]/3 + k3[i]/3 + k4[i]/6);
  return normalise(checked(add(s, dt, rate), inertia));
}

/** Rotational kinetic energy and inertial angular momentum about the centre of mass. */
export function rigidInvariants(state, inertia) {
  const input = checked(state, inertia);
  const s = normalise(input), u = s.slice(4);
  const L = input.I.map((m, i) => finite(m*s[i]));
  const energy = finite(dot(s.slice(0, 3), L)/2);
  const angularMomentum = add(L, 2, cross(u, add(cross(u, L), s[3], L)));
  return { energy, angularMomentum };
}

/** Time-centred nonrelativistic Boris step with uniform electric and magnetic fields. */
export function borisStep(x, v, dt, chargeToMass, electric, magnetic) {
  x = vector(x);
  v = vector(v);
  const a = finite(finite(dt)/2 * finite(chargeToMass));
  const e = vector(electric), t = vector(magnetic).map(b => finite(a*b));
  const s = t.map(b => b * (2 / finite(1 + dot(t, t))));
  const minus = add(v, a, e);
  const prime = add(minus, 1, cross(minus, t));
  const next = add(add(minus, 1, cross(prime, s)), a, e);
  return { x: add(add(x, dt/2, v), dt/2, next), v: next };
}
