using Test, LinearAlgebra
include("../julia/spatial.jl")
using .Spatial, .Spatial.NBody, .Spatial.Forces

@testset "Exact and approximate gravity" begin
    m, q = [1,2,3,4], [0 0; 1 0; 10 0; 11 0]
    reference = pair_forces(q,nothing,(i,j,dr,dv) -> gravity(dr,1,m[i],m[j],1).force)
    @test barnes_hut_forces(m,q,1,1,0) == reference
    @test barnes_hut_forces(m,q,1,1,0.01) ≈ reference atol=1e-13
    @test barnes_hut_forces(m,q,1,0,100)[1,1] ≈ 2+7/(74/7)^2 atol=1e-13
    @test barnes_hut_forces([1],[2 3 4],1) == zeros(1,3)
    @test barnes_hut_forces([1,1],zeros(2,1),1,1) == zeros(2,1)
    @test_throws ArgumentError barnes_hut_forces([1,1],zeros(2,1),1)
    @test_throws ArgumentError barnes_hut_forces(m,q,1,0,-1)
end

@testset "Cutoff pairs" begin
    for d in 1:3
        q = [[i%13-6, i*3%9-4, i%2][j] for i in 0:39, j in 1:d]
        direct = [(i,j) for i in 1:40 for j in i+1:40 if norm(q[j,:]-q[i,:]) <= 1]
        @test cutoff_pairs(q,1) == direct
    end
    @test_throws ArgumentError cutoff_pairs([0 1],0)
end

@testset "Hermite circular orbits" begin
    function orbit_error(n,eps)
        w = (1+eps^2)^(-0.75)
        q = [0.5 0; -0.5 0]
        v = [0 w/2; 0 -w/2]
        for i in 1:n
            q,v = gravity_hermite_step([0.5,0.5],q,v,1/n,1,eps)
        end
        norm(q[1,:]-[cos(w),sin(w)]/2)
    end
    for eps in (0,0.5)
        fine = orbit_error(40,eps)
        @test fine < 1.5e-9
        @test orbit_error(20,eps)/fine ≈ 16 atol=1
    end
    @test_throws ArgumentError gravity_hermite_step([1,1],zeros(2,1),zeros(2,1),0.1,1)
end
