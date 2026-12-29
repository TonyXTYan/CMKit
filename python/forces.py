"""Pair force on i for dr = q[j] - q[i], and external forces. See docs/forces.md."""
from math import exp, hypot, isfinite
from typing import NamedTuple


class Interaction(NamedTuple):
    force: list[float]
    energy: float


def _finite(x):
    if type(x) not in (float, int) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _positive(x):
    if _finite(x) <= 0:
        raise ValueError("Expected a positive number")
    return float(x)


def _nonnegative(x):
    if _finite(x) < 0:
        raise ValueError("Expected a non-negative number")
    return float(x)


def _vector(x):
    if not isinstance(x, (list, tuple)) or not x:
        raise ValueError("Expected a non-empty vector")
    return list(map(_finite, x))


def _radial(x, r, slope, energy):
    _finite(r)
    _finite(slope)
    if r == 0 and slope != 0:
        raise ValueError("Undefined force direction at coincidence")
    force = [_finite((u/r)*slope) if r else 0.0 for u in x]
    return Interaction(force, _finite(energy))


def gravity(dr, G, mi, mj, eps=0):
    """Newtonian attraction, optionally with Plummer softening length eps."""
    x = _vector(dr)
    r = _positive(hypot(*x, _nonnegative(eps)))
    energy = -(_positive(G)/r) * _positive(mi) * _positive(mj)
    return _radial(x, r, -energy/r, energy)


def coulomb(dr, k, qi, qj):
    x = _vector(dr)
    r = _positive(hypot(*x))
    energy = _positive(k)*_finite(qi)*_finite(qj)/r
    return _radial(x, r, -energy/r, energy)


def spring(dr, k, rest=0, cubic=0):
    """Linear and cubic tension at extension r - rest."""
    x = _vector(dr)
    r = hypot(*x)
    d = r - _nonnegative(rest)
    extra = _nonnegative(cubic)*d*d
    return _radial(x, r, (_positive(k)+extra)*d, (k/2+extra/4)*d*d)


def lennard_jones(dr, epsilon, sigma):
    x = _vector(dr)
    r = _positive(hypot(*x))
    z = (_positive(sigma)/r)**6
    c = 4*_positive(epsilon)*z
    return _radial(x, r, 6*c*(1-2*z)/r, c*(z-1))


def morse(dr, depth, width, rest):
    """Morse potential with zero at infinite separation."""
    x = _vector(dr)
    r = _positive(hypot(*x))
    z = exp(-_positive(width)*(r-_positive(rest)))
    c = _positive(depth)*z
    return _radial(x, r, 2*width*c*(1-z), c*(z-2))


def uniform_force(mass, acceleration):
    m = _positive(mass)
    return [_finite(m*a) for a in _vector(acceleration)]


def drag(v, linear, quadratic=0):
    """v is the velocity relative to the medium."""
    x = _vector(v)
    c = -_nonnegative(linear) - _nonnegative(quadratic)*hypot(*x)
    return [_finite(c*u) for u in x]


def lorentz(v, charge, electric, magnetic):
    a, b, c = _vector(v)
    x, y, z = _vector(electric)
    u, w, s = _vector(magnetic)
    q = _finite(charge)
    return [_finite(q*f) for f in (x+b*s-c*w, y+c*u-a*s, z+a*w-b*u)]
