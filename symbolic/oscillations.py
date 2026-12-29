"""Exact normal modes and pendulum tuning. Use positive masses, lengths and times."""
from typing import NamedTuple

from sympy import Expr, cos, diff, pi, simplify, sin, sqrt, symbols, sympify

if __name__ == "__main__":
    from pendulum import analytical_period
else:
    from .pendulum import analytical_period


class Motion(NamedTuple):
    state: tuple
    energy1: Expr
    energy2: Expr
    coupling_energy: Expr


class Bob(NamedTuple):
    cycles: int
    period: Expr
    length: Expr


def _real(x):
    value = sympify(x, strict=True)
    if not isinstance(value, Expr) or value.is_real is False or value.is_finite is False:
        raise ValueError("Expected a finite real expression")
    return value


def coupled_motion(system, state, t):
    """Symbolic time evolution from (x1,x2,v1,v2) with (mass,spring,coupling)."""
    m, k, c = map(_real, system)
    x1, x2, v1, v2 = map(_real, state)
    t = _real(t)
    if m.is_positive is False or k.is_positive is False or c.is_nonnegative is False:
        raise ValueError("Invalid mass or spring stiffness")

    def mode(sign, stiffness):
        omega = sqrt(stiffness/m)
        x, v = (x1 + sign*x2)/2, (v1 + sign*v2)/2
        co, si = cos(omega*t), sin(omega*t)
        return x*co + v*si/omega, v*co - x*omega*si

    a, u = mode(1, k)
    b, v = mode(-1, k + 2*c)
    left, right, p, q = a+b, a-b, u+v, u-v
    return Motion((left, right, p, q), (m*p**2 + k*left**2)/2, (m*q**2 + k*right**2)/2,
                  c*(right-left)**2/2)


def pendulum_wave(count, first_cycles, duration, amplitude, gravity):
    """Exact lengths from the nonlinear elliptic period, for concrete integer counts."""
    if (type(count) is not int or not 1 <= count <= 10000 or type(first_cycles) is not int
            or first_cycles < 1 or first_cycles + count - 1 >= 2**53):
        raise ValueError("Invalid cycle counts")
    duration, amplitude = _real(duration), _real(amplitude)
    if duration.is_positive is False or amplitude.is_zero:
        raise ValueError("Expected positive duration and nonzero release")
    unit = analytical_period(amplitude, 1, gravity)
    return [Bob(n, duration/n, (duration/n/unit)**2) for n in range(first_cycles, first_cycles+count)]


if __name__ == "__main__":
    t = symbols("t", real=True)
    m, k, c = symbols("m k c", positive=True)
    initial = symbols("x1 x2 v1 v2", real=True)
    motion = coupled_motion([m, k, c], initial, t)
    x, y, u, v = motion.state
    assert tuple(z.subs(t, 0) for z in motion.state) == initial
    assert simplify(diff(x, t) - u) == simplify(diff(y, t) - v) == 0
    assert simplify(m*diff(u, t) + k*x + c*(x-y)) == 0
    assert simplify(m*diff(v, t) + k*y + c*(y-x)) == 0
    assert coupled_motion([1, 1, 0], [1, 0, 0, 0], pi).state == (-1, 0, 0, 0)
    for bob in pendulum_wave(3, 8, 12, pi/2, 1):
        assert simplify(bob.cycles*analytical_period(pi/2, bob.length, 1) - 12) == 0
    print("Initial data, equations of motion and nonlinear return times checked")
