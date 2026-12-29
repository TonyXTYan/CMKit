"""Two point masses on massless rods. See docs/double-pendulum.md.

State [θ1, θ2, ω1, ω2], both angles from vertically down. SI parameters
[m1, m2, L1, L2, g]. Angles in radians, angular velocities in rad/s.
"""
from math import cos, hypot, isfinite, log, remainder, sin, sqrt, tau


def _finite(x):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not isfinite(x):
        raise ValueError("Expected a finite real number")
    return float(x)


def _check(state, params):
    if len(state) != 4 or len(params) != 5:
        raise ValueError("Expected four state components and five parameters")
    for x in state:
        _finite(x)
    if any(_finite(x) <= 0 for x in params):
        raise ValueError("Masses, lengths and gravity must be positive")


def double_pendulum_derivative(state, params):
    """Return [ω1, ω2, α1, α2] from the coupled equations of motion."""
    _check(state, params)
    a, b, w1, w2 = state
    m1, m2, l1, l2, g = params
    s, c = sin(a - b), cos(a - b)
    u = (-m1 * g * sin(a) - m2 * s * (g * cos(b) + l2 * w2 * w2 + c * l1 * w1 * w1)) / (
        m1 + m2 * s * s
    )
    v = -g * sin(b) + l1 * w1 * w1 * s - c * u
    return [w1, w2, _finite(u / l1), _finite(v / l2)]


def double_pendulum_step(state, dt, params):
    """One classical RK4 step of dt seconds, keeping the angles unwrapped."""
    dt = _finite(dt)

    def shift(k, h):
        return [x + h * dx for x, dx in zip(state, k)]

    k1 = double_pendulum_derivative(state, params)
    k2 = double_pendulum_derivative(shift(k1, dt / 2), params)
    k3 = double_pendulum_derivative(shift(k2, dt / 2), params)
    k4 = double_pendulum_derivative(shift(k3, dt), params)
    return [_finite(x + dt / 6 * (a + 2 * b + 2 * c + d))
            for x, a, b, c, d in zip(state, k1, k2, k3, k4)]


def double_pendulum_energy(state, params):
    """Total energy in joules with zero potential at the lowest configuration."""
    _check(state, params)
    a, b, w1, w2 = state
    m1, m2, l1, l2, g = params
    v1, v2 = l1 * w1, l2 * w2
    speed2 = hypot(v1 + v2 * cos(a - b), v2 * sin(a - b))
    kinetic = (m1 * v1 * v1 + m2 * speed2 * speed2) / 2
    potential = 2 * g * ((m1 + m2) * l1 * sin(a / 2) ** 2 + m2 * l2 * sin(b / 2) ** 2)
    return _finite(kinetic + potential)


def double_pendulum_sensitivity(state, nearby, dt, steps, params):
    """Natural log growth rate of a finite perturbation in s⁻¹."""
    _check(state, params)
    _check(nearby, params)
    dt = _finite(dt)
    if dt <= 0 or type(steps) is not int or steps <= 0:
        raise ValueError("Expected positive dt and a positive integer step count")
    duration = _finite(dt * steps)
    _, _, l1, l2, g = params

    def distance():
        return _finite(hypot(
            remainder(state[0] - nearby[0], tau), remainder(state[1] - nearby[1], tau),
            sqrt(l1 / g) * (state[2] - nearby[2]), sqrt(l2 / g) * (state[3] - nearby[3]),
        ))

    initial = distance()
    if initial == 0:
        raise ValueError("The initial states must be distinct modulo full turns")
    for _ in range(steps):
        state = double_pendulum_step(state, dt, params)
        nearby = double_pendulum_step(nearby, dt, params)
    return _finite((log(distance()) - log(initial)) / duration)
