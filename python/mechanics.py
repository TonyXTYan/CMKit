"""Local equations for smooth scalar L(t,q,v) or H(t,q,p). See docs/mechanics.md."""
from math import isfinite
from typing import NamedTuple


class EulerSystem(NamedTuple):
    mass: list[list[float]]
    rhs: list[float]
    acceleration: list[float]


class Phase(NamedTuple):
    q: list[float]
    p: list[float]


class Legendre(NamedTuple):
    v: list[float]
    energy: float


def _finite(x):
    if type(x) not in (float, int) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _vector(x, n=None):
    if not isinstance(x, (tuple, list)) or not x or (n is not None and len(x) != n):
        raise ValueError("Expected nonempty vectors of equal length")
    return [_finite(y) for y in x]


def _partials(f, t, q, u):
    """Fourth-order centred differences in (t,q,u)."""
    point = [_finite(t), *q, *u]
    split = 1 + len(q)

    def at(*offsets):
        x = point.copy()
        for i, h in offsets:
            x[i] = _finite(x[i] + h)
        return _finite(f(x[0], x[1:split], x[split:]))

    value = at()

    # Elapsed time only adds up, so its step stays put until |t| nears 2^20 and spacing matters.
    def scale(i):
        return max(1, abs(point[i]) / (1 if i else 2**20))

    def first(i):
        h = scale(i) / 2048

        def delta(s):
            return at((i, s)) - at((i, -s))
        return _finite((8*delta(h) - delta(2*h)) / _finite(12*h))

    def second(i, j):
        h, k = (scale(a) / 512 for a in (i, j))
        if i == j:
            def delta(s):
                return (at((i, s)) - value) + (at((i, -s)) - value)
            return _finite((16*delta(h) - delta(2*h)) / _finite(12*h*h))

        def cross(s, r):
            return ((at((i, s), (j, r)) - at((i, -s), (j, r)))
                    - (at((i, s), (j, -r)) - at((i, -s), (j, -r))))
        return _finite((16*cross(h, k) - cross(2*h, 2*k)) / _finite(48*h*k))

    return value, first, second


def _solve(a, b):
    """Gaussian elimination with partial pivoting."""
    n = len(b)
    threshold = 1e-9 * max(1, max(abs(x) for row in a for x in row))
    m = [row + [x] for row, x in zip(a, b)]
    for i in range(n):
        k = max(range(i, n), key=lambda j: abs(m[j][i]))
        if abs(m[k][i]) <= threshold:
            raise ValueError("Singular or poorly scaled system")
        m[i], m[k] = m[k], m[i]
        for j in range(i+1, n):
            ratio = m[j][i] / m[i][i]
            for col in range(i+1, n+1):
                m[j][col] = _finite(m[j][col] - ratio*m[i][col])
    x = [0.0]*n
    for i in reversed(range(n)):
        x[i] = _finite((m[i][n] - sum(m[i][j]*x[j] for j in range(i+1, n))) / m[i][i])
    return x


def euler_lagrange(L, t, q, v, Q=None):
    """Solve L_vv a = L_q + Q − L_vt − L_vq v."""
    q = _vector(q)
    n = len(q)
    v = _vector(v, n)
    force = [0.0]*n if Q is None else _vector(Q, n)
    _, first, second = _partials(L, t, q, v)
    ids = range(1, n+1)
    mass = [[second(n+i, n+j) for j in ids] for i in ids]
    rhs = [_finite(first(i) + force[i-1] - second(n+i, 0)
                   - sum(second(n+i, j)*v[j-1] for j in ids)) for i in ids]
    return EulerSystem(mass, rhs, _solve(mass, rhs))


def hamiltonian_field(H, t, q, p):
    """Return the canonical vector field (H_p, −H_q)."""
    q = _vector(q)
    n = len(q)
    _, first, _ = _partials(H, t, q, _vector(p, n))
    return Phase([first(n+i+1) for i in range(n)], [-first(i+1) for i in range(n)])


def _invert(L, t, q, p, s, v):
    # Solve p = L_v − s L_q at (t+s, q+s v, v), including the continuous case s = 0.
    n = len(q)
    ids = range(1, n+1)
    tol = 1e-10 * max(1, max(map(abs, p)))
    for _ in range(20):
        x = [_finite(a + s*b) for a, b in zip(q, v)]
        value, first, second = _partials(L, t+s, x, v)
        grad = [first(i) if s else 0 for i in ids]
        residual = [_finite(p[i-1] + s*grad[i-1] - first(n+i)) for i in ids]

        def jac(i, j):
            mass = second(n+i, n+j)
            if not s:
                return mass
            return _finite(mass + s*(second(n+i, j) - second(i, n+j)) - s*s*second(i, j))

        step = _solve([[jac(i, j) for j in ids] for i in ids], residual)
        if max(map(abs, residual)) <= tol:
            return value, v, grad
        v = [_finite(a + b) for a, b in zip(v, step)]
    raise ValueError("Momentum inversion did not converge")


def legendre_transform(L, t, q, p, guess):
    """Invert p = L_v locally and return the velocity and energy p·v − L."""
    q = _vector(q)
    p = _vector(p, len(q))
    value, v, _ = _invert(L, _finite(t), q, p, 0, _vector(guess, len(q)))
    return Legendre(v, _finite(sum(a*b for a, b in zip(p, v)) - value))


def variational_step(L, t, q, p, h, guess):
    """Implicit midpoint discrete Lagrangian step, with a velocity guess."""
    q = _vector(q)
    p, guess = _vector(p, len(q)), _vector(guess, len(q))
    t, h = _finite(t), _finite(h)
    if h == 0:
        return Phase(q, p)
    if t+h/2 in (t, _finite(t+h)):
        raise ValueError("Unresolvable midpoint")
    _, v, grad = _invert(L, t, q, p, h/2, guess)
    return Phase([_finite(a+h*b) for a, b in zip(q, v)], [_finite(a+h*b) for a, b in zip(p, grad)])
