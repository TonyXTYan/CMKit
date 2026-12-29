using Test, LinearAlgebra
include("../julia/rigid.jl")
using .Rigid

@testset "Euler equations, orientation and torque-free motion" begin
    mom = [2,3,4]
    s = [1,2,3,1,0,0,0]
    @test rigid_derivative(s,mom) == [-3,2,-0.5,0,0.5,1,1.5]
    @test rigid_derivative(s,mom,[6,-6,2])[1:3] == zeros(3)
    @test rigid_invariants([1,0,0,1,0,0,1],mom).angular_momentum ≈ [0,2,0] atol=1e-12
    @test rigid_step([0,0,0,1,0,0,0],0.5,mom,[0,0,8])[3] ≈ 1 atol=1e-12
    s = [0.5,1,-0.7,1,0,0,0]
    for i in 1:100
        s = rigid_step(s,0.01,mom)
    end
    result = rigid_invariants(s,mom)
    @test result.energy ≈ 2.73 atol=1e-10
    @test result.angular_momentum ≈ [1,3,-2.8] atol=3e-10
    @test norm(s[4:7]) ≈ 1 atol=1e-12
end

@testset "Axial spin and cyclotron rotation" begin
    function errors(n)
        s = [0,0,2,1,0,0,0]
        x, v = zeros(3), [1,0,0]
        for i in 1:n
            s = rigid_step(s,1/n,[2,3,4])
            x, v = boris_step(x,v,1/n,1,zeros(3),[0,0,1])
        end
        @test norm(v) ≈ 1 atol=1e-12
        norm(s[4:7]-[cos(1),0,0,sin(1)]), norm(v-[cos(1),-sin(1),0])
    end
    a,b = errors(10)
    c,d = errors(20)
    @test c < 6e-8 && d < 2.1e-4
    @test a/c ≈ 16 atol=0.1
    @test b/d ≈ 4 atol=0.01
    @test boris_step(zeros(3),zeros(3),2,-1,[0,0,1],zeros(3)) == (x=[0,0,-2],v=[0,0,-2])
    @test_throws ArgumentError rigid_step(zeros(7),1,[2,3,4])
    @test_throws ArgumentError rigid_derivative(ones(7),[1,1,0])
    @test_throws ArgumentError boris_step(zeros(3),zeros(3),Inf,1,zeros(3),zeros(3))
end
