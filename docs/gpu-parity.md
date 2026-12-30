# Comparing simulation snapshots

Use `compareSimulationStates(kind, reference, actual, options)` to check
two snapshots at the same instant. It runs on the host without a WebGPU
device. Keep particle order, reference frames, units and step batches
consistent. For example, `wallImpulse` covers the most recent positive
batch in the [particle adapters](gpu-fluid-backends.md).

```js
import { compareSimulationStates } from '@tonyxtyan/cmkit/gpu';

const a = { time: 1, q: [[2]], v: [[0]] };
const b = { time: 1, q: [[2.000001]], v: [[0]] };
const check = compareSimulationStates('nbody', a, b);
console.log(check.ok, check.field, check.maxRatio); // true, q[0][0], about 0.017
```

For each finite pair `x, y` the check divides `abs(x - y)` by
`absolute + relative * max(abs(x), abs(y))`. A ratio up to and including
one passes. At zero allowance equality scores zero and a difference
scores infinity. Supply finite, non-negative `absolute` or `relative`
to replace that term across all floating fields. Both zero request
exact numerical equality. Invalid tolerances and unknown kinds throw
`RangeError`.

- `ok` requires all compared fields to pass. `compared` counts completed
  scalar checks, including exact comparisons.
- `field` identifies the first component attaining `maxRatio` and is
  empty for identical states. `maxError` is the largest raw absolute
  difference. Its units depend on the component and its location can
  differ from `field`. Use `maxRatio` to judge agreement across fields.
- Missing data, non-finite numbers, differing array shapes or incompatible
  dimensions stop the comparison with `ok: false`, the affected path and
  both maxima set to infinity. The same applies to an unequal mask, pinned
  index, lattice tick, contact flag or presence of optional state such as
  a first impact. Tolerance overrides cannot relax those checks.

The comparison covers physical fields and shared diagnostics, including
mass, momentum and energy where reported. It accepts ordinary and typed
arrays. For orientations it flips the sign of one quaternion when their
dot product is negative, then compares the four components. It ignores
backend-specific metadata, iteration counts, substeps and colouring.

## Default tolerances

The relative term is 2 × 10⁻⁵. For elapsed seconds and hybrid grid time
and step size, the absolute term is zero and the relative term is 10⁻¹⁰
to allow for repeated addition of the time step. Each other absolute
floor applies in the component's native units, including quantities per
unit depth in planar fluids and lattice units for lattice Boltzmann.

| Kind | Absolute floor | Field-specific absolute floors |
| --- | ---: | --- |
| `nbody` | 2 × 10⁻⁵ | |
| `boris` | 10⁻⁴ | |
| `bottle3d` | 10⁻⁴ | Velocities 0.002 m/s, spin 0.015 rad/s, orientation 0.0002, impact time 0.001 s |
| `particle` | 10⁻⁵ | Velocity 10⁻⁴ m/s, densities 0.005 kg/m³, compression rates 0.005 s⁻¹ |
| `flow2d` | 5 × 10⁻⁶ | Pressure 0.001 Pa, maximum divergence 5 × 10⁻⁵ s⁻¹ |
| `hybrid2d` | 2 × 10⁻⁵ | Positions 2 × 10⁻⁶ m, affine derivatives 2 × 10⁻⁴ s⁻¹, pressure 0.1 Pa, maximum divergence 5 × 10⁻⁵ s⁻¹ |
| `lattice2d`, `lattice3d` | 2 × 10⁻⁵ | |
| `shallow` | 10⁻⁵ | |
| `euler`, `chain` | 2 × 10⁻⁵ | |
| `rigid` | 3 × 10⁻⁵ | |
| `deformable` | 2 × 10⁻⁵ | Velocity 0.0005 m/s |

These empirical thresholds come from the solver validation cases and
[short profiling runs](gpu-profile.md). The larger allowances for
pressure and velocity derivatives account for division by small time
steps or grid spacing. For the 13 reference workloads, CPU and WebGPU
on SwiftShader 5.0.0 agreed at ticks 0, 1 and 30. The highest ratio
was 0.24 for a bottle orientation component at tick 30. Repeating
the flight with the faster spin [2, 1, 25] rad/s gave a ratio of 84
at `particles.z[2]` on tick 30.

Agreement is local to the tested case and horizon. Individual trajectories
can diverge after small changes in the timing of wall impulses. Check
conservation, collision clearance and convergence separately before
drawing physical conclusions. The [unit tests](../tests/gpu-parity.test.mjs)
cover shape errors, tolerance boundaries, quaternion signs and altered
values in each supported state.
