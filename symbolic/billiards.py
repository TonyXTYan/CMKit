"""Exact billiard flights and impact maps. Select the physical branch before composing maps."""
from sympy import Matrix, Rational, log, simplify, sqrt, symbols, sympify


def flight(state, time):
    """Free flight for time seconds."""
    x, y, u, v = Matrix(state)
    return Matrix([x + time*u, y + time*v, u, v])


def reflect(velocity, normal):
    """Specular reflection at a prescribed contact, allowing a non-unit normal."""
    v, n = Matrix(velocity), Matrix(normal)
    if n.dot(n).is_zero:
        raise ValueError("Expected a nonzero normal")
    return v - 2 * v.dot(n) / n.dot(n) * n


def disc_collision(state, radius):
    """Incoming root and outgoing state, assuming the ray meets the disc before any wall."""
    x, y, u, v = Matrix(state)
    r = sympify(radius, strict=True)
    w2, p = u*u + v*v, -x*u - y*v
    gap = x*x + y*y - r*r
    discriminant = p*p - w2*gap
    if any(z.is_nonpositive for z in (r, 1-r, w2, p, gap, discriminant)):
        raise ValueError("Expected a forward transverse hit from outside a positive disc")
    t = gap / (p + sqrt(discriminant))
    pos = flight(state, t)[:2, :]
    return t, pos.col_join(reflect([u, v], pos))


def wall_collision(state, axis, side):
    """Impact with the specified wall, assuming it is the next single wall hit."""
    x = Matrix(state)
    if axis not in (0, 1) or side not in (-1, 1) or (x[axis + 2] * side).is_nonpositive:
        raise ValueError("Choose a wall in the direction of travel")
    t = (side - x[axis]) / x[axis + 2]
    out = flight(x, t)
    out[axis + 2] *= -1
    return t, out


def separation_rate(x, y, final_x, final_y, time):
    """Finite-time growth for trajectories compared after equal durations."""
    d0 = Matrix(x) - Matrix(y)
    d1 = Matrix(final_x) - Matrix(final_y)
    if sympify(time, strict=True).is_nonpositive or d0.dot(d0).is_zero or d1.dot(d1).is_zero:
        raise ValueError("Expected positive time and nonzero separations")
    return log(d1.dot(d1) / d0.dot(d0)) / (2*time)


if __name__ == "__main__":
    a, b, u, v = symbols("a b u v", real=True)
    normal, velocity = Matrix([a, b]), Matrix([u, v])
    out = reflect(velocity, normal)
    assert simplify(out.dot(out) - velocity.dot(velocity)) == 0
    assert simplify((out + velocity).dot(normal)) == 0
    assert simplify((out - velocity).dot(Matrix([-b, a]))) == 0
    # Compose the exact disc, top, left and bottom impact maps in the example.
    start = Matrix([Rational(-3, 4), Rational(3, 10), 1, 0])
    elapsed, z = disc_collision(start, Rational(1, 2))
    assert elapsed == Rational(7, 20)
    assert z == Matrix([-40, 30, -28, 96])/100
    for axis, side in [(1, 1), (0, -1), (1, -1)]:
        dt, z = wall_collision(z, axis, side)
        elapsed += dt
    assert flight(z, 4 - elapsed) == Matrix([-578, -196, 280, 960])/1000
    # Independent 50-digit evaluation of the two nine-impact paths up to t = 8.
    # Both visit the same boundaries in the same order, at different times.
    def at_eight(initial):
        state, remaining = initial.evalf(50), 8
        top = (1, 1)
        for wall in (None, top, (0, -1), (1, -1), top, None, top, None, top):
            if wall is None:
                dt, state = disc_collision(state, Rational(1, 2))
            else:
                dt, state = wall_collision(state, *wall)
            assert 0 < dt < remaining
            remaining -= dt
        return flight(state, remaining)

    nearby = start + Matrix([0, Rational(1, 10**7), 0, 0])
    rate = separation_rate(start, nearby, at_eight(start), at_eight(nearby), 8)
    assert abs(rate - 0.89429204) < 1e-8
    print("Reflection invariants, exact four-impact trajectory and separation rate checked")
