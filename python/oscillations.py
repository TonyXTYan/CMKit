"""Equal masses coupled by a spring and independent pendulum waves, in SI units."""
from math import cos, isfinite, sin, sqrt
from typing import NamedTuple

from .pendulum import numerical_period


class Motion(NamedTuple):
    state: tuple[float, float, float, float]
    energy1: float
    energy2: float
    coupling_energy: float


class Bob(NamedTuple):
    cycles: int
    period: float
    length: float


def _finite(x):
    if type(x) not in (float, int) or not isfinite(x):
        raise ValueError("Expected a finite real number")
    return float(x)


def _positive(x):
    if _finite(x) <= 0:
        raise ValueError("Expected a positive number")
    return float(x)


def coupled_motion(system, state, t):
    """Propagate (x1, x2, v1, v2) with (mass, spring, coupling) for t seconds."""
    m, k, c = map(_finite, system)
    x1, x2, v1, v2 = map(_finite, state)
    t = _finite(t)
    if m <= 0 or k <= 0 or c < 0:
        raise ValueError("Expected positive mass and spring and non-negative coupling")

    def mode(sign, stiffness):
        omega = sqrt(_positive(stiffness / m))
        x, v = (x1 + sign*x2)/2, (v1 + sign*v2)/2
        co, si = cos(omega*t), sin(omega*t)
        return x*co + v*si/omega, v*co - x*omega*si

    a, u = mode(1, k)
    b, v = mode(-1, k + 2*c)
    left, right, p, q = a+b, a-b, u+v, u-v

    def energy(x, speed):
        return _finite((m*speed*speed + k*x*x)/2)

    return Motion((left, right, p, q), energy(left, p), energy(right, q),
                  _finite(c*(right-left)*(right-left)/2))


class CoupledStability(NamedTuple):
    product: float
    lower: float
    upper: float
    omega2: float
    stable: bool


def coupled_stability(a, b, c, d, g, h):
    """Strict decay for stiffness [[a,b],[c,d]] in s⁻² and damping 2 diag(g,h) in s⁻¹."""
    a, d, g, h = map(_positive, (a, d, g, h))
    b, c = map(_finite, (b, c))
    product, upper = _finite(b*c), _positive(a*d)
    if product == 0 and b and c:
        raise ValueError("Coupling product underflows")
    s, t, u, v = (g, h, d, a) if g >= h else (h, g, a, d)
    r = t/s
    y = (v-u)/(1+r)
    if r < 2.0**-1022:
        # Apply √r twice when the damping ratio itself loses precision.
        z = 2*(y*(sqrt(t)/2)/sqrt(s))
        shift = z*sqrt(t)/sqrt(s)
        left = right = z
    else:
        shift = y*r
        left, right = y, shift
    # Preserve even a fraction of a subnormal when computing g*h*omega2.
    k = 1.0
    if u+shift < 2.0**-1022:
        k = 2.0**54
        shift = left*k*sqrt(t)/sqrt(s) if r < 2.0**-1022 else left*k*r
    w = u*k+shift
    omega2 = _positive(w/k)
    lo, mid, hi = sorted((s/k, t, w))
    # Round a subnormal threshold only after adding the scaled terms.
    outer = lo*hi
    scale = 2.0**54 if left*right < 1 and min(outer, outer*mid) < 2.0**-1022 else 1.0
    lower = -_positive((left*scale*right + (lo*scale*hi)*mid*4)/scale)
    return CoupledStability(product, lower, upper, omega2, lower < product < upper)


def pendulum_wave(count, first_cycles, duration, amplitude, gravity):
    """Tune lengths for consecutive cycle counts using the nonlinear one-metre period."""
    if (type(count) is not int or not 1 <= count <= 10000 or type(first_cycles) is not int
            or first_cycles < 1 or first_cycles + count - 1 >= 2**53):
        raise ValueError("Expected 1 to 10000 bobs and positive safe integer cycle counts")
    if _finite(amplitude) == 0:
        raise ValueError("A stationary bob cannot complete a cycle")
    duration = _positive(duration)
    unit = numerical_period(amplitude, 1, gravity)
    bobs = []
    for cycles in range(first_cycles, first_cycles + count):
        period = duration / cycles
        scale = period / unit
        bobs.append(Bob(cycles, period, _positive(scale*scale)))
    return bobs
