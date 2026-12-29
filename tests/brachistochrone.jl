using Test
include("../julia/brachistochrone.jl")
using .Brachistochrone

race = brachistochrone_race
@testset "Brachistochrone race" begin
    r = race(π, 2, 1, π/2)
    @test r.cycloid_time ≈ π rtol=1e-13
    @test r.straight_time ≈ sqrt(π^2 + 4) rtol=1e-13
    @test r.cycloid ≈ [π/2-1, 1] rtol=1e-13
    @test r.straight ≈ [π, 2] .* (π^2/(4*(π^2+4))) rtol=1e-13

    x = 3π/2 + 1
    d = race(x, 1, 1, π)
    @test d.cycloid_time ≈ 3π/2 rtol=1e-13
    @test d.cycloid ≈ [π, 2] rtol=1e-13
    @test race(x, 1, 1, 5).cycloid == [x, 1]
    @test race(x, 1, 1, 5).straight[1] < x
    @test race(x, 1, 1, 10).straight == [x, 1]

    v = race(0, 4, 2, 1)
    @test v.cycloid_time ≈ 2 rtol=1e-13
    @test v.cycloid ≈ [0, 1] rtol=1e-13
    @test v.straight == v.cycloid
    steep = race(1e-12, 1, 2, 0.5)
    @test steep.cycloid[1] ≈ 1e-12/8 rtol=1e-13
    @test steep.cycloid[2] ≈ 0.25 rtol=1e-13
    shallow = race(1, 1e-20, 1, sqrt(π/2))
    @test shallow.cycloid_time ≈ sqrt(2π) - sqrt(2)*1e-10 rtol=1e-13
    @test shallow.cycloid ≈ [0.5, 1/π] rtol=1e-13

    for args in ((-1,1,1,0), (1,0,1,0), (1,1,0,0), (1,1,1,-1),
                 (NaN,1,1,0), (1,Inf,1,0), (1,1,true,0), (1e300,1e-100,1,1))
        @test_throws ArgumentError race(args...)
    end
end
