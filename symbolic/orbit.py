"""Symbolic planar inverse-square motion. Assume mu > 0 and nonzero radii."""
from sympy import Matrix, Rational, simplify, sqrt, symbols, sympify


def acceleration(q, mu):
    return -mu * q / q.norm()**3


def orbit_step(state, dt, mu):
    """Velocity Verlet. Both force evaluations must be away from the origin."""
    x, y, u, v = state
    q, v = Matrix([x, y]), Matrix([u, v])
    if q.norm().is_zero or sympify(mu).is_nonpositive:
        raise ValueError("Nonzero radius and positive mu required")
    half = v + dt * acceleration(q, mu) / 2
    new = q + dt * half
    if new.norm().is_zero or ((q[0]*v[1] - q[1]*v[0]).is_zero and q.dot(new).is_nonpositive):
        raise ValueError("Singular endpoint or radial step through the origin")
    return new.col_join(half + dt * acceleration(new, mu) / 2)


def invariants(state, mu):
    x, y, u, v = state
    r = sqrt(x*x + y*y)
    if r.is_zero or sympify(mu).is_nonpositive:
        raise ValueError("Nonzero radius and positive mu required")
    j = x*v - y*u
    energy = Rational(1, 2)*(u*u + v*v) - mu/r
    e = Matrix([v, -u])*j/mu - Matrix([x, y])/r
    return energy, j, e


if __name__ == "__main__":
    x, y, u, v = symbols("x y u v", real=True)
    mu = symbols("mu", positive=True)
    z = Matrix([x, y, u, v])
    energy, j, e = invariants(z, mu)
    field = Matrix([u, v]).col_join(acceleration(Matrix([x, y]), mu))
    # The continuous energy, angular momentum and both eccentricity components are constant.
    assert all(simplify(d) == 0 for d in Matrix([energy, j, *e]).jacobian(z)*field)
    assert simplify(e.dot(e) - 1 - 2*energy*j**2/mu**2) == 0
    sample = orbit_step([1, 0, 0, Rational(4, 5)], Rational(1, 10), 1)
    assert simplify(invariants(sample, 1)[1] - Rational(4, 5)) == 0
    print("Orbital invariants checked. Sample", list(sample.evalf()))
