"""Barnes–Hut, cutoff neighbour pairs and a direct Hermite step. See docs/spatial.md."""
from itertools import combinations, product
from math import floor, fsum, hypot
from typing import NamedTuple

from .forces import gravity
from .nbody import _finite, _matrix, _vector, pair_forces


class Motion(NamedTuple):
    q: list[list[float]]
    v: list[list[float]]


def _positions(q):
    q = _matrix(q)
    if len(q[0]) > 3:
        raise ValueError("Expected one to three coordinates per body")
    return q


def _system(m, q, G, eps):
    q = _positions(q)
    m = _vector(m, len(q))
    if min(m) <= 0 or _finite(G) <= 0 or _finite(eps) < 0:
        raise ValueError("Expected positive masses and G and non-negative softening")
    return m, q


def _sub(x, y):
    return [_finite(a-b) for a, b in zip(x, y)]


def _tree(m, q, ids, depth=0):
    axes = list(zip(*(q[i] for i in ids)))
    lo, hi = list(map(min, axes)), list(map(max, axes))
    width = max(_sub(hi, lo))
    if width == 0 or depth == 64:
        return ids
    mid = [a+(b-a)/2 for a, b in zip(lo, hi)]
    bins = {}
    for i in ids:
        code = tuple(x >= y for x, y in zip(q[i], mid))
        bins.setdefault(code, []).append(i)
    if len(bins) == 1:
        return ids
    mass = _finite(fsum(m[i] for i in ids))
    centre = [_finite(fsum(m[i]/mass*x for i, x in zip(ids, axis))) for axis in axes]
    children = [_tree(m, q, group, depth+1) for group in bins.values()]
    return lo, hi, width, mass, centre, children


def barnes_hut_forces(m, q, G, softening=0, theta=0.5):
    """Return monopole forces. Never accept a containing node."""
    m, q = _system(m, q, G, softening)
    if _finite(theta) < 0:
        raise ValueError("Expected non-negative opening angle")
    if theta == 0:
        return pair_forces(q, None, lambda i, j, dr, dv: gravity(dr, G, m[i], m[j], softening).force)
    root = _tree(m, q, list(range(len(q))))

    def contributions(node, i):
        if isinstance(node, list):
            for j in node:
                if j != i:
                    yield gravity(_sub(q[j], q[i]), G, m[i], m[j], softening).force
            return
        lo, hi, width, mass, centre, children = node
        inside = all(a <= x <= b for a, x, b in zip(lo, q[i], hi))
        dr = _sub(centre, q[i])
        if not inside and width < theta*hypot(*dr):
            yield gravity(dr, G, m[i], mass, softening).force
        else:
            for child in children:
                yield from contributions(child, i)

    result = []
    for i, x in enumerate(q):
        total = [0.0]*len(x)
        for f in contributions(root, i):
            total = [_finite(a+b) for a, b in zip(total, f)]
        result.append(total)
    return result


def cutoff_pairs(q, cutoff):
    """Unique i < j edges inside or on the cutoff sphere, for pair_forces."""
    q = _positions(q)
    if _finite(cutoff) <= 0:
        raise ValueError("Expected a positive cutoff")
    grid, pairs = {}, []
    offsets = list(product((-1, 0, 1), repeat=len(q[0])))
    for j, x in enumerate(q):
        cell = tuple(floor(_finite(a/cutoff)/2) for a in x)
        if max(map(abs, cell)) >= 2**51:
            raise ValueError("Re-centre coordinates before binning")
        for delta in offsets:
            key = tuple(a+b for a, b in zip(cell, delta))
            for i in grid.get(key, ()):
                if hypot(*_sub(x, q[i])) <= cutoff:
                    pairs.append((i, j))
        grid.setdefault(cell, []).append(j)
    return sorted(pairs)


def _rates(m, q, v, G, eps):
    a = [[0.0]*len(x) for x in q]
    jerk = [row.copy() for row in a]
    for i, j in combinations(range(len(q)), 2):
        dr, dv = _sub(q[j], q[i]), _sub(v[j], v[i])
        r = _finite(hypot(*dr, eps))
        if not r:
            raise ValueError("Unsoftened coincidence")
        u = [x/r for x in dr]
        slope = 3*fsum(x*y for x, y in zip(u, dv))
        for body, scale in ((i, m[j]), (j, -m[i])):
            g = G/r*scale/r
            for k, x in enumerate(u):
                a[body][k] = _finite(a[body][k] + g*x)
                jerk[body][k] = _finite(jerk[body][k] + g*((dv[k]-x*slope)/r))
    return a, jerk


def gravity_hermite_step(m, q, v, dt, G, softening=0):
    """Direct fourth-order gravitational step with one prediction and one correction."""
    m, q = _system(m, q, G, softening)
    v = _matrix(v, len(q), len(q[0]))
    h = _finite(dt)
    if h == 0:
        return Motion(q, v)

    def rows(f):
        return [[_finite(f(i,k)) for k in range(len(q[0]))] for i in range(len(q))]

    a, j = _rates(m, q, v, G, softening)
    qp = rows(lambda i,k: q[i][k] + h*(v[i][k]+h*(a[i][k]/2+h*j[i][k]/6)))
    vp = rows(lambda i,k: v[i][k] + h*(a[i][k]+h*j[i][k]/2))
    b, l = _rates(m, qp, vp, G, softening)
    after = rows(lambda i,k: v[i][k] + h*((a[i][k]+b[i][k])/2+h*(j[i][k]-l[i][k])/12))
    position = rows(lambda i,k: q[i][k] + h*((v[i][k]+after[i][k])/2+h*(a[i][k]-b[i][k])/12))
    return Motion(position, after)
