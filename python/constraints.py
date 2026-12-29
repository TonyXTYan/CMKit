"""SHAKE and RATTLE for fixed distances in SI units. See docs/constraints.md."""
from math import isfinite
from typing import NamedTuple


class State(NamedTuple):
    q: list[list[float]]
    v: list[list[float]]


def _finite(x):
    if type(x) not in (float, int) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _rows(x, n, d):
    if not n or not d or len(x) != n or any(len(row) != d for row in x):
        raise ValueError("Expected a nonempty matrix of the specified shape")
    return [list(map(_finite, row)) for row in x]


def _dot(a, b):
    return _finite(sum(x*y for x, y in zip(a, b)))


def _direction(q, i, j, length):
    return [_finite((x-y)/length) for x, y in zip(q[i], q[j])]


def _prepare(m, q, bonds):
    if any(_finite(x) <= 0 for x in m):
        raise ValueError("Expected positive masses")
    seen, links = set(), []
    for i, j, length in bonds:
        if i == j or not all(type(x) is int and 0 <= x < len(m) for x in (i, j)):
            raise ValueError("Expected two distinct body indices")
        key = min(i, j), max(i, j)
        if key in seen or _finite(length) <= 0:
            raise ValueError("Duplicate bond or invalid length")
        seen.add(key)
        d = _direction(q, i, j, length)
        if abs(_dot(d, d) - 1) > 1e-10:
            raise ValueError("Initial bond length violated")
        scale = max(m[i], m[j])
        a, b = m[j]/scale, m[i]/scale
        links.append((i, j, length, d, a/(a+b), b/(a+b)))
    return links


def _project(x, links, velocity=False, check_only=False):
    # Sequential mass-weighted corrections until every bond passes in the same sweep.
    for _ in range(128):
        done = True
        for i, j, length, d, a, b in links:
            r = _direction(x, i, j, 1 if velocity else length)
            along = _dot(r, d)
            if not velocity and along <= 1e-12:
                raise ValueError("Bond rotated too far. Reduce the step")
            err = -along if velocity else 1 - _dot(r, r)
            scale = max(1, max(map(abs, r))) if velocity else 1
            if abs(err) <= (1e-10 if check_only else 1e-12)*scale:
                continue
            if check_only:
                raise ValueError("Initial velocities must be tangent to the bonds")
            done = False
            factor = err/_dot(d, d) if velocity else length*err/(2*along)
            for k, direction in enumerate(d):
                delta = factor*direction
                x[i][k] = _finite(x[i][k] + a*delta)
                x[j][k] = _finite(x[j][k] - b*delta)
        if done:
            return x
    raise ValueError("Constraint projection did not converge")


def shake(m, q, trial, bonds):
    """Project trial positions along the mass-weighted bond directions at q."""
    n, d = len(m), len(q[0]) if q else 0
    return _project(_rows(trial, n, d), _prepare(m, _rows(q, n, d), bonds))


def rattle(m, q, v, h, force, bonds):
    """Constrained Verlet step for position-only force(q), one body per row."""
    n, d = len(m), len(q[0]) if q else 0
    q, v = _rows(q, n, d), _rows(v, n, d)
    bonds = list(bonds)
    links = _prepare(m, q, bonds)
    _project(v, links, True, True)
    h = _finite(h)
    if h == 0:
        return State(q, v)

    def kick(x, u):
        f = _rows(force([row[:] for row in x]), n, d)
        return [[_finite(a + h/2*(b/mass)) for a, b in zip(row, load)]
                for row, load, mass in zip(u, f, m)]

    mid = kick(q, v)
    trial = [[_finite(x+h*y) for x, y in zip(pos, vel)] for pos, vel in zip(q, mid)]
    after = _project(_rows(trial, n, d), links)
    corrected = [[_finite(x+(y-z)/h) for x, y, z in zip(*rows)] for rows in zip(mid, after, trial)]
    return State(after, _project(kick(after, corrected), _prepare(m, after, bonds), True))
