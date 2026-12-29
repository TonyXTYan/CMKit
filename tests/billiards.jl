using Test
include("../julia/billiards.jl")
using .Billiards

@testset "Billiards" begin
    start = [-0.75, 0.3, 1, 0]
    nearby = [-0.75, 0.3 + 1e-7, 1, 0]

    # Normal (−4/5, 3/5), then top, left and bottom walls. See symbolic/billiards.py.
    hit = next_collision(start, 0.5)
    @test hit.kind == "disc"
    @test hit.time ≈ 0.35 atol = 1e-13
    @test hit.state ≈ [-0.4, 0.3, -0.28, 0.96] atol = 1e-13
    @test billiard_at(start, 4, 0.5) ≈ [-0.578, -0.196, 0.28, 0.96] atol = 1e-13
    @test next_collision([-1, 0.5, 1, 0], 0.5).kind == "x"
    @test next_collision([0.5, 0, 1, 0], 0.5).time == 0.5
    @test next_collision([0, 0, 1, 1], 0).kind == "corner"
    @test billiard_at([0, 0, 1, 1], 1, 0) == [1, 1, -1, -1]

    x = start
    drift = 0.0
    for _ in 1:1000
        x = next_collision(x, 0.5).state
        drift = max(drift, abs(hypot(x[3], x[4]) - 1))
    end
    @test drift < 2e-12
    @test billiard_sensitivity(start, nearby, 8, 0) ≈ 0 atol = 1e-13
    @test billiard_sensitivity(start, nearby, 8, 0.5) ≈ 0.89429204 atol = 1e-6

    for z in ([0, 0, 1, 0], [1, 0, 1, 0], [0.5, 0, -1, 0], [1, 0, 0, 0], [1, 0, Inf, 0])
        @test_throws ArgumentError next_collision(z, 0.5)
    end
    @test_throws ArgumentError next_collision(start, 1)
    @test_throws ArgumentError billiard_at(start, -1, 0.5)
    @test_throws ArgumentError billiard_sensitivity(start, start, 8, 0.5)
end
