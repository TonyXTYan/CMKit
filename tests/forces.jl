using Test
include("../julia/forces.jl")
using .Forces

@testset "Potential energies and force directions" begin
    g = gravity([3,4],2,3,5)
    @test g.energy ≈ -6 atol=1e-12
    @test g.force ≈ [0.72,0.96] atol=1e-12
    @test coulomb([3,4],2,3,5).force ≈ -g.force atol=1e-12
    @test gravity([0],2,3,5,2) == (force=[0.],energy=-15.)
    @test spring([3,4],2,3,1).force ≈ [7.2,9.6] atol=1e-12
    @test spring([3,4],2,3,1).energy == 8
    @test lennard_jones([2],3,2) == (force=[-36.],energy=0.)
    @test morse([2],3,4,2) == (force=[0.],energy=-3.)
    @test uniform_force(2,[-3,1]) == [-6,2]
    @test drag([3,4],2,1) == [-21,-28]
    @test lorentz([1,0,0],-2,[1,0,0],[0,0,3]) == [-2,6,0]
    @test_throws ArgumentError gravity([0],1,1,1)
    @test_throws ArgumentError spring([0],1,1)
    @test_throws ArgumentError drag([1],0,-1)
    @test_throws ArgumentError lorentz([1],1,[0],[0])
    @test_throws ArgumentError coulomb([1],1,Inf,2)
end
