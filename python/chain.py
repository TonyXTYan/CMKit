"""Equal masses with equal springs between fixed walls, in SI units. See docs/chain.md."""

from math import cos, fsum, isfinite, pi, sin, sqrt
from typing import NamedTuple


class Mode(NamedTuple):
    omega: float
    shape: list[float]


class Projection(NamedTuple):
    omega: float
    q: float
    u: float
    energy: float


class Motion(NamedTuple):
    x: list[float]
    v: list[float]


def _finite(x):
    if type(x) not in (float, int) or not isfinite(x):
        raise ValueError("Expected a finite real number")
    return float(x)


def _positive(x):
    if _finite(x) <= 0:
        raise ValueError("Expected a positive number")
    return float(x)


def _shape(n, j):
    span, scale = n+1, sqrt(2/(n+1))
    for i in range(1, n+1):
        # Reduce in integer half-turns to keep nodes exact and mirror pairs symmetric.
        half_turns, r = divmod(i*j, span)
        value = scale * sin(pi*min(r, span-r)/span)
        yield -value if half_turns % 2 else value


def chain_mode(n, j, mass, spring):
    """Angular frequency (rad/s) and unit Euclidean mode shape, numbered j = 1 to n."""
    if type(n) is not int or type(j) is not int or not 1 <= j <= n <= 10000:
        raise ValueError("Expected integer mode and mass counts with 1 <= j <= n <= 10000")
    factor = 2*sin(pi*j/(2*(n+1)))
    omega = _positive(factor * sqrt(_positive(spring)) / sqrt(_positive(mass)))
    return Mode(omega, list(_shape(n, j)))


def chain_projection(x, v, mass, spring):
    """Project onto all modes in increasing frequency order, with energies in joules."""
    if len(x) != len(v) or not 1 <= len(x) <= 10000:
        raise ValueError("Expected equal length vectors of 1 to 10000 components")
    x, v = list(map(_finite, x)), list(map(_finite, v))
    root = sqrt(_positive(mass))
    modes = []
    for j in range(1, len(x)+1):
        omega, shape = chain_mode(len(x), j, mass, spring)
        q = _finite(fsum(a*b for a, b in zip(shape, x)))
        u = _finite(fsum(a*b for a, b in zip(shape, v)))
        p, r = root*u, root*omega*q
        modes.append(Projection(omega, q, u, _finite(p/2*p + r/2*r)))
    return modes


def chain_motion(x, v, t, mass, spring):
    """Propagate the initial displacements and velocities for t seconds by superposition."""
    t = _finite(t)
    modes = chain_projection(x, v, mass, spring)
    if t == 0:
        return Motion(list(map(float, x)), list(map(float, v)))
    positions, speeds = [0.0]*len(x), [0.0]*len(x)
    for j, (omega, q, u, _) in enumerate(modes, 1):
        phase = _finite(omega*t)
        c, s = cos(phase), sin(phase)
        position, speed = q*c + u*(s/omega), u*c - q*(omega*s)
        for i, a in enumerate(_shape(len(x), j)):
            positions[i] += a*position
            speeds[i] += a*speed
    return Motion(list(map(_finite, positions)), list(map(_finite, speeds)))
