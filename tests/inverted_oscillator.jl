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

@testset "Dimensionless underflow" begin
    for sign in [-1, 1]
        args = (sign*2e-100, 0, 1e-150, 1)
        start = inverted_oscillator(args..., 0)
        @test start.capture_time ≈ 2e-250 rtol=1e-12
        @test start.force == sign
        pulse = inverted_oscillator(args..., 1e-251)
        @test pulse.x ≈ sign*2e-100 rtol=1e-12
        @test pulse.v ≈ -sign*1e-251 rtol=1e-12
        @test pulse.growing ≈ sign*9.5e-101 rtol=1e-12
        stop = inverted_oscillator(args..., start.capture_time)
        @test stop.force == stop.growing == 0
        @test stop.x ≈ sign*2e-100 rtol=1e-12
        @test stop.v ≈ -sign*2e-250 rtol=1e-12
    end
    @test inverted_oscillator(0, 1, 1, 1e20, 2e-20).x ≈ 5e-21 rtol=1e-12
    @test_throws ArgumentError inverted_oscillator(2e-100, 0, 1, 1e300, 0)
end
