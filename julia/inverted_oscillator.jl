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
    b = finite(rate < 1 ? max_force / (2 * rate) / rate : max_force / rate / rate / 2)
    b > 0 || throw(ArgumentError("Force bound underflowed"))
    g, d = finite((x + v/rate)/2), finite((x - v/rate)/2)
    a = abs(g)
    status = a < b ? :recoverable : a == b ? :boundary : :escaping
    # Avoid losing a/b before scaling by 1/rate.
    capture = a >= b ? Inf : a/b < 1e-16 ? finite(a / (b * rate)) :
        finite((a <= b/2 ? -log1p(-a/b) : log(b/(b-a))) / rate)
    a > 0 && capture == 0 && throw(ArgumentError("Capture time underflowed"))
    force = t >= capture ? 0.0 : sign(g)*max_force
    if t > 0
        target = sign(g)*b
        pulse = min(t, capture)
        u = rate * pulse
        if u < 1e-8
            # Keep the physical impulse even if rate * pulse underflows.
            free = rate > 1 ? (rate*u)*x : pulse > 1 ? (rate*x)*u : (rate*x)*rate*pulse
            impulse = free - sign(g)*max_force*pulse
            x = finite(x + pulse*(v + impulse/2))
            if t >= capture
                x *= exp(-rate * (t-capture))
                v, g = finite(-rate*x), 0.0
            else
                v = finite(v + impulse)
                g = finite(u < 1e-16 && a != b ? g - (target*rate)*t : g + (g-target)*expm1(u))
            end
        else
            d = d * exp(-u) - target * expm1(-u)
            if t >= capture
                g = 0.0
                d *= exp(-rate * (t-capture))
            elseif a != b
                g = finite(g + (g-target) * expm1(u))
            end
            x, v = finite(g+d), finite(rate*(g-d))
        end
    end
    (status=status, bound=b, capture_time=capture, x=x, v=v, growing=g, force=force)
end

end
