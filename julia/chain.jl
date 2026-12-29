"""Equal masses with equal springs between fixed walls, in SI units. See docs/chain.md."""
module Chain

export chain_mode, chain_projection, chain_motion

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite real number"))
    Float64(x)
end

function positive(x)
    finite(x) > 0 || throw(ArgumentError("Expected a positive number"))
    Float64(x)
end

shape(n, j) = [sqrt(2/(n+1)) * sinpi(rem(i*j, 2*(n+1))/(n+1)) for i in 1:n]

"""Angular frequency (rad/s) and unit Euclidean mode shape, numbered j = 1 to n."""
function chain_mode(n, j, mass, spring)
    n isa Integer && !(n isa Bool) && j isa Integer && !(j isa Bool) && 1 <= j <= n <= 10000 ||
        throw(ArgumentError("Expected integer mode and mass counts with 1 <= j <= n <= 10000"))
    n, j = Int(n), Int(j)
    factor = 2 * sinpi(j/(2*(n+1)))
    omega = positive(factor * sqrt(positive(spring)) / sqrt(positive(mass)))
    (omega=omega, shape=shape(n, j))
end

"""Project onto all modes in increasing frequency order, with energies in joules."""
function chain_projection(x, v, mass, spring)
    x isa AbstractVector && v isa AbstractVector && length(x) == length(v) && 1 <= length(x) <= 10000 ||
        throw(ArgumentError("Expected equal length vectors of 1 to 10000 components"))
    x, v = finite.(x), finite.(v)
    root = sqrt(positive(mass))
    map(1:length(x)) do j
        omega, a = chain_mode(length(x), j, mass, spring)
        q, u = finite(sum(a .* x)), finite(sum(a .* v))
        p, r = root*u, root*omega*q
        (omega=omega, q=q, u=u, energy=finite(p/2*p + r/2*r))
    end
end

"""Propagate the initial displacements and velocities for t seconds by superposition."""
function chain_motion(x, v, t, mass, spring)
    t = finite(t)
    modes = chain_projection(x, v, mass, spring)
    t == 0 && return (x=Float64.(x), v=Float64.(v))
    positions, speeds = zeros(length(x)), zeros(length(x))
    for (j, mode) in enumerate(modes)
        omega, q, u, _ = mode
        s, c = sincos(finite(omega*t))
        a = shape(length(x), j)
        positions .+= a .* (q*c + u*(s/omega))
        speeds .+= a .* (u*c - q*(omega*s))
    end
    (x=finite.(positions), v=finite.(speeds))
end

end
