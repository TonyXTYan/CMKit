"""Barnes–Hut, cutoff neighbour pairs and a direct Hermite step. See docs/spatial.md."""
module Spatial
using LinearAlgebra: norm, dot
include("forces.jl")
include("nbody.jl")
using .Forces: gravity
using .NBody: finite, matrix, pair_forces
export barnes_hut_forces, cutoff_pairs, gravity_hermite_step

function positions(q)
    x = matrix(q, size(q))
    size(x,2) <= 3 || throw(ArgumentError("Expected one to three coordinates per body"))
    x
end

function system(m, q, G, eps)
    x = positions(q)
    m isa AbstractVector && length(m) == size(x,1) && all(y -> finite(y) > 0, m) &&
        finite(G) > 0 && finite(eps) >= 0 || throw(ArgumentError("Invalid mass, G or softening"))
    Float64.(m), x
end

function tree(m, q, ids, depth=0)
    points = q[ids,:]
    lo = vec(minimum(points, dims=1))
    hi = vec(maximum(points, dims=1))
    width = finite(maximum(hi-lo))
    (width == 0 || depth == 64) && return ids
    mid = lo + (hi-lo)/2
    bins = Dict{Tuple,Vector{Int}}()
    for i in ids
        key = Tuple(q[i,:] .>= mid)
        push!(get!(bins, key, Int[]), i)
    end
    length(bins) == 1 && return ids
    mass = finite(sum(m[ids]))
    centre = finite.(vec(sum(points .* (m[ids]/mass), dims=1)))
    children = [tree(m,q,group,depth+1) for group in values(bins)]
    (lo=lo, hi=hi, width=width, mass=mass, centre=centre, children=children)
end

function barnes_hut_forces(m, q, G, softening=0, theta=0.5)
    m, q = system(m,q,G,softening)
    finite(theta) >= 0 || throw(ArgumentError("Expected non-negative opening angle"))
    pair(i,j,dr,dv) = gravity(dr,G,m[i],m[j],softening).force
    theta == 0 && return pair_forces(q,nothing,pair)
    root = tree(m,q,collect(1:size(q,1)))
    result = zeros(size(q))
    function visit(node, i, x)
        if node isa Vector{Int}
            for j in node
                i != j && (result[i,:] .+= pair(i,j,q[j,:]-x,nothing))
            end
            return
        end
        inside = all(node.lo .<= x) && all(x .<= node.hi)
        dr = node.centre - x
        if !inside && node.width < theta*norm(dr)
            result[i,:] .+= gravity(dr,G,m[i],node.mass,softening).force
        else
            for child in node.children
                visit(child,i,x)
            end
        end
    end
    for i in axes(q,1)
        visit(root,i,q[i,:])
    end
    finite.(result)
end

function cutoff_pairs(q, cutoff)
    q = positions(q)
    finite(cutoff) > 0 || throw(ArgumentError("Expected a positive cutoff"))
    pairs = Tuple{Int,Int}[]
    grid = Dict{Tuple,Vector{Int}}()
    offsets = Iterators.product(ntuple(_ -> -1:1, size(q,2))...)
    for j in axes(q,1)
        cell = floor.(q[j,:] ./ cutoff ./ 2)
        maximum(abs,cell) < 2^51 || throw(ArgumentError("Re-centre coordinates before binning"))
        key = Tuple(Int.(cell))
        for delta in offsets, i in get(grid, key .+ delta, ())
            norm(q[j,:]-q[i,:]) <= cutoff && push!(pairs,(i,j))
        end
        push!(get!(grid,key,Int[]), j)
    end
    sort!(pairs)
end

function rates(m,q,v,G,eps)
    a, jerk = zeros(size(q)), zeros(size(q))
    for i in axes(q,1), j in i+1:size(q,1)
        dr, dv = q[j,:]-q[i,:], v[j,:]-v[i,:]
        r = finite(hypot(norm(dr),eps))
        r > 0 || throw(ArgumentError("Unsoftened coincidence"))
        u = dr/r
        slope = 3*dot(u,dv)
        for (body,scale) in ((i,m[j]),(j,-m[i]))
            g = G/r*scale/r
            a[body,:] .+= g*u
            jerk[body,:] .+= g*((dv-u*slope)/r)
        end
    end
    finite.(a), finite.(jerk)
end

function gravity_hermite_step(m,q,v,dt,G,softening=0)
    m, q = system(m,q,G,softening)
    v, h = matrix(v,size(q)), finite(dt)
    h == 0 && return (q=q,v=v)
    a, j = rates(m,q,v,G,softening)
    qp = finite.(q + h*(v+h*(a/2+h*j/6)))
    vp = finite.(v + h*(a+h*j/2))
    b, l = rates(m,qp,vp,G,softening)
    after = finite.(v + h*((a+b)/2+h*(j-l)/12))
    position = finite.(q + h*((v+after)/2+h*(a-b)/12))
    (q=position, v=after)
end
end
