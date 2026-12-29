"""Exact spatial sums for small systems with decidable order comparisons."""
from itertools import combinations, product

from sympy import Matrix, Rational, diff, floor, simplify, sqrt, symbols, zeros

if __name__ == "__main__":
    from forces import gravity
    from nbody import _matrix, _real, pair_forces
else:
    from .forces import gravity
    from .nbody import _matrix, _real, pair_forces


def _positions(q):
    x = _matrix(q)
    if x.cols > 3:
        raise ValueError("Expected one to three coordinates per body")
    return x


def _system(m, q, G, eps):
    q = _positions(q)
    m = _matrix(m, (q.rows, 1))
    G, eps = _real(G), _real(eps)
    if any(x.is_positive is False for x in [*m, G]) or eps.is_negative:
        raise ValueError("Expected positive masses and G and non-negative softening")
    return m, q, G, eps


def barnes_hut_forces(m, q, G, softening=0, theta=Rational(1, 2)):
    """A positive opening parameter requires comparable coordinates and centres."""
    m, q, G, eps = _system(m, q, G, softening)
    theta = _real(theta)
    if theta < 0:
        raise ValueError("Expected non-negative opening angle")
    if theta.is_zero:
        return pair_forces(q, None, lambda i, j, dr, dv: gravity(dr, G, m[i], m[j], eps).force)
    points = [q.row(i).T for i in range(q.rows)]

    def build(ids, depth=0):
        axes = list(zip(*(points[i] for i in ids)))
        lo, hi = list(map(min, axes)), list(map(max, axes))
        width = max(b-a for a, b in zip(lo, hi))
        if width.is_zero or depth == 64:
            return ids
        mid = [(a+b)/2 for a, b in zip(lo, hi)]
        bins = {}
        for i in ids:
            key = tuple(bool(x >= y) for x, y in zip(points[i], mid))
            bins.setdefault(key, []).append(i)
        if len(bins) == 1:
            return ids
        mass = sum(m[i] for i in ids)
        centre = sum((m[i]*points[i] for i in ids), zeros(q.cols, 1))/mass
        return lo, hi, width, mass, centre, [build(group, depth+1) for group in bins.values()]

    def visit(node, i):
        if isinstance(node, list):
            return sum((gravity(points[j]-points[i], G, m[i], m[j], eps).force
                        for j in node if i != j), zeros(q.cols, 1))
        lo, hi, width, mass, centre, children = node
        dr = centre-points[i]
        inside = all(a <= x <= b for a, x, b in zip(lo, points[i], hi))
        if not inside and width**2 < theta**2*dr.dot(dr):
            return gravity(dr, G, m[i], mass, eps).force
        return sum((visit(child, i) for child in children), zeros(q.cols, 1))

    root = build(list(range(q.rows)))
    return Matrix.vstack(*(visit(root, i).T for i in range(q.rows)))


def cutoff_pairs(q, cutoff):
    q, cutoff = _positions(q), _real(cutoff)
    if cutoff <= 0:
        raise ValueError("Expected positive cutoff")
    grid, pairs = {}, []
    offsets = list(product((-1, 0, 1), repeat=q.cols))
    for j in range(q.rows):
        cell = tuple(int(floor(a/(2*cutoff))) for a in q.row(j))
        for delta in offsets:
            key = tuple(a+b for a, b in zip(cell, delta))
            for i in grid.get(key, ()):
                dr = q.row(j)-q.row(i)
                if dr.dot(dr) <= cutoff**2:
                    pairs.append((i, j))
        grid.setdefault(cell, []).append(j)
    return sorted(pairs)


def _rates(m, q, v, G, eps):
    a, jerk = zeros(*q.shape), zeros(*q.shape)
    for i, j in combinations(range(q.rows), 2):
        dr, dv = q.row(j)-q.row(i), v.row(j)-v.row(i)
        r = sqrt(dr.dot(dr)+eps**2)
        if r.is_zero:
            raise ValueError("Unsoftened coincidence")
        for body, scale in ((i,m[j]), (j,-m[i])):
            a[body,:] += G*scale*dr/r**3
            jerk[body,:] += G*scale*(dv-3*dr*dr.dot(dv)/r**2)/r**3
    return a, jerk


def gravity_hermite_step(m, q, v, dt, G, softening=0):
    m, q, G, eps = _system(m, q, G, softening)
    v, h = _matrix(v, q.shape), _real(dt)
    if h.is_zero:
        return q, v
    a, j = _rates(m, q, v, G, eps)
    qp, vp = q+h*(v+h*(a/2+h*j/6)), v+h*(a+h*j/2)
    b, l = _rates(m, qp, vp, G, eps)
    after = v+h*((a+b)/2+h*(j-l)/12)
    return q+h*((v+after)/2+h*(a-b)/12), after


if __name__ == "__main__":
    m = [1, 2, 3, 4]
    q = [[0,0], [1,0], [10,0], [11,0]]
    direct = pair_forces(q, None, lambda i,j,dr,dv: gravity(dr,1,m[i],m[j],1).force)
    assert barnes_hut_forces(m, q, 1, 1, 0) == direct
    assert barnes_hut_forces(m, q, 1, 1, Rational(1,100)) == direct
    assert barnes_hut_forces(m, q, 1)[0,0] == 2+7/Rational(74,7)**2
    assert cutoff_pairs(q, 1) == [(0,1),(2,3)]
    # Differentiate the softened acceleration along a straight velocity tangent.
    t, eps = symbols("t eps", positive=True)
    v = Matrix([[0,0],[2,-1]])
    a, jerk = _rates(Matrix([1,3]), Matrix([[0,0],[1,2]])+t*v, v, 1, eps)
    assert simplify(diff(a,t)-jerk) == zeros(2,2)
    q1, v1 = gravity_hermite_step([1,1], [[-1],[1]], [[0],[0]], Rational(1,10), 1)
    assert sum(q1) == sum(v1) == 0
    print("Exact monopoles, near pairs, jerk derivative and Hermite symmetry checked")
