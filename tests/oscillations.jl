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

using LinearAlgebra: eigvals
@testset "Strict decay against first-order system eigenvalues" begin
    for c in (-6.1, -6, -5.9, -3, -2.25, 0, 3.9, 4, 4.1)
        s = coupled_stability(1, 1, c, 4, 0.5, 1)
        @test s == (product=c, lower=-6, upper=4, omega2=2, stable=(-6 < c < 4))
        λ = eigvals([0.0 0 1 0; 0 0 0 1; -1 -1 -1 0; -c -4 0 -2])
        @test (maximum(real.(λ)) < -1e-10) == s.stable
        @test s == coupled_stability(4, c, 1, 1, 1, 0.5)
    end
    @test coupled_stability(1e-150, 0, 0, 1e-150, 1e200, 1e200).lower ≈ -4e250 rtol=2e-14
    @test coupled_stability(1e150, 0, 0, 1e150, 1e-200, 1e-200).lower ≈ -4e-250 rtol=2e-14
    for (g,units) in [(2.0^-283,1), (2.0^-282.5,2)]
        a = 2.0^-510
        @test coupled_stability(a,1,0,a,g,g).lower == -units*nextfloat(0.0)
    end
    s = coupled_stability(2.0^150,1,0,nextfloat(0.0),2.0^800,2.0^-426)
    @test s.lower ≈ -1.25*2.0^-698 rtol=2e-14
    s = coupled_stability(1e300, 1, -0.5, 1e-300, 1e300, 1e-300)
    @test s.omega2 ≈ 2e-300 rtol=2e-14
    @test s.lower ≈ -1 rtol=2e-14
    @test_throws ArgumentError coupled_stability(1, 1, 1, 4, 0, 1)
    @test_throws ArgumentError coupled_stability(1, 1e-200, 1e-200, 4, 1, 1)
    @test_throws ArgumentError coupled_stability(1, true, 1, 4, 1, 1)
end
