using Test
include("../julia/constraints.jl")
using .Constraints

@testset "Fixed distances" begin
    m = [1,1]
    q, v = [-0.5 0; 0.5 0], [0 -0.5; 0 0.5]
    bonds = [(1,2,1)]
    force(x) = zeros(size(x))
    x = shake([1,2],reshape([0,1],2,1),reshape([0,1.3],2,1),bonds)
    @test vec(x) ≈ [0.2,1.2] atol=1e-11
    x = shake(ones(3),reshape([0,1,2],3,1),reshape([0,1,3],3,1),[(1,2,1),(2,3,1)])
    @test vec(x) ≈ [1/3,4/3,7/3] atol=1e-11
    step = rattle(m,q,v,0.2,force,bonds)
    @test step.q[2,:] ≈ [sqrt(0.96)/2, 0.1] atol=1e-11
    @test step.v[2,:] ≈ [-0.1, sqrt(0.96)/2] atol=1e-11
    back = rattle(m,step.q,step.v,-0.2,force,bonds)
    @test back.q ≈ q atol=1e-11
    @test back.v ≈ v atol=1e-11
    @test_throws ArgumentError rattle(m,q,q,0.1,force,bonds)
    @test_throws ArgumentError rattle(m,q,v,2,force,bonds)
    @test_throws ArgumentError shake(m,q,q,[(1,2,1),(2,1,1)])
    @test_throws ArgumentError shake(m,q,-q,bonds)
end
