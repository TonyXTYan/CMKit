# Fixed pivot, state [angle from vertically down, angular velocity]. SI units, radians.
module Pendulum

export pendulum_acceleration, specific_energy, pendulum_step,
       small_angle_period, analytical_period, numerical_period

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function system(l, g)
    len, gravity = finite(l), finite(g)
    len > 0 && gravity > 0 || throw(ArgumentError("Length and gravity must be positive"))
    len, gravity
end

function checked(state)
    state isa AbstractVector && length(state) == 2 ||
        throw(ArgumentError("Expected an angle and angular velocity"))
    finite(state[1]), finite(state[2])
end

function release(amplitude)
    a = abs(finite(amplitude))
    a < Float64(π) || throw(ArgumentError("Libration requires an amplitude strictly between −π and π"))
    a
end

function acceleration(angle, l, g)
    ratio = g / l
    s = -sin(angle)
    isfinite(ratio) ? s * ratio : s * g / l
end

"""Angular acceleration in rad/s²."""
function pendulum_acceleration(angle, len, gravity)
    l, g = system(len, gravity)
    finite(acceleration(finite(angle), l, g))
end

"""Energy per mass in J/kg, with zero potential at the bottom."""
function specific_energy(state, len, gravity)
    l, g = system(len, gravity)
    angle, rate = checked(state)
    speed = l * rate
    u = sin(angle / 2) * sqrt(g) * sqrt(l)
    finite(speed * (speed / 2) + 2 * u * u)
end

function advance((q, v1), h, accel)
    a1 = accel(q)
    v2 = v1 + h / 2 * a1
    a2 = accel(q + h / 2 * v1)
    v3 = v1 + h / 2 * a2
    a3 = accel(q + h / 2 * v2)
    v4 = v1 + h * a3
    a4 = accel(q + h * v3)
    finite(q + h / 6 * (v1 + 2 * v2 + 2 * v3 + v4)),
    finite(v1 + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4))
end

"""One classical RK4 step, leaving the angle unwrapped."""
function pendulum_step(state, dt, len, gravity)
    l, g = system(len, gravity)
    x, h = checked(state), finite(dt)
    h == 0 && return collect(x)
    collect(advance(x, h, q -> acceleration(q, l, g)))
end

function scale(len, gravity)
    l, g = system(len, gravity)
    sqrt(l) / sqrt(g)
end

"""Limiting period in seconds."""
small_angle_period(len, gravity) = finite(2π * scale(len, gravity))

"""Exact period formula using K as a function of complementary modulus."""
function analytical_period(amplitude, len, gravity, elliptic_k_from_complement)
    a = release(amplitude)
    unit = scale(len, gravity)
    k = finite(elliptic_k_from_complement(cos(a / 2)))
    k > 0 || throw(ArgumentError("K must be positive"))
    finite(4 * unit * k)
end

"""Period in seconds from the first bottom crossing after release from rest."""
function numerical_period(amplitude, len, gravity, steps_per_period=1024)
    a = release(amplitude)
    steps_per_period isa Integer && 16 <= steps_per_period <= 2^20 ||
        throw(ArgumentError("Use an integer from 16 to 1048576 steps per small-angle period"))
    n = Int(steps_per_period)
    period = small_angle_period(len, gravity)
    a < sqrt(eps(Float64)) && return period

    # Displacement from release in time units √(L/g). Expanding sin(a − x)
    # retains tiny initial displacements even near the upright.
    s, c = sincos(a)
    accel(x) = s * cos(x) - c * sin(x)
    h = 2π / n
    state = (0.0, 0.0)
    for i in 0:(8n - 1)
        after = advance(state, h, accel)
        if after[1] >= a
            lo, hi = 0.0, 1.0
            for _ in 1:48
                mid = (lo + hi) / 2
                if advance(state, mid * h, accel)[1] < a
                    lo = mid
                else
                    hi = mid
                end
            end
            return finite(period * (4 * (i + hi) / n))
        end
        state = after
    end
    error("Failed to locate the first bottom crossing")
end

end
