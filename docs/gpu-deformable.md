# Deformable networks on WebGPU

`createCPUDeformable(options)` and
`await createWebGPUDeformable(device, options)` advance 3D point masses with
extended position-based dynamics (XPBD). Use distance constraints for
springs, triangle areas for cloth and signed tetrahedral volumes for
solids. Combine them to control shear and extension. An isolated area or
volume constraint allows large shape changes at constant area or volume.

## Example

Compress a tetrahedron with a fixed base. Its natural height is 1 m,
its initial height is 0.8 m, and the 2 kg apex rises to 0.9 m in the first
0.1 s tick. The resulting pressure is about 120 Pa.

```js
import { createWebGPUDeformable } from '@tonyxtyan/cmkit/gpu';

async function releaseTetrahedron(device) {
  const rest = 1/6, volumeCompliance = 0.01/72;
  const sim = await createWebGPUDeformable(device, {
    positions: [[0,0,0], [1,0,0], [0,1,0], [0,0,0.8]],
    pinned: [0,1,2], masses: 2, acceleration: [0,0,0], dt: 0.1,
    tetrahedra: [[0,1,2,3,rest]], volumeCompliance,
  });
  try {
    await sim.step();
    const { positions, volumes } = await sim.snapshot();
    return { height: positions[3][2], pressure: (rest-volumes[0])/volumeCompliance };
  } finally {
    sim.destroy();
  }
}
```

## Geometry and materials

Supply `positions` in metres and optional `velocities` in m/s as arrays of
[x,y,z] triples. Velocities default to zero. Give `masses` in kg as a
scalar (default 1) or one value per node. The indices in `pinned` prescribe
constant initial velocities even under loading. Zero velocity holds a
node fixed. All other nodes experience uniform `acceleration` in m/s²
(default [0,−9.81,0]).

| List | Indices per row | Rest quantity | Default compliance option | Unit of compliance |
| --- | ---: | --- | --- | --- |
| `edges` | 2 | Length (m) | `distanceCompliance` | s²/kg |
| `triangles` | 3 | Area (m²) | `areaCompliance` | m² s²/kg |
| `tetrahedra` | 4 | Signed volume (m³) | `volumeCompliance` | m⁴ s²/kg |

Each optional list contains rows of distinct zero-based indices. Append
a rest quantity and optionally a compliance to override the defaults.
For example, `[0,1,1.5,0.01]` sets a 1.5 m spring of stiffness 100 N/m.
Use `undefined` for the rest quantity to take it from the initial geometry.
Compliance defaults to zero for a hard constraint. Each set of vertices
may occur only once per list. Supply edges explicitly, including diagonals
where needed. A fully pinned constraint must start at rest and translate
uniformly.

For vertices a,b,c,d the signed volume V equals
((b−a) × (c−a)) · (d−a) / 6. Swapping two indices reverses its sign.
Keep the same winding for the rest and deformed states. Negative winding
is valid. For positive volume compliance c, the pressure conjugate to
physical volume is (|V₀| − |V|)/c, positive under compression. For small
dilations and bulk modulus K, choose c = |V₀|/K per tetrahedron.

Optional `plane: { normal: [0,1,0], offset: 0 }` supports the half-space
n · x ≥ offset. The solver normalises n and measures the offset in metres.
Start all points in that half-space. The plane stops incoming normal
motion without friction or rebound. The model has no thickness, bending
law, inter-object collision or self-contact.

## Stepping and diagnostics

Give the fixed tick duration `dt` in seconds. Call `step(ticks = 1)` then
`snapshot()`, awaiting each operation on WebGPU. Call `destroy()` after use.
Snapshots copy positions, velocities, masses, pins, `time`, `dt`, `iterations`,
the number of `colours`, and `lengths`, `areas`, `volumes` in input order.
`maxError` reports the largest absolute `distance`, `area` and `volume`
deviations from rest and the maximum `plane` penetration. Compliant
constraints can remain stretched at equilibrium.

`momentum`, `angularMomentum` about the origin and `kineticEnergy` include
the prescribed masses. `elasticEnergy` sums C²/(2c) for positive
compliances, with C the signed deviation from rest. Pins and contact
can exchange momentum with the network. The implicit update dissipates
energy and can change angular momentum.

Each tick predicts velocities and positions by symplectic Euler. For
each constraint take its gradients gᵢ, inverse masses wᵢ (zero on pins)
and α = c/Δt². Start its multiplier λ at zero for each tick. Each sweep
increments λ by (−C − αλ)/(Σ wᵢ |gᵢ|² + α), adds wᵢ gᵢ Δλ to positions
and adds the corresponding increment divided by Δt to velocities. Plane
corrections accumulate unilaterally at the end of each sweep.
`iterations` selects 1–256 sweeps (default 8).

The solver colours constraints in input order, starting with edges,
then triangles and tetrahedra. Within a colour each node has at most one
writer. Networks fitting 16 KiB of shared node and multiplier storage use
one workgroup per tick. Larger networks dispatch each colour separately
with 128 lanes per workgroup, so high-valence meshes cost more.
Only a four-byte fault flag returns per positive step call until a snapshot.

## Limits and validation

Allow at most 2²⁰ points and 2²¹ constraints. Each device buffer must fit
the adapter limits. Position, velocity, acceleration and plane input
components have magnitude at most 10⁶. Mass ranges from 10⁻⁸ to 10⁸ kg
and Δt from 10⁻⁷ to 1 s. Compliance is at most 10¹⁰ and nonzero α must
be at least 2⁻¹²⁶. Initial and rest magnitudes are between 10⁻⁶ᵈ and
10⁶ᵈ for dimension d = 1, 2 or 3 of the measure.

Keep the mesh near the origin and avoid thin slivers. WebGPU uses
single precision and rejects initial coordinate rounding that changes
a measure by more than 1%. The current-to-rest ratio must exceed 10⁻⁶
at setup, when solving each constraint and at the end of each tick.
These discrete checks cannot catch every transient collapse or crossing.
Limit travel per tick relative to the smallest altitude, reduce Δt and
increase sweeps for strongly loaded meshes. An inversion, detected
collapse, prescribed point crossing the plane by more than 10⁻⁷ m or
out-of-range state invalidates the solver. Destroy it and recreate it
from valid geometry.

[CPU tests](../tests/gpu-deformable.test.mjs) check the implicit spring
response, equilibrium under gravity, momentum, plane impact and signed
volume. For the 6 × 5 anchored cloth after eight 0.01 s ticks, increasing
sweeps from one to twelve reduces maximum edge error from 12.61 mm to
0.752 mm. [Device tests](../tests/validate-gpu-deformable.mjs) compare
against the CPU and analytic solutions. Errors below are maximum absolute
component differences measured on Dawn with the SwiftShader software adapter.

| Test | Error | Test limit |
| --- | ---: | ---: |
| Opposite signed volumes after one tick (m³) | 3.98 × 10⁻⁹ | 10⁻⁷ |
| 6 × 5 cloth position after eight ticks (m) | 5.85 × 10⁻⁸ | 10⁻⁵ |
| 6 × 5 cloth velocity (m/s) | 2.33 × 10⁻⁵ | 2 × 10⁻⁴ |
| 35 × 33 cloth on a plane after three ticks (m) | 4.25 × 10⁻⁷ | 2 × 10⁻⁵ |
| 35 × 33 cloth velocity (m/s) | 1.17 × 10⁻⁴ | 5 × 10⁻⁴ |
