module InvertedOscillator
export inverted_oscillator

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) ||
        throw(ArgumentError("Expected a finite real number"))
    Float64(x)
end

"""Unit mass in SI units. Sample x″ = rate² x − F under fastest opposition then release."""
function inverted_oscillator(x, v, rate, max_force, t)
    x, v, rate, max_force, t = map(finite, (x, v, rate, max_force, t))
    rate > 0 && max_force > 0 && t >= 0 ||
        throw(ArgumentError("Expected positive rate and force limit and non-negative time"))
    b = finite(max_force / rate / rate / 2)
    b > 0 || throw(ArgumentError("Force bound underflowed"))
    g, d = finite((x + v/rate)/2), finite((x - v/rate)/2)
    a = abs(g)
    status = a < b ? :recoverable : a == b ? :boundary : :escaping
    capture = a < b ? finite((a <= b/2 ? -log1p(-a/b) : log(b/(b-a))) / rate) : Inf
    force = t >= capture ? 0.0 : sign(g)*max_force
    if t > 0
        target = sign(g)*b
        u = rate * min(t, capture)
        d = d * exp(-u) - target * expm1(-u)
        if t >= capture
            g = 0.0
            d *= exp(-rate * (t-capture))
        elseif a != b
            g = finite(g + (g-target) * expm1(u))
        end
        x, v = finite(g+d), finite(rate*(g-d))
    end
    (status=status, bound=b, capture_time=capture, x=x, v=v, growing=g, force=force)
end

end
