"""Point particle in [−1,1]² with a central circular obstacle. SI units."""
from math import copysign, dist, hypot, inf, isfinite, log, sqrt
from sys import float_info

_TOL = 64 * float_info.epsilon


def _finite(x):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _check(state, radius):
    x, y, u, v = map(_finite, state)
    speed, q = _finite(hypot(u, v)), hypot(x, y)
    if not 0 <= _finite(radius) < 1 or speed == 0:
        raise ValueError("Invalid radius or speed")
    if abs(x) > 1 or abs(y) > 1 or q < radius * (1 - _TOL):
        raise ValueError("Position outside the table")
    if ((abs(x) == 1 and x * u > 0) or (abs(y) == 1 and y * v > 0)
            or (q <= radius and x * (u / speed) + y * (v / speed) < -_TOL * radius)):
        raise ValueError("Boundary states must point into free space")
    return speed


def _event(distance, speed, state, kind):
    time = _finite(distance / speed)
    if time <= 0:
        raise ValueError("Collision time is too small to resolve")
    return {"time": time, "state": list(map(_finite, state)), "kind": kind}


def next_collision(state, radius):
    """First positive collision time, outgoing state and kind (disc, x, y, corner)."""
    speed = _check(state, radius)
    x, y, u, v = state
    a, b = u / speed, v / speed
    dx = (copysign(1, a) - x) / a if a else inf
    dy = (copysign(1, b) - y) / b if b else inf
    wall = min(dx, dy)

    # Project the centre onto the ray. A tangent causes no impulse.
    p, offset = -x * a - y * b, y * a - x * b
    if p > 0 and abs(offset) < radius * (1 - _TOL):
        z = offset / radius
        c, q = sqrt((1 - z) * (1 + z)), hypot(x, y)
        distance = (q - radius) * ((q + radius) / (p + radius * c))
        if distance < wall:
            nx, ny = -c * a - z * b, -c * b + z * a
            outgoing = [radius * nx, radius * ny, speed * (a + 2*c*nx), speed * (b + 2*c*ny)]
            return _event(distance, speed, outgoing, "disc")

    corner = abs(dx - dy) <= _TOL * max(1, wall)
    hx, hy = dx == wall or corner, dy == wall or corner
    outgoing = [copysign(1, a) if hx else x + wall * a,
                copysign(1, b) if hy else y + wall * b, -u if hx else u, -v if hy else v]
    return _event(wall, speed, outgoing, "corner" if corner else "x" if hx else "y")


def billiard_at(state, time, radius):
    """State after a non-negative time, including impacts at the endpoint."""
    _check(state, radius)
    time = _finite(time)
    if time < 0:
        raise ValueError("Time must be non-negative")
    count = 0
    while time > 0:
        hit = next_collision(state, radius)
        h = hit["time"]
        if time < h * (1 - _TOL):
            x, y, u, v = state
            return [x + time * u, y + time * v, u, v]
        if count >= 100000 or time - h == time:
            raise ValueError("Reduce the time interval")
        state = hit["state"]
        time -= h
        count += 1
    return list(state)


def billiard_sensitivity(state, nearby, time, radius):
    """Finite-time log separation growth in s⁻¹ at equal physical times."""
    _check(state, radius)
    _check(nearby, radius)
    initial = _finite(dist(state, nearby))
    if initial == 0 or _finite(time) <= 0:
        raise ValueError("Need distinct states and positive time")
    final = dist(billiard_at(state, time, radius), billiard_at(nearby, time, radius))
    return _finite((log(final) - log(initial)) / time)
