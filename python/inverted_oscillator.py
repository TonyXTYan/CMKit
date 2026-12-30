"""Unit-mass inverted oscillator in SI units. The applied force is minus F."""
from math import copysign, exp, expm1, inf, log, log1p
from typing import NamedTuple


class Motion(NamedTuple):
    status: str
    bound: float
    capture_time: float
    x: float
    v: float
    growing: float
    force: float


def _finite(x):
    if type(x) not in (int, float) or not -inf < x < inf:
        raise ValueError("Expected a finite real number")
    try:
        return float(x)
    except OverflowError as exc:
        raise ValueError("Input exceeds numerical range") from exc


def inverted_oscillator(x, v, rate, max_force, t):
    """Sample x'' = rate² x − F at t ≥ 0 under fastest opposition then release."""
    x, v, rate, max_force, t = map(_finite, (x, v, rate, max_force, t))
    if rate <= 0 or max_force <= 0 or t < 0:
        raise ValueError("Expected positive rate and force limit and non-negative time")
    b = _finite(max_force / (2 * rate) / rate if rate < 1 else max_force / rate / rate / 2)
    if b == 0:
        raise ValueError("Force bound underflowed")
    g, d = _finite((x + v/rate)/2), _finite((x - v/rate)/2)
    a = abs(g)
    if a < b:
        status = "recoverable"
        # Avoid losing a/b before scaling by 1/rate. Keep the gap near the edge.
        if a/b < 1e-16:
            capture = _finite(a / (b * rate))
        else:
            capture = _finite((-log1p(-a/b) if a <= b/2 else log(b/(b-a))) / rate)
        if a and not capture:
            raise ValueError("Capture time underflowed")
    else:
        status, capture = ("boundary" if a == b else "escaping"), inf
    force = 0.0 if t >= capture else copysign(max_force, g)
    if t == 0:
        return Motion(status, b, capture, x, v, g, force)
    target = copysign(b, g) if g else 0.0
    pulse = min(t, capture)
    u = rate * pulse
    if u < 1e-8:
        # The short-pulse impulse survives even when rate * pulse underflows.
        free = (rate*u)*x if rate > 1 else (rate*x)*u if pulse > 1 else (rate*x)*rate*pulse
        impulse = free - copysign(max_force, g)*pulse
        pos = _finite(x + pulse*(v + impulse/2))
        if t >= capture:
            pos *= exp(-rate * (t-capture))
            return Motion(status, b, capture, pos, _finite(-rate*pos), 0.0, force)
        g = g - (target*rate)*t if u < 1e-16 and a != b else g + (g-target)*expm1(u)
        return Motion(status, b, capture, pos, _finite(v + impulse), _finite(g), force)
    d = d * exp(-u) - target * expm1(-u)
    if t >= capture:
        g = 0.0
        d *= exp(-rate * (t - capture))
    elif a != b:
        try:
            g = _finite(g + (g-target) * expm1(u))
        except OverflowError as exc:
            raise ValueError("Escaping trajectory exceeds numerical range") from exc
    return Motion(status, b, capture, _finite(g+d), _finite(rate*(g-d)), g, force)
