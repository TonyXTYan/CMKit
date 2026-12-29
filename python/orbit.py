"""Planar Newtonian relative motion. State [x, y, vx, vy] in m and m/s,
mu = G(m1 + m2) in m³/s². See docs/orbit.md.
"""

from math import hypot, isfinite, sqrt
from sys import float_info
from typing import NamedTuple


class Invariants(NamedTuple):
    energy: float
    angular_momentum: float
    eccentricity: float
    kind: str


def _finite(value):
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not isfinite(value):
        raise ValueError("Expected a finite real number")
    return float(value)


def _positive(value):
    if _finite(value) <= 0:
        raise ValueError("Expected a positive number")
    return value


def _check(state, mu):
    _positive(mu)
    x, y, vx, vy = map(_finite, state)
    return x, y, vx, vy, _positive(hypot(x, y))


def circular_speed(radius, mu):
    return _positive(sqrt(_positive(mu)) / sqrt(_positive(radius)))


def escape_speed(radius, mu):
    return _finite(sqrt(2) * circular_speed(radius, mu))


def orbit_invariants(state, mu):
    """Return specific energy, signed specific angular momentum, eccentricity and orbit type."""
    x, y, vx, vy, r = _check(state, mu)
    binding = _positive(mu / r)
    energy = _finite(vx / 2 * vx + vy / 2 * vy - binding)
    h = _finite(x * vy - y * vx)
    # The eccentricity vector avoids loss of precision near a circle.
    e = _finite(hypot(vy * (h / mu) - x / r, -vx * (h / mu) - y / r))
    tol = 64 * float_info.epsilon
    if h == 0:
        kind = "radial"
    elif e <= tol:
        kind = "circular"
    elif abs(energy) <= tol * binding:
        kind = "parabolic"
    else:
        kind = "elliptic" if energy < 0 else "hyperbolic"
    return Invariants(energy, h, e, kind)


def orbit_step(state, dt, mu):
    """Take one velocity Verlet step of dt seconds and return a new state."""
    x, y, vx, vy, r = _check(state, mu)
    if _finite(dt) == 0:
        return [x, y, vx, vy]
    kick = dt / 2 * _positive(mu / r / r)
    u, v = vx - kick * (x / r), vy - kick * (y / r)
    X, Y = x + dt * u, y + dt * v
    R = _positive(hypot(X, Y))
    if x * vy == y * vx and (x / r) * X + (y / r) * Y <= 0:
        raise ValueError("A radial step crosses the origin")
    final_kick = dt / 2 * _positive(mu / R / R)
    return [X, Y, _finite(u - final_kick * (X / R)), _finite(v - final_kick * (Y / R))]
