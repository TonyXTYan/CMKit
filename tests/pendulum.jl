using Test
include("../julia/pendulum.jl")
using .Pendulum

@testset "Pendulum" begin
    @test pendulum_acceleration(π / 2, 2, 3) == -1.5
    @test specific_energy([π / 2, -4], 2, 3) ≈ 38 atol = 1e-13
    # For g/L = 4 the exact separatrix is θ(t) = 2 atan(sinh(2t)).
    x = [0.0, 4.0]
    for _ in 1:50
        x = pendulum_step(x, 0.01, 2, 8)
    end
    @test x[1] ≈ 2 * atan(sinh(1)) atol = 3e-9
    @test x[2] ≈ 4 / cosh(1) atol = 3e-9
    @test specific_energy(x, 2, 8) ≈ 32 atol = 1e-7

    @test small_angle_period(2, 8) ≈ π atol = 1e-15
    @test numerical_period(0, 2, 8) == small_angle_period(2, 8)
    # Independent quadratures from tests/compare-periods.mjs.
    upright = prevfloat(Float64(π))
    for (a, reference) in [(-π / 2, 7.4162987092054875), (179π / 180, 24.51111529810688),
                           (upright, 148.7456040482612)]
        @test numerical_period(a, 1, 1) ≈ reference rtol = 2e-11
    end
    err(n) = abs(numerical_period(π / 2, 1, 1, n) - 7.4162987092054875)
    @test err(64) / err(128) ≈ 16 atol = 1
    # K ~ log(4/k′) near the upright, with error O(k′² log(4/k′)).
    @test analytical_period(upright, 1, 1, k -> log(4/k)) ≈ 148.7456040482612 atol = 1e-12

    for a in (π, -π, NaN)
        @test_throws ArgumentError numerical_period(a, 1, 1)
    end
    for n in (15, 16.5, 2^20 + 1)
        @test_throws ArgumentError numerical_period(1, 1, 1, n)
    end
    @test_throws ArgumentError analytical_period(0, 1, 1, k -> 0)
    @test_throws ArgumentError pendulum_step([0, 0], 0.1, 0, 1)
    @test_throws ArgumentError specific_energy([0, 1e300], 1, 1)
end
