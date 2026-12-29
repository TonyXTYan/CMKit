"""SymPy force sums and exact integration formulas. Assume finite real inputs and positive masses."""
from itertools import combinations
from typing import NamedTuple

from sympy import Expr, Matrix, Rational, eye, simplify, symbols, sympify, zeros


def _real(x):
    x = sympify(x, strict=True)
    if not isinstance(x, Expr) or x.is_real is False or x.is_finite is False or (x.is_number and not x.is_real):
        raise ValueError("Expected a finite real expression")
    return x


def _matrix(rows, shape=None):
    a = Matrix(rows)
    if not a.rows or not a.cols or (shape is not None and a.shape != shape):
        raise ValueError("Expected nonempty matrices of the same shape")
    return a.applyfunc(_real)


def _system(m, q, v):
    x = _matrix(q)
    masses = _matrix(m, (x.rows, 1))
    if any(a.is_positive is False for a in masses):
        raise ValueError("Masses must be positive")
    return masses, x, _matrix(v, x.shape)


def pair_forces(q, v, pair, edges=None):
    """Sum forces on i from (i, j, dr, dv), with dr and dv column vectors."""
    x = _matrix(q)
    u = None if v is None else _matrix(v, x.shape)
    result = zeros(*x.shape)
    seen = set()
    for i, j in combinations(range(x.rows), 2) if edges is None else edges:
        if i == j or not all(type(a) is int and 0 <= a < x.rows for a in (i, j)):
            raise ValueError("Expected two distinct body indices")
        if edges is not None:
            key = min(i, j), max(i, j)
            if key in seen:
                raise ValueError("Repeated undirected edge")
            seen.add(key)
        dr = (x.row(j) - x.row(i)).T
        dv = None if u is None else (u.row(j) - u.row(i)).T
        f = _matrix(pair(i, j, dr, dv), (x.cols, 1))
        result[i, :] += f.T
        result[j, :] -= f.T
    return result


def _acceleration(m, force, shape):
    f = _matrix(force, shape)
    return Matrix(f.rows, f.cols, lambda i, j: f[i, j] / m[i])


def nbody_derivative(m, q, v, t, force):
    """Matrix pair (dq/dt,dv/dt) for a whole-system force(t,q,v)."""
    m, q, v = _system(m, q, v)
    return v, _acceleration(m, force(_real(t), q, v.copy()), q.shape)


def nbody_rk4(m, q, v, t, dt, force):
    """One symbolic RK4 step of signed duration dt."""
    m, q, v = _system(m, q, v)
    t, h = _real(t), _real(dt)
    if h.is_zero:
        return q, v
    if (t+h/2-t).is_zero or (t+h/2-(t+h)).is_zero:
        raise ValueError("Time step is too small to resolve its midpoint")

    def stage(k, s):
        return nbody_derivative(m, q+s*k[0], v+s*k[1], t+s, force)

    a = nbody_derivative(m, q, v, t, force)
    b = stage(a, h/2)
    c = stage(b, h/2)
    d = stage(c, h)
    return tuple(z + h*(a[i]+2*b[i]+2*c[i]+d[i])/6 for i, z in enumerate((q, v)))


def nbody_verlet(m, q, v, dt, force):
    """One symbolic velocity Verlet step for a position-only force(q)."""
    m, q, v = _system(m, q, v)
    h = _real(dt)
    if h.is_zero:
        return q, v
    mid = v + h/2 * _acceleration(m, force(q.copy()), q.shape)
    end = q + h * mid
    return end, mid + h/2 * _acceleration(m, force(end.copy()), q.shape)


class Totals(NamedTuple):
    kinetic: Expr
    centre: Matrix
    momentum: Matrix
    angular: Matrix


def nbody_totals(m, q, v):
    """Kinetic energy, centre of mass, momentum and angular momentum about the origin."""
    m, q, v = _system(m, q, v)
    p = Matrix(v.rows, v.cols, lambda i, j: m[i]*v[i, j])
    return Totals(sum(p.multiply_elementwise(v))/2, q.T*m/sum(m), v.T*m, q.T*p-p.T*q)


if __name__ == "__main__":
    h, t, x, u, k = symbols("h t x u k", real=True)
    mass = symbols("m", positive=True)
    q = Matrix([[x, 0], [0, u], [1, 2]])
    for edges in (None, [(1, 0), (2, 0)]):
        f = pair_forces(q, None, lambda i, j, dr, dv: k*dr, edges)
        assert Matrix([[1, 1, 1]]) * f == zeros(1, 2)
    # At unit frequency the exact flow rotates (x,u). Its Taylor polynomial
    # through order four agrees with the RK4 map.
    pos, vel = nbody_rk4([mass], [[x]], [[u]], t, h, lambda t, q, v: -mass*q)
    rotation = Matrix([[0, 1], [-1, 0]])
    flow = (1-h**2/2+h**4/24)*eye(2) + (h-h**3/6)*rotation
    assert simplify(pos.col_join(vel) - flow*Matrix([x, u])) == zeros(2, 1)
    # Reverse a velocity Verlet step for the same force.
    a, b = nbody_verlet([mass], [[x]], [[u]], h, lambda q: -mass*q)
    c, d = nbody_verlet([mass], a, b, -h, lambda q: -mass*q)
    assert simplify(c[0]-x) == simplify(d[0]-u) == 0
    totals = nbody_totals([2, 3], [[1, 2, -1], [3, -1, 2]], [[2, -1, 3], [-1, 4, 2]])
    assert totals.kinetic == Rational(91, 2) and totals.centre == Matrix([11, 1, 4])/5
    assert totals.momentum == Matrix([1, 10, 12])
    assert totals.angular == Matrix([[0, 23, 34], [-23, 0, -20], [-34, 20, 0]])
    print("Pair balance, RK4 oscillator polynomial, Verlet reversal and mechanical totals checked")
