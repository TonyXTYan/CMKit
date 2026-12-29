"""Symbolic fixed-pivot pendulum in SI units. Assume real angles and positive length and gravity."""
from sympy import (Abs, Expr, Float, Rational, cos, diff, elliptic_k, pi, simplify, sin,
                   sqrt, symbols, sympify, trigsimp)


def _real(x):
    x = sympify(x, strict=True)
    if not isinstance(x, Expr) or x.is_real is False or x.is_finite is False or (x.is_number and not x.is_real):
        raise ValueError("Expected a finite real value")
    return x


def _model(length, gravity):
    l, g = _real(length), _real(gravity)
    if l.is_positive is False or g.is_positive is False:
        raise ValueError("Length and gravity must be positive")
    return l, g


def pendulum_acceleration(angle, length, gravity):
    l, g = _model(length, gravity)
    return -g * sin(_real(angle)) / l


def specific_energy(state, length, gravity):
    angle, rate = map(_real, state)
    l, g = _model(length, gravity)
    return (l * rate)**2 / 2 + g * l * (1 - cos(angle))


def small_angle_period(length, gravity):
    l, g = _model(length, gravity)
    return 2 * pi * sqrt(l / g)


def analytical_period(amplitude, length, gravity, elliptic_k_from_complement=None):
    """Symbolic period for |amplitude| < π. SymPy's elliptic_k uses parameter m."""
    l, g = _model(length, gravity)
    a = _real(amplitude)
    # Keep the input's exact bits through the trigonometry. Near the upright
    # evaluating elliptic_k at ordinary precision can round its parameter to one.
    if isinstance(a, Float):
        a = Rational(a)
    if (pi - Abs(a)).is_positive is False or abs(a) == Rational(float(pi)):
        raise ValueError("Libration requires an amplitude strictly between −π and π")
    k = (elliptic_k(sin(a / 2)**2) if elliptic_k_from_complement is None
         else sympify(elliptic_k_from_complement(cos(a / 2)), strict=True))
    if isinstance(amplitude, float):
        k = k.evalf(60)
    if not k.has(elliptic_k) and _real(k).is_positive is False:
        raise ValueError("K must be positive")
    return 4 * sqrt(l / g) * k


if __name__ == "__main__":
    angle, rate, a, u = symbols("theta omega A u", real=True)
    l, g = symbols("L g", positive=True)
    energy = specific_energy([angle, rate], l, g)
    accel = pendulum_acceleration(angle, l, g)
    assert simplify(diff(energy, angle)*rate + diff(energy, rate)*accel) == 0
    assert simplify(analytical_period(0, l, g) - small_angle_period(l, g)) == 0
    # Expand K to check the leading relative correction to the linearised period.
    ratio = analytical_period(a, l, g) / small_angle_period(l, g)
    assert simplify(ratio.series(a, 0, 4).removeO() - 1 - a**2/16) == 0
    # Compare with the near-upright quadrature in tests/compare-periods.mjs.
    assert abs(analytical_period(3.1415926535897927, 1, 1).evalf(20) - 148.7456040482612) < 1e-12
    # Equation in displacement from release used by the numerical solver.
    assert trigsimp(-pendulum_acceleration(a-u, l, g)*l/g - (sin(a)*cos(u) - cos(a)*sin(u))) == 0
    print("Energy balance, small-amplitude expansion and displacement equation checked")
