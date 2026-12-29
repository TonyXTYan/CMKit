"""Exact race parametrised by the cycloid radius and terminal angle, in SI units."""
from typing import NamedTuple

from sympy import Expr, Min, cos, diff, pi, simplify, sin, sqrt, symbols, sympify, trigsimp


class Race(NamedTuple):
    target: tuple
    cycloid_time: Expr
    straight_time: Expr
    cycloid: tuple
    straight: tuple


def _real(x):
    x = sympify(x, strict=True)
    if not isinstance(x, Expr) or x.is_real is False or x.is_finite is False or (x.is_number and not x.is_real):
        raise ValueError("Expected finite real inputs")
    return x


def _point(r, angle):
    return r*(angle - sin(angle)), r*(1 - cos(angle))


def parametric_race(radius, angle, gravity, elapsed):
    """Assume radius and gravity positive, 0 < angle < 2π, elapsed ≥ 0."""
    r, a, g, t = map(_real, (radius, angle, gravity, elapsed))
    if any(z.is_positive is False for z in (r, a, 2*pi-a, g)) or t.is_negative:
        raise ValueError("Invalid cycloid geometry, gravity or elapsed time")
    x, y = _point(r, a)
    tc = a*sqrt(r/g)
    ts = sqrt(2*(x*x + y*y)/(g*y))
    v = Min(t, ts)/ts
    return Race((x, y), tc, ts, _point(r, a*Min(t, tc)/tc), (x*v**2, y*v**2))


if __name__ == "__main__":
    r, g, a, t = symbols("R g a t", positive=True)
    x, y = _point(r, a)
    # Speed squared for da/dt = sqrt(g/R), and the Beltrami first integral.
    ds2 = diff(x, a)**2 + diff(y, a)**2
    assert trigsimp(ds2*g/r - 2*g*y) == 0
    assert trigsimp(2*r*diff(x, a)**2 - y*ds2) == 0
    # The endpoint ratio increases since h(0) = 0 and h′ > 0 for 0 < a < 2π.
    h = sin(a/2) - a*cos(a/2)/2
    assert simplify(diff(h, a) - a*sin(a/2)/4) == 0
    assert trigsimp(diff(x, a)*y - x*diff(y, a) - 4*r**2*sin(a/2)*h, method="fu") == 0
    # Constant acceleration on the chord gives the same speed at the same depth.
    tau2 = 2*(x*x + y*y)/(g*y)
    assert simplify(4*t**2*(x*x + y*y)/tau2**2 - 2*g*y*t**2/tau2) == 0
    race = parametric_race(1, pi, 1, pi/2)
    assert race.target == (pi, 2) and race.cycloid == (pi/2-1, 1)
    assert race.cycloid_time == pi and race.straight_time == sqrt(pi**2 + 4)
    assert parametric_race(1, 3*pi/2, 1, pi).cycloid == (pi, 2)
    print("Energy, Beltrami identity, endpoint monotonicity and exact race checked")
