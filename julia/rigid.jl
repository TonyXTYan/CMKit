"""Body angular velocity, scalar-first body-to-world quaternion, and Boris steps."""
module Rigid
using LinearAlgebra: cross, dot, norm
export rigid_derivative, rigid_step, rigid_invariants, boris_step

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) || throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function vector(x, n=3)
    x isa AbstractVector && length(x) == n || throw(ArgumentError("Incorrect vector length"))
    finite.(x)
end

function checked(state, inertia, normalise)
    s, moments = vector(state, 7), vector(inertia)
    minimum(moments) > 0 || throw(ArgumentError("Expected positive principal moments"))
    magnitude = finite(norm(s[4:7]))
    magnitude > 0 || throw(ArgumentError("Expected a nonzero quaternion"))
    if normalise
        s[4:7] ./= magnitude
    end
    s, moments
end

function derivative(s, moments, torque)
    w, a, u = s[1:3], s[4], s[5:7]
    dw = (torque - cross(w, moments .* w)) ./ moments
    finite.([dw; -dot(u,w)/2; (a*w + cross(u,w))/2])
end

function rigid_derivative(state, inertia, torque=zeros(3))
    s, moments = checked(state, inertia, false)
    derivative(s, moments, vector(torque))
end

function rigid_step(state, dt, inertia, torque=zeros(3))
    s, moments = checked(state, inertia, true)
    dt, torque = finite(dt), vector(torque)
    dt == 0 && return s
    f(z) = derivative(z, moments, torque)
    a = f(s)
    b = f(s + dt/2*a)
    c = f(s + dt/2*b)
    d = f(s + dt*c)
    first(checked(s + dt*(a/6 + b/3 + c/3 + d/6), moments, true))
end

function rigid_invariants(state, inertia)
    s, moments = checked(state, inertia, true)
    w, a, u = s[1:3], s[4], s[5:7]
    body = moments .* w
    world = body + 2*cross(u, cross(u,body) + a*body)
    (energy=finite(dot(w,body)/2), angular_momentum=finite.(world))
end

function boris_step(x, v, dt, charge_to_mass, electric, magnetic)
    x, v, e, b = vector(x), vector(v), vector(electric), vector(magnetic)
    dt = finite(dt)
    a = finite(dt/2 * finite(charge_to_mass))
    t = a*b
    s = (2/finite(1+dot(t,t)))*t
    minus = v + a*e
    prime = minus + cross(minus,t)
    after = finite.(minus + cross(prime,s) + a*e)
    (x=finite.(x + dt/2*v + dt/2*after), v=after)
end
end
