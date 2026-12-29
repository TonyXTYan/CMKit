"""Pair force on i for dr = q[j,:] - q[i,:]. See docs/forces.md."""
module Forces
export gravity, coulomb, spring, lennard_jones, morse, uniform_force, drag, lorentz

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) || throw(ArgumentError("Expected a finite number"))
    Float64(x)
end
positive(x) = finite(x) > 0 ? Float64(x) : throw(ArgumentError("Expected a positive number"))
nonnegative(x) = finite(x) >= 0 ? Float64(x) : throw(ArgumentError("Expected a non-negative number"))
function vector(x)
    x isa AbstractVector && !isempty(x) || throw(ArgumentError("Expected a non-empty vector"))
    finite.(x)
end
magnitude(x) = finite(foldl(hypot, x; init=0.0))

function radial(x, r, slope, energy)
    finite(slope)
    r == 0 && slope != 0 && throw(ArgumentError("Undefined force direction at coincidence"))
    force = r == 0 ? zeros(length(x)) : finite.((x ./ r) .* slope)
    (force=force, energy=finite(energy))
end

function gravity(dr, G, mi, mj, eps=0)
    x = vector(dr)
    r = positive(hypot(magnitude(x), nonnegative(eps)))
    energy = -(positive(G)/r) * positive(mi) * positive(mj)
    radial(x, r, -energy/r, energy)
end

function coulomb(dr, k, qi, qj)
    x = vector(dr)
    r = positive(magnitude(x))
    energy = positive(k)*finite(qi)*finite(qj)/r
    radial(x, r, -energy/r, energy)
end

function spring(dr, k, rest=0, cubic=0)
    x = vector(dr)
    r = magnitude(x)
    d = r - nonnegative(rest)
    extra = nonnegative(cubic)*d*d
    k = positive(k)
    radial(x, r, (k+extra)*d, (k/2+extra/4)*d*d)
end

function lennard_jones(dr, epsilon, sigma)
    x = vector(dr)
    r = positive(magnitude(x))
    z = (positive(sigma)/r)^6
    c = 4*positive(epsilon)*z
    radial(x, r, 6*c*(1-2*z)/r, c*(z-1))
end

function morse(dr, depth, width, rest)
    x = vector(dr)
    r = positive(magnitude(x))
    width = positive(width)
    z = exp(-width*(r-positive(rest)))
    c = positive(depth)*z
    radial(x, r, 2*width*c*(1-z), c*(z-2))
end

uniform_force(mass, acceleration) = finite.(positive(mass) .* vector(acceleration))
function drag(v, linear, quadratic=0)
    x = vector(v)
    c = -nonnegative(linear) - nonnegative(quadratic)*magnitude(x)
    finite.(c .* x)
end

function lorentz(v, charge, electric, magnetic)
    v, e, h = vector(v), vector(electric), vector(magnetic)
    length(v) == length(e) == length(h) == 3 || throw(ArgumentError("Expected three-dimensional vectors"))
    a, b, c = v
    x, y, z = e
    u, w, s = h
    finite.(finite(charge) .* [x+b*s-c*w, y+c*u-a*s, z+a*w-b*u])
end
end
