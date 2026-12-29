using Test
include("../julia/nbody.jl")
using .NBody

@testset "N-body dynamics" begin
    q = [0 0; 2 0; 0 3]
    v = [1 2; 4 -1; -1 3]
    m = [1, 2, 3]
    pair(i, j, dr, dv) = dr + dv
    elastic(i, j, dr, dv) = dr
    # The sum at i is sum_j (q_j + v_j) − 3(q_i + v_i).
    f = pair_forces(q, v, pair)
    @test f == [3 1; -12 10; 9 -11]
    field = nbody_derivative(m, q, v, 0, (t, x, u) -> f)
    @test field.q == v
    @test field.v == [3 1; -6 5; 3 -11/3]
    @test pair_forces(q, nothing, elastic, [(2, 1), (3, 1)]) == [2 3; -2 0; 0 -3]
    @test pair_forces(q, nothing, elastic, []) == zeros(3, 2)

    # q=t², v=2t solve q″=2+2t−v.
    times = Float64[]
    function drag(t, x, u)
        push!(times, t)
        force = 2 .* (2 .+ 2t .- u)
        x[1] = u[1] = 100
        force
    end
    x = ones(1, 1)
    z = nbody_rk4([2], x, 2x, 1, 0.5, drag)
    @test times == [1, 1.25, 1.25, 1.5]
    @test x[1] == 1
    @test z.q[1] ≈ 2.25 atol=1e-13
    @test z.v[1] ≈ 3 atol=1e-13
    first = nbody_verlet([1], x, 0 .* x, 0.1, q -> -q)
    @test first.q[1] ≈ 0.995 atol=1e-13
    @test first.v[1] ≈ -0.09975 atol=1e-13
    back = nbody_verlet([1], first.q, first.v, -0.1, q -> -q)
    @test back.q[1] ≈ 1 atol=1e-13
    @test back.v[1] ≈ 0 atol=1e-13

    fail(args...) = error("Unexpected callback")
    for s in (nbody_rk4(m, q, v, 1, 0, fail), nbody_verlet(m, q, v, 0, fail))
        @test s.q == q && s.v == v
        @test s.q !== q && s.v !== v
    end
    for edges in ([(1, 2), (2, 1)], [(2, 2)], [(0, 1)], [(1, 4)])
        @test_throws ArgumentError pair_forces(q, v, pair, edges)
    end
    @test_throws ArgumentError nbody_rk4(m, q, v, 1e30, 1, fail)
    @test_throws ArgumentError nbody_verlet([0, 2, 3], q, v, 0, fail)
    @test_throws ArgumentError nbody_derivative(m, q, v, 0, (t, x, u) -> zeros(1, 1))
    @test_throws ArgumentError pair_forces(q, v, (i, j, dr, dv) -> [Inf, 0])
    totals = nbody_totals([2, 3], [1 2 -1; 3 -1 2], [2 -1 3; -1 4 2])
    @test totals.kinetic == 45.5
    @test totals.centre ≈ [2.2, 0.2, 0.8] atol=1e-13
    @test totals.momentum == [1, 10, 12]
    @test totals.angular == [0 23 34; -23 0 -20; -34 20 0]
end
