using Test
include("../julia/mechanics.jl")
using .Mechanics

@testset "Lagrangian and Hamiltonian mechanics" begin
    driven(t,q,v) = ((1+t)*v[1]^2-3*q[1]^2)/2
    Hamiltonian(t,q,p) = p[1]^2/(2*(1+t)) + 1.5*q[1]^2
    oscillator(t,q,v) = (v[1]^2-q[1]^2)/2
    magnetic(t,q,v) = sum(abs2,v)/2 + q[1]*v[2]
    z = euler_lagrange(driven, 1, [2], [3], [1])
    @test z.mass[1,1] ≈ 2 atol=1e-8
    @test z.rhs ≈ [-8] atol=1e-8
    @test z.acceleration ≈ [-4] atol=1e-8
    dual = legendre_transform(driven, 1, [2], [6], [1])
    @test dual.v ≈ [3] atol=1e-8
    @test dual.energy ≈ 15 atol=1e-8
    field = hamiltonian_field(Hamiltonian, 1, [2], [6])
    @test field.q ≈ [3] atol=1e-8
    @test field.p ≈ [-6] atol=1e-8
    for t in (0, 100, 1000, -1000)
        late = euler_lagrange((t,q,v)->(1+0.2sin(t))*v[1]^2/2, t, [0], [1])
        @test late.acceleration ≈ [-0.2cos(t)/(1+0.2sin(t))] atol=1e-8
    end
    @test euler_lagrange(magnetic,0,[1,2],[3,4]).acceleration ≈ [4,-3] atol=1e-8
    @test legendre_transform((t,q,v)->v[1]^4/4,0,[0],[8],[1]).v ≈ [2] atol=1e-8
    step = variational_step(magnetic,0,[0,0],[1,0],0.2,[1,0])
    @test step.q ≈ [20/101,-2/101] atol=1e-8
    @test step.p ≈ [99/101,0] atol=1e-8
    step = variational_step(oscillator,0,[1],[0],0.2,[0])
    @test step.q ≈ [99/101] atol=1e-8
    @test step.p ≈ [-20/101] atol=1e-8
    back = variational_step(oscillator,0.2,step.q,step.p,-0.2,step.p)
    @test back.q ≈ [1] atol=1e-8
    @test back.p ≈ [0] atol=1e-8
    flat(t,q,v) = v[1]
    @test_throws ArgumentError euler_lagrange(flat,0,[0],[0])
    @test_throws ArgumentError legendre_transform(flat,0,[0],[1],[0])
    @test_throws ArgumentError variational_step(oscillator,1e30,[0],[0],1,[0])
    @test_throws ArgumentError hamiltonian_field((t,q,p)->NaN,0,[0],[0])
end
