"""Pair potentials and forces on i for dr = q[j] - q[i]. Assume real coordinates."""
from typing import NamedTuple

from sympy import Expr, Matrix, diff, exp, simplify, sqrt, symbols, sympify, zeros


class Interaction(NamedTuple):
    force: Matrix
    energy: Expr


def _real(x):
    x = sympify(x, strict=True)
    if not isinstance(x, Expr) or x.is_real is False or x.is_finite is False:
        raise ValueError("Expected a real scalar")
    return x


def _positive(x):
    x = _real(x)
    if x.is_nonpositive:
        raise ValueError("Expected a positive scalar")
    return x


def _nonnegative(x):
    x = _real(x)
    if x.is_negative:
        raise ValueError("Expected a non-negative scalar")
    return x


def _vector(x):
    v = Matrix(x)
    if not v.rows or v.cols != 1:
        raise ValueError("Expected a non-empty column vector")
    return v.applyfunc(_real)


def _radius(x, eps=0):
    return _positive(sqrt(x.dot(x) + _nonnegative(eps)**2))


def gravity(dr, G, mi, mj, eps=0):
    x = _vector(dr)
    r = _radius(x, eps)
    energy = -_positive(G)*_positive(mi)*_positive(mj)/r
    return Interaction(-energy*x/r**2, energy)


def coulomb(dr, k, qi, qj):
    x = _vector(dr)
    r = _radius(x)
    energy = _positive(k)*_real(qi)*_real(qj)/r
    return Interaction(-energy*x/r**2, energy)


def spring(dr, k, rest=0, cubic=0):
    x = _vector(dr)
    k, rest, c = _positive(k), _nonnegative(rest), _nonnegative(cubic)
    r = sqrt(x.dot(x))
    d = r - rest
    if rest.is_zero:
        return Interaction((k+c*r**2)*x, k*r**2/2+c*r**4/4)
    return Interaction((k*d+c*d**3)*x/_positive(r), k*d**2/2+c*d**4/4)


def lennard_jones(dr, epsilon, sigma):
    x = _vector(dr)
    r = _radius(x)
    z = (_positive(sigma)/r)**6
    c = 4*_positive(epsilon)*z
    return Interaction(6*c*(1-2*z)*x/r**2, c*(z-1))


def morse(dr, depth, width, rest):
    x = _vector(dr)
    r = _radius(x)
    z = exp(-_positive(width)*(r-_positive(rest)))
    c = _positive(depth)*z
    return Interaction(2*width*c*(1-z)*x/r, c*(z-2))


def uniform_force(mass, acceleration):
    return _positive(mass)*_vector(acceleration)


def drag(v, linear, quadratic=0):
    v = _vector(v)
    return -(_nonnegative(linear)+_nonnegative(quadratic)*sqrt(v.dot(v)))*v


def lorentz(v, charge, electric, magnetic):
    v, e, b = map(_vector, (v, electric, magnetic))
    if not len(v) == len(e) == len(b) == 3:
        raise ValueError("Expected three-dimensional vectors")
    return _real(charge)*(e+v.cross(b))


if __name__ == "__main__":
    x, y, z, q, s = symbols("x y z q s", real=True)
    a, b, c, d = symbols("a b c d", positive=True)
    dr = Matrix([x, y])
    for law in (gravity(dr, a, b, c), gravity(dr, a, b, c, d), coulomb(dr, a, q, s),
                spring(dr, a, b, c), lennard_jones(dr, a, b), morse(dr, a, b, c)):
        # Differentiating in dr has the opposite sign to differentiating in q_i.
        grad = Matrix([diff(law.energy, t) for t in dr])
        assert (law.force-grad).applyfunc(simplify) == zeros(2, 1)
        assert simplify(x*law.force[1]-y*law.force[0]) == 0
    v = Matrix([x, y, z])
    assert simplify(v.dot(lorentz(v, q, zeros(3, 1), [a, b, c]))) == 0
    assert simplify(v.dot(drag(v, a, b)) + (a+b*sqrt(v.dot(v)))*v.dot(v)) == 0
    assert uniform_force(a, v) == a*v
    print("Potential gradients, central torques, magnetic and drag power checked")
