"""Symbolic fixed-end Hooke chain. Use positive masses and stiffnesses, real states and times."""
from typing import NamedTuple

from sympy import Expr, cos, diff, pi, simplify, sin, sqrt, symbols, sympify


class Mode(NamedTuple):
    omega: Expr
    shape: list[Expr]


class Projection(NamedTuple):
    omega: Expr
    q: Expr
    u: Expr
    energy: Expr


class Motion(NamedTuple):
    x: list[Expr]
    v: list[Expr]


def _real(x):
    value = sympify(x, strict=True)
    if not isinstance(value, Expr) or value.is_real is False or value.is_finite is False:
        raise ValueError("Expected a finite real expression")
    return value


def _shape(n, j):
    scale = sqrt(sympify(2)/(n+1))
    return [scale*sin(pi*i*j/(n+1)) for i in range(1, n+1)]


def chain_mode(n, j, mass, spring):
    """Angular frequency (rad/s) and unit Euclidean mode shape, numbered j = 1 to n."""
    if type(n) is not int or type(j) is not int or not 1 <= j <= n <= 10000:
        raise ValueError("Expected integer mode and mass counts with 1 <= j <= n <= 10000")
    m, k = _real(mass), _real(spring)
    if m.is_positive is False or k.is_positive is False:
        raise ValueError("Expected positive mass and stiffness")
    return Mode(2*sqrt(k/m)*sin(pi*j/(2*(n+1))), _shape(n, j))


def chain_projection(x, v, mass, spring):
    """Project onto all modes in increasing frequency order, with energies in joules."""
    if len(x) != len(v) or not 1 <= len(x) <= 10000:
        raise ValueError("Expected equal length vectors of 1 to 10000 components")
    x, v = list(map(_real, x)), list(map(_real, v))
    rows = []
    for j in range(1, len(x)+1):
        omega, shape = chain_mode(len(x), j, mass, spring)
        q = sum(a*b for a, b in zip(shape, x))
        u = sum(a*b for a, b in zip(shape, v))
        rows.append(Projection(omega, q, u, mass*(u**2 + omega**2*q**2)/2))
    return rows


def chain_motion(x, v, t, mass, spring):
    """Propagate the initial displacements and velocities for t seconds by superposition."""
    t = _real(t)
    rows = chain_projection(x, v, mass, spring)
    positions, speeds = [0]*len(x), [0]*len(x)
    for j, (omega, q, u, _) in enumerate(rows, 1):
        c, s = cos(omega*t), sin(omega*t)
        for i, a in enumerate(_shape(len(x), j)):
            positions[i] += a*(q*c + u*s/omega)
            speeds[i] += a*(u*c - q*omega*s)
    return Motion(positions, speeds)


if __name__ == "__main__":
    m, k = symbols("m k", positive=True)
    t = symbols("t", real=True)
    x, v = symbols("x1:4", real=True), symbols("v1:4", real=True)
    motion = chain_motion(x, v, t, m, k)
    ends = [0, *motion.x, 0]
    for i, (position, speed) in enumerate(zip(*motion)):
        assert simplify(position.subs(t, 0) - x[i]) == 0
        assert simplify(speed.subs(t, 0) - v[i]) == 0
        assert (diff(position, t) - speed).expand() == 0
        force = k*(ends[i] - 2*position + ends[i+2])
        assert (m*diff(speed, t) - force).as_numer_denom()[0].expand() == 0

    ends = [0, *x, 0]
    kinetic = m*sum(u**2 for u in v)/2
    potential = k*sum((a-b)**2 for a, b in zip(ends, ends[1:]))/2
    total = sum(row.energy for row in chain_projection(x, v, m, k))
    assert (total - kinetic - potential).expand() == 0
    assert chain_motion([1,0,-1], [0,0,0], pi/2, 2, 1).v == [-1,0,1]
    print("Three-mass initial data, Hooke equations and energy decomposition checked")
