# Planar Newtonian relative motion. State [x, y, vx, vy] in m and m/s,
# mu = G(m1 + m2) in m³/s². See docs/orbit.md.
module Orbit

export circular_speed, escape_speed, orbit_invariants, orbit_step

function finite(value)
    value isa Real && !(value isa Bool) && isfinite(Float64(value)) ||
        throw(ArgumentError("Expected a finite real number"))
    return Float64(value)
end

function positive(value)
    finite(value) > 0 || throw(ArgumentError("Expected a positive number"))
    return Float64(value)
end

function checked(state)
    (state isa AbstractVector || state isa Tuple) && length(state) == 4 ||
        throw(ArgumentError("Expected [x, y, vx, vy]"))
    x, y, vx, vy = map(finite, state)
    return x, y, vx, vy, positive(hypot(x, y))
end

circular_speed(radius, mu) = positive(sqrt(positive(mu)) / sqrt(positive(radius)))
escape_speed(radius, mu) = finite(sqrt(2.0) * circular_speed(radius, mu))

"""Return specific energy, signed specific angular momentum, eccentricity and orbit type."""
function orbit_invariants(state, mu)
    mu = positive(mu)
    x, y, vx, vy, r = checked(state)
    binding = positive(mu / r)
    energy = finite(vx / 2 * vx + vy / 2 * vy - binding)
    h = finite(x * vy - y * vx)
    # The eccentricity vector avoids loss of precision near a circle.
    e = finite(hypot(vy * (h / mu) - x / r, -vx * (h / mu) - y / r))
    tol = 64 * eps(Float64)
    kind = if h == 0
        "radial"
    elseif e <= tol
        "circular"
    elseif abs(energy) <= tol * binding
        "parabolic"
    else
        energy < 0 ? "elliptic" : "hyperbolic"
    end
    return (energy=energy, angular_momentum=h, eccentricity=e, kind=kind)
end

"""Take one velocity Verlet step of dt seconds and return a new state."""
function orbit_step(state, dt, mu)
    mu = positive(mu)
    dt = finite(dt)
    x, y, vx, vy, r = checked(state)
    dt == 0 && return [x, y, vx, vy]
    kick = dt / 2 * positive(mu / r / r)
    u, v = vx - kick * (x / r), vy - kick * (y / r)
    X, Y = x + dt * u, y + dt * v
    R = positive(hypot(X, Y))
    if x * vy == y * vx && (x / r) * X + (y / r) * Y <= 0
        throw(ArgumentError("A radial step crosses the origin"))
    end
    final_kick = dt / 2 * positive(mu / R / R)
    return [X, Y, finite(u - final_kick * (X / R)), finite(v - final_kick * (Y / R))]
end

end
