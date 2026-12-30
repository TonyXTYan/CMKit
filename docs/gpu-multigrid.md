# Multigrid pressure projection

Select `solver: 'multigrid'` for a full rectangle with periodic or
impermeable boundaries. For the [MAC grid](flow2d.md) the pressure
potential φ in m²/s satisfies −Δφ = −div u* in s⁻¹. At a wall the
normal derivative of φ is zero. Each direction can independently be
periodic. The right-hand side must sum to zero up to rounding. Its
constant component cannot be corrected. φ is defined up to a constant.

The internal `await createGPUMultigrid(ctx, grid, cycles = 4)` returns
`encode(commands, rhs, phi, runCycles = encode.iterations)`. Supply
distinct float32 buffers with one entry per cell, x varying fastest.
Each call starts from zero, reuses scratch buffers and records commands
without host transfers. Request 1–32 cycles at construction and give
an integer from 1 through `encode.iterations` at dispatch. A rectangle
of 144 cells or fewer uses one direct solve. Otherwise the configured
cycle count is available. The MAC projection can split the budget,
recompute divergence and apply a second potential correction to the
remaining velocity error.

## Grid hierarchy

Use 3–65,535 cells along each axis, at most 2²² cells total. Cell
spacings must lie within 10⁻⁸ to 10⁸ m, with ratio between ½ and 2.
Halve the counts, rounding up, and keep at least three cells per axis.
When a cell stretches beyond 1.5 to 1, coarsen only the shorter spacing.
Keep the same physical extent at each level. Extremely long channels
can exhaust the short axis before reaching 144 cells. The compatibility
check rejects a stalled hierarchy or an intermediate cell aspect ratio
above 2.2. Automatic selection uses relaxation in those cases and for
interior obstacles or a free surface.

## One V-cycle

1. Apply three weighted Jacobi sweeps and form the residual b − Aφ,
   using the five-point negative Laplacian A. One 8 × 8 workgroup
   shares a 16 × 16 tile. A halo of four covers the sweeps and the
   final stencil evaluation. Ghosts use periodic copies or even
   reflection at the wall face.
2. Average the residual over each coarse cell by exact area overlap.
   This conserves the integral even for odd cell counts. Recursively
   solve the coarse correction problem.
3. Add the correction with tensor-product cubic interpolation and
   repeat the three smoothing sweeps. Each axis uses the Lagrange
   polynomial through four consecutive coarse cell centres.

With sₓ = 1/Δx² and sᵧ = 1/Δy², the spectrum of A divided by
2(sₓ + sᵧ) lies in [0, 2]. Use reciprocal roots of the degree-three
Chebyshev polynomial shifted to [0.35, 2] for the Jacobi weights.
The choice targets short waves, leaving long waves for the next level.
The smallest weight comes last to damp rounding errors. Each level
above the coarsest takes three compute dispatches per V-cycle.

On the last grid, build a dense inverse on the mean-free subspace in
JavaScript once at setup. Use real Fourier modes for periodic axes and
cosines at cell centres for walls. A mode of angular grid frequencies
θₓ, θᵧ has eigenvalue 4sₓ sin²(θₓ/2) + 4sᵧ sin²(θᵧ/2).
Omit the zero mode. Apply the resulting float32 matrix in one GPU pass.

## Verification

[The host tests](../tests/gpu-multigrid.test.mjs) apply the CPU stencil
to each column of the inverse on 7 × 6 cells, checking a point load
minus its mean within 5 × 10⁻⁷ for all four boundary combinations.
[WebGPU tests](../tests/validate-gpu-multigrid.mjs) compare against exact
discrete eigenmodes and manufactured potentials. The relative residual
is max |b − Aφ| / max |b|, evaluated in JavaScript doubles. Subtract a
constant before comparing potentials. The following are rounded results
on SwiftShader 5.0.0, a software adapter, for four V-cycles with a unit
amplitude fundamental cosine in each direction.

| Cells | Periodic axes | Relative residual | Peak potential error |
| --- | --- | ---: | ---: |
| 16 × 16 | Neither | 2.99 × 10⁻⁶ | 9.74 × 10⁻⁸ |
| 32 × 32 | Both | 2.79 × 10⁻⁶ | 9.78 × 10⁻⁸ |
| 65 × 49 | x | 1.82 × 10⁻⁵ | 1.54 × 10⁻⁷ |
| 128 × 128 | Neither | 2.34 × 10⁻⁴ | 1.87 × 10⁻⁷ |
| 256 × 256 | x | 4.01 × 10⁻⁴ | 1.50 × 10⁻⁷ |
| 257 × 219 | Both | 1.98 × 10⁻⁴ | 2.04 × 10⁻⁷ |

The eigenmode test requires a relative residual below 0.002 and potential
error below 3 × 10⁻⁶. Even a one-ulp potential error can grow like
1/Δx² under a second difference. For manufactured fields with a broad
range of wavelengths the test requires relative residuals below 0.05
after one cycle and 5 × 10⁻⁶ after four, and potential error below 10⁻⁴.
It also checks a fresh zero-source solve in the same command buffer.
The cycle budget is fixed. Inspect the final velocity divergence when
choosing a resolution and cycle count.
