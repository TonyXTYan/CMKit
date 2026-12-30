# Particle pressure on WebGPU

The [prescribed-wall fluid](gpu-particle.md) and bottle share this
internal operator. It updates velocities, leaving gravity, advection
and wall motion to the surrounding solver. The
[CPU equations](particle-fluid.md#pressure-shear-and-cohesion) define
the SI units, Wendland kernel, artificial viscosity, shear and cohesion.

## Dispatches

A [radius query](gpu-neighbours.md) makes a directed row for each
particle within two spacings. The list includes particles at exactly
the radius, whose kernel weight is zero. Each invocation gathers the
density and, for pressure projection, the gradients in its own row.
Both directions of each edge are evaluated. All particles read the
same velocity field for drag and shear. A scratch buffer holds the
result until the pass ends. This avoids floating-point atomic additions.
Conservation then depends on single-precision summation error.

SPH applies a compressive pressure impulse in this pass. PBF applies
two relaxed Jacobi iterations with the CPU compliance and relaxation
0.35. Each iteration computes multiplier changes and then applies them
in a separate dispatch. The pressure impulses are central at the current
positions. DFSPH also uses two dispatches per iteration. Its pre-drift
solve corrects predicted density. Its post-drift solve rebuilds the rows
and corrects positive density rate for particles with at least 98% of
the reference support. The iteration budget applies to each solve.

## DFSPH projection

Write G for the derivative of the unnormalised density sums with respect
to all particle coordinates. For example, the rate is Gv. The multiplier
system has matrix A = GGᵀ. For each coordinate k take the absolute column
sum cₖ = Σᵢ |Gᵢₖ|. For each constraint i compute Dᵢ = Σₖ |Gᵢₖ| cₖ during
the first sweep. Reciprocity of pair gradients lets one invocation find
its three column sums from its particle row, including the central
gradient and any wall support. For any vector u, weighted Cauchy–Schwarz
gives

    uᵀAu = Σₖ (Σᵢ uᵢ Gᵢₖ)² ≤ Σₖ cₖ Σᵢ uᵢ² |Gᵢₖ| = Σᵢ Dᵢ uᵢ².

Thus D bounds the coupled pressure operator even in a crowded cell.
Skip numerically empty rows with Dᵢ ≤ 10⁻¹² × 5/h². Given the current
multiplier y and signed constraint violation r in density sum per second,
take an accelerated projected Jacobi step

    xᵢ = max(0, yᵢ + 1.2 rᵢ / Dᵢ)
    yᵢ′ = max(0, xᵢ + β (xᵢ − xᵢ,previous))
    v′ = v − Gᵀ(y′ − y).

Use β = k/(k + 3) at zero-based iteration k within a 16-sweep cycle.
Set β to zero at each cycle end and on the last sweep. Start each solve
with zero multipliers. These relaxation and restart choices are empirical.
The bound on A alone gives no convergence guarantee for the accelerated,
fixed-budget solve, particularly at moving walls. Check sensitivity to
the iteration count and time step.

## Limits and validation

A particle uses 64 bytes for row data, 16 bytes for scratch velocity and
4 × (capacity + 1) bytes for the neighbour list. PBF and DFSPH add
16 × capacity bytes for gradient records. This excludes the input
buffers and hash table. Seven storage bindings are needed. Each buffer
must fit the device limits. Position and velocity use four float32 words
per particle. Two-dimensional inputs have zero z. The final word is
reserved for the caller. A masked substep of zero duration leaves the
state unchanged. Check the four-byte fault word after a batch. Overflow
of a row, unresolved coincident centres, invalid coordinates, velocity
or step cause rejection.

[The kernel checks](../tests/validate-gpu-kernel.mjs) use 1 cm nominal
spacing with 144 particles in 2D and 216 in 3D. Five SPH and PBF kicks
at 91% spacing include viscosity and surface tension. Maximum velocity
component differences from double precision were below 9.2 × 10⁻⁷ m/s
on SwiftShader 5.0.0, a software adapter. The test allows 2 × 10⁻⁵ m/s.
The momentum and angular momentum checks allow changes per unit mass
of 10⁻⁶ m/s and 10⁻⁷ m²/s.

For DFSPH test pre-drift and post-drift operators separately. Use a
contracting patch at 98% spacing for predicted density and full spacing
for density rate, with a 0.5 ms step. Compare with CPU successive
over-relaxation run to a 10⁻⁸ residual. Maximum errors over both patches
on the same software adapter stayed below these rounded bounds.

| Sweeps | Positive fractional density violation | Positive rate (s⁻¹) | Velocity component difference from CPU (m/s) |
| ---: | ---: | ---: | ---: |
| 12 | 0.00289 | 0.627 | 0.128 |
| 96 | 9.62 × 10⁻⁸ | 7.00 × 10⁻⁵ | 7.15 × 10⁻⁶ |

Both runs must reduce positive violations below 12% of their initial
values and stay within 0.16 m/s of the reference. At 96 sweeps the
limits tighten to 2 × 10⁻⁶ fractional density violation, 5 × 10⁻⁴ s⁻¹
rate and 10⁻⁴ m/s velocity difference. Checking velocity catches
overcorrection even if the positive violation falls to zero.
