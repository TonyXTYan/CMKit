"""Body angular velocity, scalar-first body-to-world quaternion, and Boris steps."""
from math import hypot, isfinite
from typing import NamedTuple


class Invariants(NamedTuple):
    energy: float
    angular_momentum: list[float]


class Particle(NamedTuple):
    x: list[float]
    v: list[float]


def _finite(x):
    if type(x) not in (int, float) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _vector(x, n=3):
    if not isinstance(x, (tuple, list)) or len(x) != n:
        raise ValueError(f"Expected {n} components")
    return list(map(_finite, x))


def _cross(a, b):
    x, y, z = a
    u, v, w = b
    return [y*w-z*v, z*u-x*w, x*v-y*u]


def _dot(a, b):
    return sum(x*y for x, y in zip(a, b))


def _add(a, h, b):
    return [_finite(x+h*y) for x, y in zip(a, b)]


def _checked(state, inertia, normalise):
    s, moments = _vector(state, 7), _vector(inertia)
    if min(moments) <= 0:
        raise ValueError("Expected positive principal moments")
    norm = _finite(hypot(*s[3:]))
    if not norm:
        raise ValueError("Expected a nonzero quaternion")
    if normalise:
        s[3:] = [x/norm for x in s[3:]]
    return s, moments


def _derivative(s, moments, torque):
    w, a, u = s[:3], s[3], s[4:]
    gyro = _cross(w, [m*x for m, x in zip(moments, w)])
    spin = _cross(u, w)
    dw = [(t-y)/m for t, y, m in zip(torque, gyro, moments)]
    return _vector([*dw, -_dot(u, w)/2, *((a*x+y)/2 for x, y in zip(w, spin))], 7)


def rigid_derivative(state, inertia, torque=(0, 0, 0)):
    """Euler equations and quaternion kinematics. Torque is in body axes."""
    s, moments = _checked(state, inertia, False)
    return _derivative(s, moments, _vector(torque))


def rigid_step(state, dt, inertia, torque=(0, 0, 0)):
    """One RK4 step with constant body torque and endpoint normalisation."""
    s, moments = _checked(state, inertia, True)
    dt, torque = _finite(dt), _vector(torque)
    if dt == 0:
        return s

    def f(z):
        return _derivative(z, moments, torque)

    a = f(s)
    b = f(_add(s, dt/2, a))
    c = f(_add(s, dt/2, b))
    d = f(_add(s, dt, c))
    rate = [i/6+j/3+k/3+l/6 for i, j, k, l in zip(a, b, c, d)]
    return _checked(_add(s, dt, rate), moments, True)[0]


def rigid_invariants(state, inertia):
    """Rotational kinetic energy and inertial angular momentum about the centre of mass."""
    s, moments = _checked(state, inertia, True)
    w, a, u = s[:3], s[3], s[4:]
    body = [_finite(m*x) for m, x in zip(moments, w)]
    world = _add(body, 2, _cross(u, _add(_cross(u, body), a, body)))
    return Invariants(_finite(_dot(w, body)/2), world)


def boris_step(x, v, dt, charge_to_mass, electric, magnetic):
    """Time-centred nonrelativistic Boris step with uniform fields."""
    x, v, e, b = map(_vector, (x, v, electric, magnetic))
    a = _finite(_finite(dt)/2 * _finite(charge_to_mass))
    t = [_finite(a*y) for y in b]
    factor = 2/_finite(1+_dot(t, t))
    minus = _add(v, a, e)
    prime = _add(minus, 1, _cross(minus, t))
    after = _add(_add(minus, 1, _cross(prime, [factor*y for y in t])), a, e)
    return Particle(_add(_add(x, dt/2, v), dt/2, after), after)
