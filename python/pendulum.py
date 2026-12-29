"""Fixed pivot, state [angle from vertically down, angular velocity]. SI units, radians."""
from math import cos, isfinite, pi, sin, sqrt, tau
from sys import float_info


def _finite(x):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _check(length, gravity):
    if _finite(length) <= 0 or _finite(gravity) <= 0:
        raise ValueError("Length and gravity must be positive")


def _amplitude(a):
    if abs(_finite(a)) >= pi:
        raise ValueError("Libration requires an amplitude strictly between −π and π")
    return abs(a)


def _acceleration(angle, length, gravity):
    ratio = gravity / length
    s = -sin(angle)
    return s * ratio if isfinite(ratio) else s * gravity / length


def pendulum_acceleration(angle, length, gravity):
    """Angular acceleration in rad/s²."""
    _check(length, gravity)
    return _finite(_acceleration(_finite(angle), length, gravity))


def specific_energy(state, length, gravity):
    """Energy per mass in J/kg, with zero potential at the bottom."""
    _check(length, gravity)
    angle, rate = map(_finite, state)
    speed = length * rate
    u = sin(angle / 2) * sqrt(gravity) * sqrt(length)
    return _finite(speed * (speed / 2) + 2 * u * u)


def _advance(state, h, acceleration):
    q, v1 = state
    a1 = acceleration(q)
    v2 = v1 + h / 2 * a1
    a2 = acceleration(q + h / 2 * v1)
    v3 = v1 + h / 2 * a2
    a3 = acceleration(q + h / 2 * v2)
    v4 = v1 + h * a3
    a4 = acceleration(q + h * v3)
    return [_finite(q + h / 6 * (v1 + 2 * v2 + 2 * v3 + v4)),
            _finite(v1 + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4))]


def pendulum_step(state, dt, length, gravity):
    """One classical RK4 step, leaving the angle unwrapped."""
    _check(length, gravity)
    angle, rate = map(_finite, state)
    h = _finite(dt)
    if h == 0:
        return [angle, rate]
    return _advance([angle, rate], h, lambda q: _acceleration(q, length, gravity))


def _scale(length, gravity):
    _check(length, gravity)
    return sqrt(length) / sqrt(gravity)


def small_angle_period(length, gravity):
    """Limiting period in seconds."""
    return _finite(tau * _scale(length, gravity))


def analytical_period(amplitude, length, gravity, elliptic_k_from_complement):
    """Exact period formula using K as a function of complementary modulus."""
    a = _amplitude(amplitude)
    scale = _scale(length, gravity)
    k = _finite(elliptic_k_from_complement(cos(a / 2)))
    if k <= 0:
        raise ValueError("K must be positive")
    return _finite(4 * scale * k)


def numerical_period(amplitude, length, gravity, steps_per_period=1024):
    """Period in seconds from the first bottom crossing after release from rest."""
    a = _amplitude(amplitude)
    n = steps_per_period
    if type(n) is not int or not 16 <= n <= 2**20:
        raise ValueError("Use an integer from 16 to 1048576 steps per small-angle period")
    period = small_angle_period(length, gravity)
    if a < sqrt(float_info.epsilon):
        return period

    # Integrate displacement from release in units of time √(L/g). Expanding
    # sin(a − x) retains tiny displacements even near the upright.
    s, c = sin(a), cos(a)

    def acceleration(x):
        return s * cos(x) - c * sin(x)

    h = tau / n
    state = [0.0, 0.0]
    for i in range(8 * n):
        after = _advance(state, h, acceleration)
        if after[0] >= a:
            lo, hi = 0.0, 1.0
            for _ in range(48):
                mid = (lo + hi) / 2
                if _advance(state, mid * h, acceleration)[0] < a:
                    lo = mid
                else:
                    hi = mid
            return _finite(period * (4 * (i + hi) / n))
        state = after
    raise ArithmeticError("Failed to locate the first bottom crossing")
