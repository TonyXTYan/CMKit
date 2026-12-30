# Bottle wall contacts on WebGPU

The particle drift kernel uses the same sealed [500 mL shell](bottle3d.md)
and particle-centre profile as the CPU solver. Its input is the shell
pose **after** free motion over the substep. Work in SI units, with world
y upwards and the bottle's local +y pointing from base to cap.

## Drift and geometry

One invocation advances each particle. For substep length Δt and downward
gravity g the displacement is Δt(v − gΔt eᵧ/2), followed by the velocity
increment −gΔt eᵧ. For a zero substep the kernel leaves all buffers alone.
This lets a simulation batch contain unused substeps at the end.

The scalar-first quaternion gives the direction a of the bottle axis in
world coordinates. For a particle at offset x from the new shell centre,
the problem reduces to the meridional plane with coordinates y = a·x
and r = |x − ya|. The closest point retains the particle's azimuth.
Offsetting the wall inwards by half a particle spacing gives 13 straight
sections joined by five circular arcs, with a disc at each end.

First clip the height to the end discs and r to the inset radius there.
This gives an upper bound for the distance. For each nearby line segment
find its orthogonal projection and clamp to the segment. For an arc,
project from its centre onto the circle if the result lies on the arc.
Its endpoints are included in the neighbouring segments. When a line's
perpendicular foot and the adjacent endpoint have nearly identical
distances in single precision, favour the perpendicular foot. The shortest
correction, expressed in world coordinates, supplies both a displacement
and an inward unit normal. Corrections of 2⁻²⁶ m or less, about 15 nm,
are treated as tangencies. This is twice the binary32 spacing at 0.1 m.
Precision also depends on the world position, so keep the flight close
to the coordinate origin.

The kernel records the two vectors separately for each particle. It leaves
the drifted position uncorrected so the coupled solver can evaluate the
impulse lever arm before applying the correction. A particle inside the
cavity has two zero vectors. The test is discrete and cannot determine
the time of impact during a long substep.

## Numerical checks

[The device comparison](../tests/validate-gpu-cavity.mjs) exercises all
wall sections, the ends, on-axis points and overshoots at radial speeds
above 90 m/s. Those speeds test projection outside normal throw conditions.
It checks four spacings across the supported range, three orientations,
uniform gravity, unchanged spare components, zero steps and tangency.

Among 2,136 samples, 1,476 need a correction. Compare the displacement
and normal to the double-precision CPU projection at the drifted GPU
position. Independently check the corrected centre's distance from each
original frustum and end disc. The minimum must be half a spacing.

| Maximum error | Test bound | Dawn on SwiftShader (software) |
| --- | ---: | ---: |
| Displacement norm difference | 5 × 10⁻⁷ m | 2.92 × 10⁻⁸ m |
| Unit normal vector difference | 5 × 10⁻⁴ | 1.38 × 10⁻⁵ |
| Distance from original wall | 10⁻⁷ m | 1.32 × 10⁻⁸ m |

These bounds apply to individual projections in this test. Repeated
impacts and shell feedback can amplify small rounding differences.
