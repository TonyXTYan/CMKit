# Point masses in any Euclidean dimension. See docs/nbody.md for contracts and units.
module NBody

export pair_forces, nbody_derivative, nbody_rk4, nbody_verlet, nbody_totals

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function matrix(rows, shape)
    rows isa AbstractMatrix && size(rows) == shape && all(>(0), shape) ||
        throw(ArgumentError("Expected a nonempty matrix with one row per body"))
    finite.(rows)
end

function system(m, q, v)
    positions = matrix(q, size(q))
    m isa AbstractVector && length(m) == size(q, 1) && all(x -> finite(x) > 0, m) ||
        throw(ArgumentError("Expected one positive finite mass per body"))
    Float64.(m), positions, matrix(v, size(q))
end

"""Sum equal and opposite forces. pair(i,j,dr,dv) returns the force on i,
where dr = q[j,:] − q[i,:] and dv = v[j,:] − v[i,:] or nothing."""
function pair_forces(q, v, pair, edges=nothing)
    positions = matrix(q, size(q))
    velocities = v === nothing ? nothing : matrix(v, size(q))
    n, d = size(positions)
    total = zeros(n, d)
    function add_pair(i, j)
        difference(x) = finite.(x[j, :] .- x[i, :])
        f = pair(i, j, difference(positions), velocities === nothing ? nothing : difference(velocities))
        f isa AbstractVector && length(f) == d ||
            throw(ArgumentError("Pair force dimension differs from the state"))
        for k in 1:d
            x = finite(f[k])
            total[i,k] = finite(total[i,k] + x)
            total[j,k] = finite(total[j,k] - x)
        end
    end
    if edges === nothing
        for i in 1:n, j in i+1:n
            add_pair(i, j)
        end
    else
        seen = Set{Tuple{Int,Int}}()
        for edge in edges
            length(edge) == 2 && all(x -> x isa Integer && !(x isa Bool) && 1 <= x <= n, edge) ||
                throw(ArgumentError("Expected two body indices"))
            i, j = Int.(edge)
            key = minmax(i, j)
            i != j && !(key in seen) || throw(ArgumentError("Self-pair or repeated undirected edge"))
            push!(seen, key)
            add_pair(i, j)
        end
    end
    total
end

acceleration(m, f, shape) = finite.(matrix(f, shape) ./ m)

function derivative(m, q, v, t, force)
    f = force(finite(t), copy(q), copy(v))
    (q=v, v=acceleration(m, f, size(q)))
end

"""Return (q=dq/dt, v=dv/dt) for a general force(t,q,v)."""
function nbody_derivative(m, q, v, t, force)
    masses, x, u = system(m, q, v)
    derivative(masses, x, u, t, force)
end

"""Classical fourth-order Runge–Kutta for a general force(t,q,v)."""
function nbody_rk4(m, q, v, t, dt, force)
    masses, x, u = system(m, q, v)
    time, h = finite(t), finite(dt)
    h == 0 && return (q=x, v=u)
    mid, last = time + h/2, finite(time + h)
    mid != time && mid != last || throw(ArgumentError("Time step is too small to resolve its midpoint"))
    stage(k, s) = derivative(masses, finite.(x .+ s .* k.q), finite.(u .+ s .* k.v), time+s, force)
    a = derivative(masses, x, u, time, force)
    b = stage(a, h/2)
    c = stage(b, h/2)
    d = stage(c, h)
    advance(z, k1, k2, k3, k4) = finite.(z .+ h .* (k1 ./ 6 .+ k2 ./ 3 .+ k3 ./ 3 .+ k4 ./ 6))
    (q=advance(x, a.q, b.q, c.q, d.q), v=advance(u, a.v, b.v, c.v, d.v))
end

"""Velocity Verlet for position-only force(q), evaluated before and after the drift."""
function nbody_verlet(m, q, v, dt, force)
    masses, x, u = system(m, q, v)
    h = finite(dt)
    h == 0 && return (q=x, v=u)
    accel(z) = acceleration(masses, force(copy(z)), size(x))
    mid = finite.(u .+ h/2 .* accel(x))
    next = finite.(x .+ h .* mid)
    (q=next, v=finite.(mid .+ h/2 .* accel(next)))
end

"""Kinetic energy, centre of mass, momentum and angular momentum about the origin."""
function nbody_totals(m, q, v)
    masses, x, u = system(m, q, v)
    weights = masses ./ maximum(masses)
    p = finite.(masses .* u)
    kinetic = finite(sum(p .* (u ./ 2)))
    centre = finite.(vec(sum(x .* (weights ./ sum(weights)), dims=1)))
    momentum = finite.(vec(sum(p, dims=1)))
    d = size(q, 2)
    angular = zeros(d, d)
    for a in 1:d, b in a+1:d
        angular[a,b] = finite(sum(x[:,a] .* p[:,b] .- x[:,b] .* p[:,a]))
        angular[b,a] = -angular[a,b]
    end
    (kinetic=kinetic, centre=centre, momentum=momentum, angular=angular)
end
end
