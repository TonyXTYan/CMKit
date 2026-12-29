"""Frictionless beads at rest at (0, 0). Metres right and down, seconds, m/s²."""
module Brachistochrone
export brachistochrone_race

# (a − sin a)/a³ retains small displacements via a series at the cusp.
function horizontal(a)
    z = a*a
    a >= 0.25 && return (a - sin(a))/(a*z)
    1/6 - z*(1/120 - z*(1/5040 - z*(1/362880 - z*(1/39916800 - z/6227020800))))
end

sine_ratio(x) = x == 0 ? 1.0 : sin(x)/x

# Bisect the end angle or its distance from 2π, whichever is smaller.
function endpoint(x, y)
    steep = x/y <= π/2
    ratio = steep ? x/y : sqrt(y)/sqrt(x)
    lo, hi = 0.0, min(Float64(π), (steep ? 3 : 6)*ratio)
    for _ in 1:56
        a = (lo + hi)/2
        value = steep ? 2*a*horizontal(a)/sine_ratio(a/2)^2 : sin(a/2)/sqrt(π - (a - sin(a))/2)
        if value < ratio
            lo = a
        else
            hi = a
        end
    end
    angle = steep ? hi : 2π - hi
    # R angle² = scale / norm avoids forming a large radius.
    norm = steep ? sine_ratio(angle/2)^2 / 2 : angle*horizontal(angle)
    angle, hi, steep ? y : x, norm
end

"""Arrival times and positions on a cycloid and its chord, held at arrival."""
function brachistochrone_race(run, drop, gravity, elapsed)
    values = (run, drop, gravity, elapsed)
    all(x -> x isa Real && !(x isa Bool) && isfinite(Float64(x)), values) ||
        throw(ArgumentError("Expected finite real inputs"))
    x, y, g, t = Float64.(values)
    x >= 0 && y > 0 && g > 0 && t >= 0 ||
        throw(ArgumentError("Expected non-negative run and time, positive drop and gravity"))
    m = max(x, y)
    ts = sqrt(m)/sqrt(g) * (sqrt(m)/sqrt(y)) * (sqrt(2)*hypot(x/m, y/m))
    isfinite(ts) || throw(ArgumentError("Arrival time exceeds the numerical range"))
    v = t >= ts ? 1.0 : t/ts
    straight = [x*v*v, y*v*v]
    result(tc, point) = (cycloid_time=tc, straight_time=ts, cycloid=point, straight=straight)
    x == 0 && return result(ts, copy(straight))

    angle, tail, scale, norm = endpoint(x, y)
    tc = sqrt(scale)/sqrt(norm)/sqrt(g)
    t >= tc && return result(tc, [x, y])
    u = t/tc
    a = u*angle
    px = x*u*u*u * (horizontal(a)/horizontal(angle))
    s = a <= π ? u*sine_ratio(a/2) : 2*sin((tail + angle*((tc-t)/tc))/2)/angle
    result(tc, [min(x, px), scale*s*s/(2*norm)])
end

end
