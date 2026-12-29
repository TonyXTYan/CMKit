"""Exact mechanics for differentiable SymPy scalar callbacks L(t,q,v) and H(t,q,p)."""
from typing import NamedTuple

from sympy import Dummy, Matrix, Rational, diff, nsolve, simplify, solve, symbols, sympify, zeros


class EulerSystem(NamedTuple):
    mass: Matrix
    rhs: Matrix
    acceleration: Matrix


class Phase(NamedTuple):
    q: Matrix
    p: Matrix


class Legendre(NamedTuple):
    v: Matrix
    energy: object


def _vector(x, n=None):
    col = Matrix(x)
    if not col.rows or col.cols != 1 or (n is not None and col.rows != n):
        raise ValueError("Expected nonempty column vectors of equal length")
    return col


def _variables(n):
    return Matrix([Dummy(real=True) for _ in range(n)])


def _grad(f, x):
    return Matrix([diff(f, y) for y in x])


def euler_lagrange(L, t, q, v, Q=None):
    """Evaluate derivatives with independent dummy variables before substituting the state."""
    n = len(q)
    tau, x, u = Dummy(real=True), _variables(n), _variables(n)
    sub = {tau: t, **dict(zip(x, _vector(q))), **dict(zip(u, _vector(v, n)))}
    f = L(tau, x, u)
    p = _grad(f, u)
    mass = p.jacobian(u).subs(sub)
    force = zeros(n, 1) if Q is None else _vector(Q, n)
    rhs = (_grad(f, x) - p.diff(tau) - p.jacobian(x)*u).subs(sub) + force
    if mass.det().is_zero:
        raise ValueError("Singular velocity Hessian")
    return EulerSystem(mass, rhs, simplify(mass.inv()*rhs))


def hamiltonian_field(H, t, q, p):
    n = len(q)
    x, y = _variables(n), _variables(n)
    sub = {**dict(zip(x, _vector(q))), **dict(zip(y, _vector(p, n)))}
    f = H(t, x, y)
    return Phase(_grad(f, y).subs(sub), -_grad(f, x).subs(sub))


def _invert(L, t, q, p, s, guess):
    n = len(q)
    x, v = _variables(n), _variables(n)
    expr = L(t+s, x, v)
    at_mid = dict(zip(x, q+s*v))
    grad = _grad(expr, x).subs(at_mid)
    residual = _grad(expr, v).subs(at_mid) - s*grad - p
    jac = residual.jacobian(v)
    if jac.det().is_zero:
        raise ValueError("Singular momentum map")
    if guess is None:
        roots = solve(list(residual), list(v), dict=True)
        if len(roots) != 1 or any(y not in roots[0] for y in v):
            raise ValueError("Supply a numerical guess to select the local branch")
        sub = roots[0]
    else:
        root = nsolve(list(residual), list(v), list(_vector(guess, n)))
        sub = dict(zip(v, root))
    if jac.subs(sub).det().is_zero:
        raise ValueError("Singular momentum map at solution")
    return v.subs(sub), grad.subs(sub)


def legendre_transform(L, t, q, p, guess=None):
    """Exact single-valued inverse, or numerical root selection from a velocity guess."""
    q, p = _vector(q), _vector(p, len(q))
    v, _ = _invert(L, t, q, p, 0, guess)
    return Legendre(v, simplify(p.dot(v)-L(t, q, v)))


def variational_step(L, t, q, p, h, guess=None):
    """Implicit midpoint discrete Lagrangian step."""
    q, p = _vector(q), _vector(p, len(q))
    h = sympify(h, strict=True)
    if h.is_zero:
        return Phase(q, p)
    v, grad = _invert(L, t, q, p, h/2, guess)
    return Phase(simplify(q+h*v), simplify(p+h*grad))


if __name__ == "__main__":
    t, q, p, h, Q = symbols("t q p h Q", real=True)
    m, k = symbols("m k", positive=True)

    def oscillator(t, x, v):
        return (m*v.dot(v) - k*x.dot(x))/2

    def driven(t, x, v):
        return ((1+t)*v.dot(v) - 3*x.dot(x))/2

    system = euler_lagrange(driven, 1, [2], [3], [1])
    assert system.mass == Matrix([[2]]) and system.acceleration == Matrix([-4])
    dual = legendre_transform(oscillator, t, [q], [p])
    assert dual.v == Matrix([p/m])
    assert simplify(dual.energy - p**2/(2*m) - k*q**2/2) == 0
    field = hamiltonian_field(lambda t, x, y: y.dot(y)/(2*m)+k*x.dot(x)/2, t, [q], [p])
    assert field == Phase(Matrix([p/m]), Matrix([-k*q]))
    x, y = variational_step(oscillator, t, [q], [p], h)
    assert simplify(y[0]**2/(2*m) + k*x[0]**2/2 - dual.energy) == 0
    assert simplify(Matrix([x[0], y[0]]).jacobian([q, p]).det() - 1) == 0
    nonlinear = legendre_transform(lambda t,x,v: v[0]**4/4, 0, [0], [8], [1])
    assert abs(nonlinear.v[0]-2) < 1e-12
    print("Time-dependent equations, inverse Legendre map, Hamiltonian field and midpoint invariants checked")
