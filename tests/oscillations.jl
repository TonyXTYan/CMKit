using Test
include("../julia/oscillations.jl")
using .Oscillations

@testset "Coupled masses and independent pendulums" begin
    transfer = coupled_motion([1,1,1.5], [1,0,0,0], π)
    @test transfer.state ≈ [0,-1,0,0] atol=1e-12
    @test transfer.coupling_energy ≈ 0.75 atol=1e-12
    for c in [0,1.5]
        system, state = [2,3,c], [0.3,-0.7,1,2]
        s = coupled_motion(system, state, 4)
        @test s.energy1 + s.energy2 + s.coupling_energy ≈ 5 + 1.5*(0.09+0.49) + c/2 atol=1e-12
        @test coupled_motion(system, s.state, -4).state ≈ state atol=1e-12
    end
    # The squares alone would underflow.
    @test coupled_motion([1e300,1e300,0], [1e-200,0,0,0], 0).energy1 ≈ 5e-101
    bobs = pendulum_wave(5, 8, 12, π/2, 9.81)
    @test [bob.cycles for bob in bobs] == collect(8:12)
    for bob in bobs
        @test bob.cycles * bob.period ≈ 12 atol=1e-12
        @test 7.416298709205488 * sqrt(bob.length/9.81) ≈ bob.period atol=1e-10
    end
    @test_throws ArgumentError pendulum_wave(3, 8, 12, 0, 1)
    @test_throws ArgumentError pendulum_wave(true, 8, 12, 1, 1)
    @test_throws ArgumentError pendulum_wave(2, 2^53-1, 12, 1, 1)
    @test_throws ArgumentError coupled_motion([1,1,-1], [0,0,0,0], 1)
end
