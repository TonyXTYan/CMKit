# Fixed-end chains on CPU and WebGPU

Use `createCPUChain(options)` for JavaScript doubles or
`await createWebGPUChain(device, options)` for single-precision compute.
Both advance a line of masses connected by undamped linear springs.
Both ends are fixed. For exact homogeneous-chain motion by modal
superposition see [vibrating chains](chain.md).

```js
import { createCPUChain, createWebGPUChain } from '@tonyxtyan/cmkit/gpu';

async function pair(device) {
  const options = { x: [1, -1], mass: [2, 4], spring: [2, 1, 6], dt: 1/256 };
  const sim = device ? await createWebGPUChain(device, options) : createCPUChain(options);
  try {
    await sim.step(256);
    return await sim.snapshot();
  } finally {
    sim.destroy();
  }
}
```

The example starts with forces −4 N and 8 N. The acceleration is −2x,
so the analytical displacement after one second is [cos(√2), −cos(√2)] m.

## Inputs and state

Measure displacement from equilibrium, positive rightwards in the wall
frame. Give `x` as a vector of n displacements in metres, excluding the
walls, and optionally `v` as n velocities in m/s, default zero.
`mass` gives one mass in kg or an n-vector. `spring` gives a stiffness
in N/m or a vector of length n + 1, ordered from the left wall to the
right. Both default to 1. Vectors may be arrays, Float32Array or
Float64Array. Inputs are copied. The signed step `dt` is in seconds.

`step(ticks = 1)` advances by a non-negative safe integer count.
`snapshot()` returns elapsed `time`, copies of `x` and `v`, and four
energies in joules. `kinetic` sums mᵢvᵢ²/2. `potential` sums
kᵢ(Δxᵢ)²/2 over all springs including the two outer ones.
`energy` adds both terms. `modifiedEnergy` tracks the discrete invariant
described below. Await GPU steps and snapshots in sequence. Call
`destroy()` to release resources. The caller retains the device.

## Integration and stability

Each mass feels a force Fᵢ from its neighbours' displacements relative
to its own, multiplied by the corresponding left and right stiffnesses.
Wall displacements are zero. Velocity Verlet advances velocity by half
a step of Fᵢ/mᵢ, drifts the displacement, then applies a half kick with
the new forces. Consecutive half kicks at the same displacement combine
into one kick. Different batch splits can change floating-point rounding.

For an angular frequency ω, Verlet advances the phase by
θ = 2 asin(ω dt / 2) per tick. The two off-diagonal entries of the
update matrix are dt and −dt ω²(1 − ω² dt²/4), with both diagonal
entries equal to cos θ. Thus the update preserves
v² + ω²(1 − ω² dt²/4)x² for that mode. Summing in mass-normalised modes
gives the invariant E − dt² Σᵢ Fᵢ²/mᵢ / 8, in exact arithmetic.
Physical energy can oscillate and accumulated phase error can still
be appreciable. Halve dt to check accuracy.

The square of the highest angular frequency has bound B. For identical
masses and springs use the exact value 4(k/m) cos²(π/(2(n+1))).
Otherwise use the largest absolute row sum of the stiffness matrix
divided row by row by mass. This Gershgorin bound can be conservative.
Require dt² B < 4(1 − 2⁻²⁰), leaving a small rounding margin below the
Verlet stability limit.

Use 1 through 2²² masses subject to device limits, mass and stiffness
values in [10⁻¹⁸, 10¹⁸] in SI units, and |dt| in [10⁻⁸, 10⁸] s.
Keep absolute displacements and speeds within 10¹² in SI units, including
intermediate half steps. Non-zero GPU inputs and dt k/m coefficients
must be normal float32 values. Discard a simulation after a failed batch.

## Device work and checks

Short chains fitting in one workgroup (up to 256 masses) take up to
128 ticks in one dispatch. Longer chains use overlapping tiles. For T
ticks, a mass depends on at most T + 1 neighbours to each side, including
the final velocity kick. Each tile loads that halo and shrinks the valid
interval after each kick. Only the disjoint interiors write the result.
Long tiles take up to 16 ticks per dispatch. Between batches the solver
reads a four-byte fault flag. A full snapshot transfers eight bytes per
mass and evaluates energies in JavaScript doubles.

[Host tests](../tests/gpu-chain.test.mjs) check second-order convergence
against `chainMotion`, reversal, both wall springs and the stencil's finite
domain of dependence. [WebGPU checks](../tests/validate-gpu-chain.mjs)
compare modes from 1 to 1,025 masses at dt = 1/128 s. For zero initial
velocities the exact discrete displacement is x₀ cos(ticks θ) and the
velocity is −x₀ sin(θ) sin(ticks θ)/dt.

On SwiftShader 5.0.0, a software adapter, the largest component error over
these cases was below 3.05 × 10⁻⁵ against continuous motion and
2.73 × 10⁻⁷ against the discrete formula, with tolerances 5 × 10⁻⁵
and 10⁻⁵ in SI units. Heterogeneous chains up to 65,537 masses after
180 backwards ticks agreed with CPU values within 4.14 × 10⁻⁶.
Their tolerance is 2 × 10⁻⁵. The relative modified-energy drift must
stay below 2 × 10⁻⁵ for all these checks. A separate pulse test requires
component agreement within 2 × 10⁻⁶ at tile seams and both walls.
