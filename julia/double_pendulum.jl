# Two point masses on massless rods. Both angles are measured from vertically down.
# State [θ1, θ2, ω1, ω2] in rad and rad/s, parameters [m1, m2, L1, L2, g] in SI.
module DoublePendulum

export double_pendulum_derivative, double_pendulum_step,
       double_pendulum_energy, double_pendulum_sensitivity

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite real number"))
    Float64(x)
end

function checked(state, params)
    state isa AbstractVector && params isa AbstractVector && length(state) == 4 && length(params) == 5 ||
        throw(ArgumentError("Expected four state components and five parameters"))
    p = finite.(params)
    all(x -> x > 0, p) || throw(ArgumentError("Masses, lengths and gravity must be positive"))
    finite.(state), p
end

"""Return [ω1, ω2, α1, α2] from the equations in docs/double-pendulum.md."""
function double_pendulum_derivative(state, params)
    (a, b, w1, w2), (m1, m2, l1, l2, g) = checked(state, params)
    s, c = sincos(a - b)
    u = (-m1 * g * sin(a) - m2 * s * (g * cos(b) + l2 * w2 * w2 + c * l1 * w1 * w1)) /
        (m1 + m2 * s * s)
    v = -g * sin(b) + l1 * w1 * w1 * s - c * u
    [w1, w2, finite(u / l1), finite(v / l2)]
end

"""One classical RK4 step of dt seconds, keeping the angles unwrapped."""
function double_pendulum_step(state, dt, params)
    h = finite(dt)
    k1 = double_pendulum_derivative(state, params)
    k2 = double_pendulum_derivative(state .+ h / 2 .* k1, params)
    k3 = double_pendulum_derivative(state .+ h / 2 .* k2, params)
    k4 = double_pendulum_derivative(state .+ h .* k3, params)
    finite.(state .+ h / 6 .* (k1 .+ 2 .* k2 .+ 2 .* k3 .+ k4))
end

"""Total energy in joules with zero potential at the lowest configuration."""
function double_pendulum_energy(state, params)
    (a, b, w1, w2), (m1, m2, l1, l2, g) = checked(state, params)
    v1, v2 = l1 * w1, l2 * w2
    speed2 = hypot(v1 + v2 * cos(a - b), v2 * sin(a - b))
    kinetic = (m1 * v1 * v1 + m2 * speed2 * speed2) / 2
    potential = 2 * g * ((m1 + m2) * l1 * sin(a / 2)^2 + m2 * l2 * sin(b / 2)^2)
    finite(kinetic + potential)
end

"""Natural log growth rate of a finite perturbation in s⁻¹."""
function double_pendulum_sensitivity(state, nearby, dt, steps, params)
    x, p = checked(state, params)
    y, _ = checked(nearby, params)
    h = finite(dt)
    h > 0 && steps isa Integer && !(steps isa Bool) && steps > 0 ||
        throw(ArgumentError("Expected positive dt and a positive integer step count"))
    duration = finite(h * steps)
    _, _, l1, l2, g = p
    distance(x, y) = finite(hypot(
        hypot(rem(x[1] - y[1], 2π, RoundNearest), rem(x[2] - y[2], 2π, RoundNearest)),
        hypot(sqrt(l1 / g) * (x[3] - y[3]), sqrt(l2 / g) * (x[4] - y[4])),
    ))
    initial = distance(x, y)
    initial > 0 || throw(ArgumentError("The initial states must be distinct modulo full turns"))
    for _ in 1:steps
        x = double_pendulum_step(x, h, p)
        y = double_pendulum_step(y, h, p)
    end
    finite((log(distance(x, y)) - log(initial)) / duration)
end

end
