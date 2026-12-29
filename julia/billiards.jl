# Point particle in [−1,1]² with a central circular obstacle. SI units.
module Billiards

export next_collision, billiard_at, billiard_sensitivity
const TOL = 64eps(Float64)

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function check(state, radius)
    state isa AbstractVector && length(state) == 4 ||
        throw(ArgumentError("Expected [x, y, vx, vy]"))
    x, y, u, v = finite.(state)
    r = finite(radius)
    speed, q = finite(hypot(u, v)), hypot(x, y)
    0 <= r < 1 && speed > 0 || throw(ArgumentError("Invalid radius or speed"))
    abs(x) <= 1 && abs(y) <= 1 && q >= r * (1 - TOL) ||
        throw(ArgumentError("Position outside the table"))
    if (abs(x) == 1 && x * u > 0) || (abs(y) == 1 && y * v > 0) ||
       (q <= r && x * (u / speed) + y * (v / speed) < -TOL * r)
        throw(ArgumentError("Boundary states must point into free space"))
    end
    speed
end

function event(distance, speed, state, kind)
    time = finite(distance / speed)
    time > 0 || throw(ArgumentError("Collision time is too small to resolve"))
    (time=time, state=finite.(state), kind=kind)
end

"""First positive collision time, outgoing state and kind (disc, x, y, corner)."""
function next_collision(state, radius)
    speed = check(state, radius)
    x, y, u, v = Float64.(state)
    r = Float64(radius)
    a, b = u / speed, v / speed
    dx = a == 0 ? Inf : (sign(a) - x) / a
    dy = b == 0 ? Inf : (sign(b) - y) / b
    wall = min(dx, dy)
    # Project the centre onto the ray. A tangent causes no impulse.
    p, offset = -x * a - y * b, y * a - x * b
    if p > 0 && abs(offset) < r * (1 - TOL)
        z = offset / r
        c, q = sqrt((1 - z) * (1 + z)), hypot(x, y)
        distance = (q - r) * ((q + r) / (p + r * c))
        if distance < wall
            nx, ny = -c * a - z * b, -c * b + z * a
            outgoing = [r * nx, r * ny, speed * (a + 2c * nx), speed * (b + 2c * ny)]
            return event(distance, speed, outgoing, "disc")
        end
    end
    corner = abs(dx - dy) <= TOL * max(1, wall)
    hx, hy = dx == wall || corner, dy == wall || corner
    outgoing = [hx ? sign(a) : x + wall * a, hy ? sign(b) : y + wall * b,
                hx ? -u : u, hy ? -v : v]
    event(wall, speed, outgoing, corner ? "corner" : hx ? "x" : "y")
end

"""State after a non-negative time, including impacts at the endpoint."""
function billiard_at(state, time, radius)
    check(state, radius)
    t, z = finite(time), Float64.(state)
    t >= 0 || throw(ArgumentError("Time must be non-negative"))
    count = 0
    while t > 0
        hit = next_collision(z, radius)
        if t < hit.time * (1 - TOL)
            x, y, u, v = z
            return [x + t * u, y + t * v, u, v]
        end
        count < 100000 && t - hit.time != t || throw(ArgumentError("Reduce the time interval"))
        z = hit.state
        t -= hit.time
        count += 1
    end
    z
end

"""Finite-time log separation growth in s⁻¹ at equal physical times."""
function billiard_sensitivity(state, nearby, time, radius)
    check(state, radius)
    check(nearby, radius)
    distance(x, y) = finite(hypot(hypot(x[1] - y[1], x[2] - y[2]), hypot(x[3] - y[3], x[4] - y[4])))
    initial = distance(Float64.(state), Float64.(nearby))
    t = finite(time)
    initial > 0 && t > 0 || throw(ArgumentError("Need distinct states and positive time"))
    final = distance(billiard_at(state, t, radius), billiard_at(nearby, t, radius))
    finite((log(final) - log(initial)) / t)
end
end
