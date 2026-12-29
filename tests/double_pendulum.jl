using Test
include("../julia/double_pendulum.jl")
using .DoublePendulum

@testset "Double pendulum" begin
    p = [1, 2, 1, 0.75, 9.81]
    start = [2, 1, 0.3, -0.2]
    nearby = [2 + 1e-7, 1, 0.3, -0.2]

    # At right angles the cross term vanishes in the inertia matrix and kinetic energy.
    x = [π / 2, 0, 2, -1]
    w1, w2, a1, a2 = double_pendulum_derivative(x, p)
    @test (w1, w2) == (2, -1)
    @test a1 ≈ -9.81 - 2 * 0.75 / 3 atol = 1e-13
    @test a2 ≈ 4 / 0.75 atol = 1e-13
    @test double_pendulum_energy(x, p) ≈ 6 + 0.75^2 + 3 * 9.81 atol = 1e-13

    state = start
    initial = double_pendulum_energy(start, p)
    drift = 0.0
    for _ in 1:3200
        state = double_pendulum_step(state, 0.0025, p)
        drift = max(drift, abs(double_pendulum_energy(state, p) / initial - 1))
    end
    @test drift < 1e-6
    rate = double_pendulum_sensitivity(start, nearby, 0.0025, 3200, p)
    fine = double_pendulum_sensitivity(start, nearby, 0.00125, 6400, p)
    @test rate ≈ fine atol = 1e-6
    @test fine ≈ 1.028111 atol = 1e-6

    rest = zeros(4)
    a = double_pendulum_sensitivity(rest, [-0.001, 0, 0, 0], 0.01, 20, p)
    b = double_pendulum_sensitivity(rest, [2π - 0.001, 0, 0, 0], 0.01, 20, p)
    @test a ≈ b atol = 1e-9
    @test_throws ArgumentError double_pendulum_sensitivity(rest, [2π, 0, 0, 0], 0.01, 20, p)
    @test_throws ArgumentError double_pendulum_sensitivity(start, nearby, 0.01, 0, p)
    @test_throws ArgumentError double_pendulum_step(start, NaN, p)
    @test_throws ArgumentError double_pendulum_derivative(start, [1, 1, 0, 1, 1])
end
