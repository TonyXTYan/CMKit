"""Exact principal-axis Euler equations, quaternion kinematics and Boris steps."""
from typing import NamedTuple
from sympy import Expr, Matrix, Rational, diag, simplify, sqrt, symbols, sympify


class Invariants(NamedTuple):
    energy: Expr
    angular_momentum: Matrix


class Particle(NamedTuple):
    x: Matrix
    v: Matrix


def _real(x):
    x = sympify(x, strict=True)
    if not isinstance(x, Expr) or x.is_real is False or x.is_finite is False or (x.is_number and not x.is_real):
        raise ValueError("Expected a finite real expression")
    return x


def _vector(x, n=3):
    x = Matrix(x)
    if x.shape != (n, 1):
        raise ValueError("Incorrect vector length")
    return x.applyfunc(_real)


def _checked(state, inertia, normalise):
    s, moments = _vector(state, 7), _vector(inertia)
    if any(x.is_positive is False for x in moments):
        raise ValueError("Expected positive principal moments")
    q = s[3:, :]
    norm = sqrt(q.dot(q))
    if norm.is_zero:
        raise ValueError("Expected a nonzero quaternion")
    if normalise:
        s[3:, :] = q/norm
    return s, diag(*moments)


def _derivative(s, moments, torque):
    w, a, u = s[:3, :], s[3], s[4:, :]
    dw = moments.inv()*(torque - w.cross(moments*w))
    return dw.col_join(Matrix([-u.dot(w)/2])).col_join((a*w + u.cross(w))/2)


def rigid_derivative(state, inertia, torque=(0, 0, 0)):
    s, moments = _checked(state, inertia, False)
    return _derivative(s, moments, _vector(torque))


def rigid_step(state, dt, inertia, torque=(0, 0, 0)):
    s, moments = _checked(state, inertia, True)
    dt, torque = _real(dt), _vector(torque)

    def f(z):
        return _derivative(z, moments, torque)

    a = f(s)
    b = f(s + dt*a/2)
    c = f(s + dt*b/2)
    d = f(s + dt*c)
    return _checked(s + dt*(a+2*b+2*c+d)/6, inertia, True)[0]


def rigid_invariants(state, inertia):
    s, moments = _checked(state, inertia, True)
    w, a, u = s[:3, :], s[3], s[4:, :]
    body = moments*w
    return Invariants(w.dot(body)/2, body + 2*u.cross(u.cross(body) + a*body))


def boris_step(x, v, dt, charge_to_mass, electric, magnetic):
    x, v, e, b = map(_vector, (x, v, electric, magnetic))
    half = _real(dt)/2
    a = half*_real(charge_to_mass)
    t = a*b
    minus = v + a*e
    prime = minus + minus.cross(t)
    after = minus + prime.cross(2*t/(1+t.dot(t))) + a*e
    return Particle(x + half*(v+after), after)


if __name__ == "__main__":
    inertia = symbols("I1:4", positive=True)
    w = Matrix(symbols("x y z", real=True))
    q = Matrix(symbols("a b c d", real=True))
    rate = rigid_derivative(w.col_join(q), inertia)
    body = diag(*inertia)*w
    assert body.dot(rate[:3, :]).expand() == 0
    assert body.dot(diag(*inertia)*rate[:3, :]).expand() == 0
    assert q.dot(rate[3:, :]).expand() == 0
    b = symbols("B1:4", real=True)
    after = boris_step([0]*3, w, 2, 1, [0]*3, b).v
    assert simplify(after.dot(after) - w.dot(w)) == 0
    s = rigid_step([0, 0, 2, 1, 0, 0, 0], Rational(1, 10), [2, 3, 4])
    assert s[3:, :].dot(s[3:, :]) == 1
    print("Euler invariants, quaternion norm and Boris magnetic speed checked")
