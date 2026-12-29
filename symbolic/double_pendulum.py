"""Derive double pendulum dynamics and the tangent field in SymPy."""
from sympy import Matrix, cos, diff, simplify, sin, symbols, together, trigsimp

a, b, w, v = symbols("a b w v", real=True)
m, n, l, r, g = symbols("m n l r g", positive=True)
state = Matrix([a, b, w, v])
params = (m, n, l, r, g)


def mechanics():
    """Return the mass matrix, forcing and total energy from Cartesian bob positions."""
    q, rates = Matrix([a, b]), Matrix([w, v])
    p1 = l * Matrix([sin(a), -cos(a)])
    p2 = p1 + r * Matrix([sin(b), -cos(b)])
    v1, v2 = (p.jacobian(q)*rates for p in (p1, p2))
    kinetic = trigsimp((m*v1.dot(v1) + n*v2.dot(v2))/2)
    potential = g*(m*(p1[1]+l) + n*(p2[1]+l+r))
    lagrangian = kinetic - potential
    momenta = Matrix([diff(lagrangian, rate) for rate in rates])
    force = Matrix([diff(lagrangian, angle) for angle in q]) - momenta.jacobian(q)*rates
    return momenta.jacobian(rates), force.applyfunc(simplify), kinetic + potential


def derivative():
    """Algebraically reduced vector field for the two angles and two rates."""
    s, c = sin(a-b), cos(a-b)
    u = (-m*g*sin(a) - n*s*(g*cos(b) + r*v**2 + c*l*w**2))/(m+n*s**2)
    return Matrix([w, v, u/l, (-g*sin(b) + l*w**2*s - c*u)/r])


def tangent(delta):
    """Infinitesimal perturbation derivative, before any angular wrapping."""
    return derivative().jacobian(state) * Matrix(delta)


if __name__ == "__main__":
    mass, force, energy = mechanics()
    field = derivative()
    assert trigsimp(mass.det() - n*l**2*r**2*(m+n*sin(a-b)**2)) == 0
    # Clear the positive determinant. Reduce sin(a) by angle addition, then
    # take the polynomial remainder modulo cos²(delta) + sin²(delta) - 1.
    c, s = cos(a-b), sin(a-b)
    for residual in mass*field[2:, :] - force:
        numerator = together(residual).as_numer_denom()[0]
        reduced = numerator.subs(sin(a), s*cos(b) + c*sin(b))
        assert reduced.as_poly(c).rem((c**2+s**2-1).as_poly(c)).is_zero
    # Energy derivative along the implicit Euler–Lagrange system, with arbitrary accelerations.
    acc = Matrix(symbols("alpha beta"))
    power = Matrix([energy]).jacobian(state).dot(Matrix([w, v, *acc]))
    assert trigsimp(power - Matrix([w, v]).dot(mass*acc - force)) == 0
    assert tangent([1, 1, 0, 0]).subs({a: 0, b: 0, w: 0, v: 0}).applyfunc(simplify) == Matrix([0, 0, -g/l, 0])
    print("Mass matrix, equations of motion, energy balance and tangent checked")
