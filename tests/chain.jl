using Test
include("../julia/chain.jl")
using .Chain

@testset "Orthonormal modes satisfy the fixed-wall spring equations" begin
    modes = [chain_mode(6, j, 2, 3) for j in 1:6]
    @test all(diff([mode.omega for mode in modes]) .> 0)
    for (j, mode) in enumerate(modes)
        for (k, other) in enumerate(modes)
            @test sum(mode.shape .* other.shape) ≈ Int(j == k) atol=1e-12
        end
        z = [0; mode.shape; 0]
        for (i, a) in enumerate(mode.shape)
            @test 3*(2*a - z[i] - z[i+2]) ≈ 2*mode.omega^2*a atol=1e-12
        end
    end
end

@testset "One mass and a central node" begin
    single = chain_motion([2], [3], π/4, 1, 2)
    @test single.x ≈ [1.5] atol=1e-12
    @test single.v ≈ [-4] atol=1e-12
    x, v = [1, 0, -1], [0, 0, 0]
    rows = chain_projection(x, v, 2, 1)
    @test rows[2].omega ≈ 1 atol=1e-12
    @test rows[2].q ≈ sqrt(2) atol=1e-12
    @test [row.energy for row in rows] ≈ [0, 2, 0] atol=1e-12
    after = chain_motion(x, v, π/2, 2, 1)
    @test after.x ≈ zeros(3) atol=1e-12
    @test after.v ≈ -x atol=1e-12
end

@testset "Energy and reversibility" begin
    x, v = [0.2, -0.4, 0.1, 0.9, -0.3], [0.3, 0.4, -0.7, -0.6, 0.9]
    rows = chain_projection(x, v, 2, 3)
    energy = sum(abs2, v) + 1.5*sum(abs2, diff([0; x; 0]))
    @test sum(mode.energy for mode in rows) ≈ energy atol=1e-12
    state = chain_motion(x, v, 1.7, 2, 3)
    for (i, mode) in enumerate(chain_projection(state.x, state.v, 2, 3))
        @test mode.energy ≈ rows[i].energy atol=1e-12
    end
    back = chain_motion(state.x, state.v, -1.7, 2, 3)
    @test back.x ≈ x atol=1e-12
    @test back.v ≈ v atol=1e-12
end

@testset "Invalid inputs" begin
    for j in (0, 1.5, 4, true)
        @test_throws ArgumentError chain_mode(3, j, 1, 1)
    end
    @test_throws ArgumentError chain_mode(10001, 1, 1, 1)
    @test_throws ArgumentError chain_projection([], [], 1, 1)
    @test_throws ArgumentError chain_projection([1], [0, 0], 1, 1)
    @test_throws ArgumentError chain_projection([1], [NaN], 1, 1)
    @test_throws ArgumentError chain_projection([1e308], [0], 1, 1)
    @test_throws ArgumentError chain_mode(1, 1, 0, 1)
    @test_throws ArgumentError chain_motion([1], [0], 1, 1, -1)
    @test_throws ArgumentError chain_motion([1], [0], Inf, 1, 1)
end
