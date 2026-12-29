# Local equations for smooth scalar L(t,q,v) or H(t,q,p). See docs/mechanics.md.
module Mechanics

using LinearAlgebra
export euler_lagrange, hamiltonian_field, legendre_transform, variational_step

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) || throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function vector(x, n=length(x))
    x isa AbstractVector && n > 0 && length(x) == n ||
        throw(ArgumentError("Expected nonempty vectors of equal length"))
    finite.(x)
end

# Fourth-order centred differences in (t,q,u).
function partials(f, t, q, u)
    point = [finite(t); q; u]
    split = 1 + length(q)
    function at(offsets...)
        x = copy(point)
        for (i, h) in offsets
            x[i] = finite(x[i] + h)
        end
        finite(f(x[1], x[2:split], x[split+1:end]))
    end
    value = at()
    # Elapsed time only adds up, so its step stays put until |t| nears 2^20 and spacing matters.
    scale(i) = max(1, abs(point[i]) / (i == 1 ? 2^20 : 1))
    function gradient(i)
        h = scale(i) / 2048
        delta(s) = at((i,s)) - at((i,-s))
        finite((8 * delta(h) - delta(2h)) / (12h))
    end
    function second(i, j)
        h, k = scale(i) / 512, scale(j) / 512
        if i == j
            diff2(s) = (at((i,s)) - value) + (at((i,-s)) - value)
            return finite((16 * diff2(h) - diff2(2h)) / finite(12h*h))
        end
        mixed(s, r) = (at((i,s),(j,r)) - at((i,-s),(j,r))) -
                      (at((i,s),(j,-r)) - at((i,-s),(j,-r)))
        finite((16 * mixed(h,k) - mixed(2h,2k)) / finite(48h*k))
    end
    value, gradient, second
end

function solve(A, b)
    fac = lu(A, check=false)
    minimum(abs, diag(fac.U)) > 1e-9 * max(1, maximum(abs, A)) ||
        throw(ArgumentError("Singular or poorly scaled system"))
    finite.(fac \ b)
end

"""Solve L_vv a = L_q + Q − L_vt − L_vq v."""
function euler_lagrange(L, t, q, v, Q=nothing)
    x = vector(q)
    n = length(x)
    u = vector(v, n)
    force = Q === nothing ? zeros(n) : vector(Q, n)
    _, grad, second = partials(L, t, x, u)
    mass = [second(n+i+1,n+j+1) for i in 1:n, j in 1:n]
    rhs = [finite(grad(i+1) + force[i] - second(n+i+1,1)
                  - sum(second(n+i+1,j+1) * u[j] for j in 1:n)) for i in 1:n]
    (mass=mass, rhs=rhs, acceleration=solve(mass,rhs))
end

"""Canonical Hamiltonian vector field (H_p, −H_q)."""
function hamiltonian_field(H, t, q, p)
    x = vector(q)
    n = length(x)
    _, grad, _ = partials(H, t, x, vector(p,n))
    (q=[grad(n+i+1) for i in 1:n], p=[-grad(i+1) for i in 1:n])
end

# Solve p = L_v − s L_q at (t+s,q+s v,v), with s = 0 for the Legendre transform.
function invert(L, t, q, p, s, v)
    n = length(q)
    tol = 1e-10 * max(1, maximum(abs, p))
    for _ in 1:20
        value, first, second = partials(L, t+s, finite.(q .+ s .* v), v)
        grad = s == 0 ? zeros(n) : [first(i+1) for i in 1:n]
        residual = [finite(p[i] + s*grad[i] - first(n+i+1)) for i in 1:n]
        function jac(a, b)
            mass = second(n+a,n+b)
            s == 0 && return mass
            finite(mass + s*(second(n+a,b) - second(a,n+b)) - s*s*second(a,b))
        end
        step = solve([jac(i+1,j+1) for i in 1:n, j in 1:n], residual)
        maximum(abs, residual) <= tol && return value, v, grad
        v = finite.(v .+ step)
    end
    throw(ArgumentError("Momentum inversion did not converge"))
end

"""Local inverse of p = L_v and energy p·v − L."""
function legendre_transform(L, t, q, p, guess)
    x = vector(q)
    y = vector(p, length(x))
    value, v, _ = invert(L, finite(t), x, y, 0.0, vector(guess,length(x)))
    (v=v, energy=finite(dot(y,v) - value))
end

"""Implicit midpoint discrete Lagrangian step using a velocity guess."""
function variational_step(L, t, q, p, h, guess)
    x = vector(q)
    y, u = vector(p,length(x)), vector(guess,length(x))
    t, h = finite(t), finite(h)
    h == 0 && return (q=x, p=y)
    t + h/2 in (t,finite(t+h)) && throw(ArgumentError("Unresolvable midpoint"))
    _, v, grad = invert(L, t, x, y, h/2, u)
    (q=finite.(x .+ h .* v), p=finite.(y .+ h .* grad))
end
end
