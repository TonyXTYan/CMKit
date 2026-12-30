module Oscillations

include("pendulum.jl")
using .Pendulum: numerical_period
export coupled_motion, coupled_stability, pendulum_wave

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite real number"))
    Float64(x)
end

function positive(x)
    finite(x) > 0 || throw(ArgumentError("Expected a positive number"))
    Float64(x)
end

"""Propagate [x1,x2,v1,v2] with [mass,spring,coupling] for t seconds in SI units."""
function coupled_motion(system, state, t)
    length(system) == 3 && length(state) == 4 || throw(ArgumentError("Expected three parameters and four state values"))
    m, k, c = finite.(system)
    x1, x2, v1, v2 = finite.(state)
    t = finite(t)
    m > 0 && k > 0 && c >= 0 || throw(ArgumentError("Invalid mass or spring stiffness"))

    function mode(sign, stiffness)
        omega = sqrt(positive(stiffness/m))
        x, v = (x1 + sign*x2)/2, (v1 + sign*v2)/2
        si, co = sincos(omega*t)
        x*co + v*si/omega, v*co - x*omega*si
    end
    a, u = mode(1, k)
    b, v = mode(-1, k + 2*c)
    left, right, p, q = a+b, a-b, u+v, u-v
    energy(x, speed) = finite((m*speed*speed + k*x*x)/2)
    (state=[left, right, p, q], energy1=energy(left,p), energy2=energy(right,q),
     coupling_energy=finite(c*(right-left)*(right-left)/2))
end

"""Strict decay for stiffness [a b; c d] in s⁻² and damping 2 diag(g,h) in s⁻¹."""
function coupled_stability(a, b, c, d, g, h)
    a, d, g, h = positive.((a,d,g,h))
    b, c = finite.((b,c))
    product, upper = finite(b*c), positive(a*d)
    product == 0 && b != 0 && c != 0 && throw(ArgumentError("Coupling product underflows"))
    s, t, u, v = g >= h ? (g,h,d,a) : (h,g,a,d)
    r = t/s
    y = (v-u)/(1+r)
    if r < floatmin(Float64)
        z = 2*(y*(sqrt(t)/2)/sqrt(s))
        shift = z*sqrt(t)/sqrt(s)
        left = right = z
    else
        shift = y*r
        left, right = y, shift
    end
    k = 1.0
    if u+shift < floatmin(Float64)
        k = 2.0^54
        shift = r < floatmin(Float64) ? left*k*sqrt(t)/sqrt(s) : left*k*r
    end
    w = u*k+shift
    omega2 = positive(w/k)
    lo, mid, hi = sort([s/k,t,w])
    outer = lo*hi
    scale = left*right < 1 && min(outer,outer*mid) < floatmin(Float64) ? 2.0^54 : 1.0
    lower = -positive((left*scale*right + (lo*scale*hi)*mid*4)/scale)
    (product=product, lower=lower, upper=upper, omega2=omega2, stable=lower < product < upper)
end

"""Return consecutive cycle counts, periods (s) and tuned lengths (m)."""
function pendulum_wave(count, first_cycles, duration, amplitude, gravity)
    count isa Integer && !(count isa Bool) && 1 <= count <= 10000 &&
        first_cycles isa Integer && !(first_cycles isa Bool) && 1 <= first_cycles <= 2^53 - Int(count) ||
        throw(ArgumentError("Expected 1 to 10000 bobs and positive safe integer cycle counts"))
    finite(amplitude) != 0 || throw(ArgumentError("A stationary bob cannot complete a cycle"))
    duration = positive(duration)
    unit = numerical_period(amplitude, 1, gravity)
    map(Int(first_cycles):Int(first_cycles)+Int(count)-1) do cycles
        period = duration / cycles
        (cycles=cycles, period=period, length=positive((period/unit)^2))
    end
end

end
