using Test
include("../julia/orbit.jl")
using .Orbit

@testset "Conics" begin
    @test circular_speed(2, 8) ≈ 2 atol=1e-14
    @test escape_speed(2, 8) ≈ sqrt(8) atol=1e-14
    circle = orbit_invariants([0, 2, 2, 0], 8)
    @test circle.kind == "circular"
    @test circle.energy ≈ -2 atol=1e-14
    @test circle.angular_momentum ≈ -4 atol=1e-14
    @test circle.eccentricity ≈ 0 atol=1e-14
    for (v, kind) in [(0, "radial"), (1, "elliptic"), (sqrt(8), "parabolic"), (3, "hyperbolic")]
        @test orbit_invariants([2, 0, 0, v], 8).kind == kind
    end
end

@testset "Quarter circle converges to (0, 1)" begin
    function circle_error(n)
        state = [1., 0., 0., 1.]
        for i in 1:n
            state = orbit_step(state, π / (2n), 1)
        end
        hypot(state[1], state[2] - 1)
    end
    fine = circle_error(64)
    @test fine < 2e-4
    @test circle_error(32) / fine ≈ 4 atol=0.05
end

@testset "Doubling lengths scales mu by a factor of eight" begin
    base = orbit_step([1, 0, 0, 0.8], 0.1, 1)
    doubled = orbit_step([2, 0, 0, 1.6], 0.1, 8)
    @test doubled ≈ 2 * base atol=1e-14
end

@testset "Energy and angular momentum on an ellipse" begin
    state = [1., 0., 0., 0.8]
    @test orbit_invariants(state, 1).eccentricity ≈ 0.36 atol=1e-14
    energy_error = momentum_error = 0.0
    for i in 1:2000
        state = orbit_step(state, 0.005, 1)
        orbit = orbit_invariants(state, 1)
        momentum_error = max(momentum_error, abs(orbit.angular_momentum - 0.8))
        energy_error = max(energy_error, abs(orbit.energy + 0.68))
    end
    @test momentum_error < 1e-12
    @test energy_error < 4e-5
end

@testset "Invalid states and parameters" begin
    for state in [[1, 0, 0], [0, 0, 1, 0], [1, 0, NaN, 0]]
        @test_throws ArgumentError orbit_invariants(state, 1)
        @test_throws ArgumentError orbit_step(state, 1, 1)
    end
    @test_throws ArgumentError orbit_invariants([1 0; 0 1], 1)
    @test_throws ArgumentError orbit_step([1, 0, -0.5, 0], 1, 1)
    @test_throws ArgumentError orbit_step([1, 0, 0, 0], 2, 1)
    @test_throws ArgumentError orbit_step([1, 0, 0, 1], Inf, 1)
    @test_throws ArgumentError circular_speed(-1, 1)
    @test_throws ArgumentError escape_speed(1, 0)
end
