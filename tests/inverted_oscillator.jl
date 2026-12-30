using Test
include("../julia/inverted_oscillator.jl")
using .InvertedOscillator

@testset "Bounded opposition and release" begin
    for s in [-1,1]
        t = log(2)/2
        m = inverted_oscillator(0.5s, 0, 2, 4, t)
        @test m.status == :recoverable && m.capture_time == t
        @test m.force == m.growing == 0
        @test m.x ≈ 0.375s atol=1e-12
        @test m.v == -2m.x
        @test inverted_oscillator(0.5s, 0, 2, 4, t+1).x ≈ m.x*exp(-2) atol=1e-12
    end
    edge = inverted_oscillator(0.5,0.5,1,1,1000)
    @test edge.status == :boundary && edge.growing == 0.5 && isinf(edge.capture_time)
    @test inverted_oscillator(2,0,1,1,1).x ≈ 1+cosh(1) atol=1e-12
    @test_throws ArgumentError inverted_oscillator(0,1,1,0,1)
    @test_throws ArgumentError inverted_oscillator(0,1,1,1,-1)
    @test_throws ArgumentError inverted_oscillator(2,0,1,1,1000)
end
