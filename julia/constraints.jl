# Fixed distances in Cartesian coordinates. See docs/constraints.md.
module Constraints

using LinearAlgebra
export shake, rattle

function finite(x)
    x isa Real && !(x isa Bool) && isfinite(Float64(x)) || throw(ArgumentError("Expected a finite number"))
    Float64(x)
end

function rows(x, n, d)
    x isa AbstractMatrix && size(x) == (n,d) && n > 0 && d > 0 ||
        throw(ArgumentError("Expected a nonempty matrix of the specified shape"))
    finite.(x)
end

direction(x, i, j, l) = finite.((x[i,:] .- x[j,:]) ./ l)

function prepare(m, q, bonds)
    m isa AbstractVector && all(x -> finite(x) > 0, m) || throw(ArgumentError("Expected positive masses"))
    seen = Set{Tuple{Int,Int}}()
    links = Tuple{Int,Int,Float64,Vector{Float64},Float64,Float64}[]
    for edge in bonds
        length(edge) == 3 || throw(ArgumentError("Expected (i,j,length)"))
        i, j, l = edge
        all(x -> x isa Integer && !(x isa Bool) && 1 <= x <= length(m), (i,j)) ||
            throw(ArgumentError("Invalid body index"))
        i != j && !(minmax(i,j) in seen) && finite(l) > 0 || throw(ArgumentError("Invalid or duplicate bond"))
        push!(seen, minmax(i,j))
        d = direction(q, i, j, l)
        abs(dot(d,d)-1) <= 1e-10 || throw(ArgumentError("Initial bond length violated"))
        scale = max(m[i],m[j])
        a, b = m[j]/scale, m[i]/scale
        push!(links, (i,j,l,d,a/(a+b),b/(a+b)))
    end
    links
end

# Sequential mass-weighted corrections. A complete sweep must pass without changes.
function project!(x, links, velocity=false, checkonly=false)
    for _ in 1:128
        done = true
        for (i,j,l,d,a,b) in links
            r = direction(x, i, j, velocity ? 1 : l)
            along = finite(dot(r,d))
            !velocity && along <= 1e-12 && throw(ArgumentError("Bond rotated too far. Reduce the step"))
            err = velocity ? -along : 1 - finite(dot(r,r))
            scale = velocity ? max(1, maximum(abs,r)) : 1
            abs(err) <= (checkonly ? 1e-10 : 1e-12)*scale && continue
            checkonly && throw(ArgumentError("Initial velocities must be tangent to the bonds"))
            done = false
            delta = (velocity ? err/dot(d,d) : l*err/(2*along)) .* d
            x[i,:] = finite.(x[i,:] .+ a .* delta)
            x[j,:] = finite.(x[j,:] .- b .* delta)
        end
        done && return x
    end
    throw(ArgumentError("Constraint projection did not converge"))
end

"""Project trial positions along mass-weighted bond directions at q."""
function shake(m, q, trial, bonds)
    n, d = length(m), size(q,2)
    project!(rows(trial,n,d), prepare(m,rows(q,n,d),bonds))
end

"""Constrained Verlet step for position-only force(q), with one body per row."""
function rattle(m, q, v, h, force, bonds)
    n, d = length(m), size(q,2)
    x, u = rows(q,n,d), rows(v,n,d)
    links = prepare(m,x,bonds)
    project!(u,links,true,true)
    h = finite(h)
    h == 0 && return (q=x, v=u)
    accel(z) = finite.(rows(force(copy(z)),n,d) ./ m)
    mid = finite.(u .+ h/2 .* accel(x))
    trial = finite.(x .+ h .* mid)
    after = project!(copy(trial),links)
    corrected = finite.(mid .+ (after .- trial) ./ h)
    last = finite.(corrected .+ h/2 .* accel(after))
    (q=after,v=project!(last,prepare(m,after,bonds),true))
end
end
