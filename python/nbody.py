"""Point masses in any Euclidean dimension. See docs/nbody.md for contracts and units."""
from itertools import combinations
from math import fsum, isfinite
from typing import NamedTuple


def _finite(x):
    if type(x) not in (int, float) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _vector(row, d):
    if not isinstance(row, (tuple, list)) or not d or len(row) != d:
        raise ValueError("Expected a vector of the specified dimension")
    return [_finite(x) for x in row]


def _matrix(rows, n=None, d=None):
    if not isinstance(rows, (tuple, list)) or not rows or (n is not None and len(rows) != n):
        raise ValueError("Expected one row per body")
    if d is None:
        d = len(rows[0]) if isinstance(rows[0], (tuple, list)) else 0
    return [_vector(row, d) for row in rows]


def _system(m, q, v):
    x = _matrix(q)
    masses = _vector(m, len(x))
    if any(mass <= 0 for mass in masses):
        raise ValueError("Masses must be positive")
    return masses, x, _matrix(v, len(x), len(x[0]))


def _pairs(n, edges):
    if edges is None:
        yield from combinations(range(n), 2)
        return
    seen = set()
    for i, j in edges:
        if i == j or not all(type(x) is int and 0 <= x < n for x in (i, j)):
            raise ValueError("Expected two distinct body indices")
        key = min(i, j), max(i, j)
        if key in seen:
            raise ValueError("Repeated undirected edge")
        seen.add(key)
        yield i, j


def pair_forces(q, v, pair, edges=None):
    """Sum equal and opposite forces. pair(i, j, dr, dv) returns the force on i,
    with dr = q[j] − q[i] and dv = v[j] − v[i] (None when v is None).
    """
    if not callable(pair):
        raise TypeError("Expected a pair force function")
    x = _matrix(q)
    n, d = len(x), len(x[0])
    u = None if v is None else _matrix(v, n, d)
    total = [[0.0] * d for _ in range(n)]
    for i, j in _pairs(n, edges):
        dr = [_finite(a - b) for a, b in zip(x[j], x[i])]
        dv = None if u is None else [_finite(a - b) for a, b in zip(u[j], u[i])]
        f = _vector(pair(i, j, dr, dv), d)
        for k, value in enumerate(f):
            total[i][k] = _finite(total[i][k] + value)
            total[j][k] = _finite(total[j][k] - value)
    return total


def _combine(a, h, b):
    return [[_finite(x + h*y) for x, y in zip(u, v)] for u, v in zip(a, b)]


def _acceleration(m, forces, d):
    f = _matrix(forces, len(m), d)
    return [[_finite(x / mass) for x in row] for mass, row in zip(m, f)]


def _derivative(m, q, v, t, force):
    f = force(t, [row[:] for row in q], [row[:] for row in v])
    return v, _acceleration(m, f, len(q[0]))


def nbody_derivative(m, q, v, t, force):
    """Return (dq/dt, dv/dt) for a general force(t, q, v)."""
    if not callable(force):
        raise TypeError("Expected a force function")
    m, q, v = _system(m, q, v)
    return _derivative(m, q, v, _finite(t), force)


def nbody_rk4(m, q, v, t, dt, force):
    """Classical fourth-order Runge–Kutta for a general force(t, q, v)."""
    if not callable(force):
        raise TypeError("Expected a force function")
    m, q, v = _system(m, q, v)
    t, h = _finite(t), _finite(dt)
    if h == 0:
        return q, v
    mid, end = t + h/2, _finite(t + h)
    if mid == t or mid == end:
        raise ValueError("Time step is too small to resolve its midpoint")

    def stage(k, s):
        return _derivative(m, _combine(q, s, k[0]), _combine(v, s, k[1]), t+s, force)

    a = _derivative(m, q, v, t, force)
    b = stage(a, h/2)
    c = stage(b, h/2)
    d = stage(c, h)

    def advance(rows, index):
        mean = [[w/6 + x/3 + y/3 + z/6 for w, x, y, z in zip(*stage_rows)]
                for stage_rows in zip(a[index], b[index], c[index], d[index])]
        return _combine(rows, h, mean)

    return advance(q, 0), advance(v, 1)


def nbody_verlet(m, q, v, dt, force):
    """Velocity Verlet for position-only force(q), before and after the drift."""
    if not callable(force):
        raise TypeError("Expected a force function")
    m, q, v = _system(m, q, v)
    h = _finite(dt)
    if h == 0:
        return q, v

    def accel(x):
        return _acceleration(m, force([row[:] for row in x]), len(q[0]))

    mid = _combine(v, h/2, accel(q))
    after = _combine(q, h, mid)
    return after, _combine(mid, h/2, accel(after))


class Totals(NamedTuple):
    kinetic: float
    centre: list[float]
    momentum: list[float]
    angular: list[list[float]]


def nbody_totals(m, q, v):
    """Kinetic energy, centre of mass, momentum and angular momentum about the origin."""
    m, q, v = _system(m, q, v)
    scale = max(m)
    weight = fsum(x / scale for x in m)
    p = [[_finite(mass*x) for x in row] for mass, row in zip(m, v)]
    kinetic = _finite(fsum(x*(u/2) for row, vel in zip(p, v) for x, u in zip(row, vel)))
    centre = [_finite(fsum((mass/scale)/weight * x for mass, x in zip(m, col))) for col in zip(*q)]
    momentum = [_finite(fsum(col)) for col in zip(*p)]
    d = len(q[0])
    angular = [[0.0] * d for _ in range(d)]
    for a in range(d):
        for b in range(a+1, d):
            angular[a][b] = _finite(fsum(x[a]*y[b] - x[b]*y[a] for x, y in zip(q, p)))
            angular[b][a] = -angular[a][b]
    return Totals(kinetic, centre, momentum, angular)
