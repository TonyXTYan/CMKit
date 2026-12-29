"""Frictionless beads at rest at (0, 0). Metres right and down, seconds, m/s²."""
from math import hypot, isfinite, pi, sin, sqrt, tau
from typing import NamedTuple


class Race(NamedTuple):
    cycloid_time: float
    straight_time: float
    cycloid: tuple[float, float]
    straight: tuple[float, float]


def _horizontal(a):
    # (a − sin a)/a³ retains small displacements via a series at the cusp.
    z = a*a
    if a >= 0.25:
        return (a - sin(a)) / (a*z)
    return 1/6 - z*(1/120 - z*(1/5040 - z*(1/362880 - z*(1/39916800 - z/6227020800))))


def _sinc(x):
    return 1.0 if x == 0 else sin(x)/x


def _endpoint(x, y):
    # Bisect the end angle or its distance from 2π, whichever is smaller.
    steep = x/y <= pi/2
    ratio = x/y if steep else sqrt(y)/sqrt(x)
    lo, hi = 0.0, min(pi, (3 if steep else 6)*ratio)
    for _ in range(56):
        a = (lo + hi)/2
        value = (2*a*_horizontal(a)/_sinc(a/2)**2 if steep else
                 sin(a/2)/sqrt(pi - (a - sin(a))/2))
        if value < ratio:
            lo = a
        else:
            hi = a
    angle = hi if steep else tau - hi
    # R angle² = scale / norm avoids forming a large radius.
    norm = _sinc(angle/2)**2 / 2 if steep else angle*_horizontal(angle)
    return angle, hi, y if steep else x, norm


def brachistochrone_race(run, drop, gravity, elapsed):
    """Arrival times and positions on a cycloid and its chord, held at arrival."""
    values = (run, drop, gravity, elapsed)
    if not all(type(x) in (int, float) and isfinite(x) for x in values):
        raise ValueError("Expected finite real inputs")
    x, y, g, t = map(float, values)
    if x < 0 or y <= 0 or g <= 0 or t < 0:
        raise ValueError("Expected non-negative run and time, positive drop and gravity")
    m = max(x, y)
    ts = sqrt(m)/sqrt(g) * (sqrt(m)/sqrt(y)) * (sqrt(2)*hypot(x/m, y/m))
    if not isfinite(ts):
        raise ValueError("Arrival time exceeds the numerical range")
    v = 1.0 if t >= ts else t/ts
    straight = (x*v*v, y*v*v)
    if x == 0:
        return Race(ts, ts, straight, straight)

    angle, tail, scale, norm = _endpoint(x, y)
    tc = sqrt(scale)/sqrt(norm)/sqrt(g)
    if t >= tc:
        return Race(tc, ts, (x, y), straight)
    u = t/tc
    a = u*angle
    px = x*u*u*u * (_horizontal(a)/_horizontal(angle))
    s = u*_sinc(a/2) if a <= pi else 2*sin((tail + angle*((tc-t)/tc))/2)/angle
    return Race(tc, ts, (min(x, px), scale*s*s/(2*norm)), straight)
