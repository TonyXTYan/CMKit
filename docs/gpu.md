# GPU compute for CMKit

Work through the following phases in order in one draft pull request. Keep simulation independent of drawing, use an explicit device and preserve the dependency-free CPU entry points.

1. Shared WebGPU runtime, buffer ownership, reductions, prefix sums, sorting and benchmarks
2. N-body gravity, particle integration, spatial hashing and neighbour queries
3. SPH, PBF and DFSPH with moving walls and bottle coupling
4. Grid pressure projection, multigrid, Navier–Stokes and PIC/FLIP/APIC
5. 2D and 3D lattice Boltzmann, shallow water and compressible Euler
6. Parallel collision detection, rigid-body constraints, chains and deformable systems
7. Automatic backend selection, adapter profiling and numerical parity tests

Check each phase against an independent solution or CPU calculation. Record limits, units and tolerances. Separate compilation, batched simulation and readback times, and identify software adapters in every performance report. Hardware speed and frame rates require measurements on the target device.
