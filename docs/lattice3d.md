# Three-dimensional flow on CPU and WebGPU

Use this isothermal D3Q19 lattice for a low-Mach fluid filling the space
around fixed obstacles. Both backends accept the same initial data.
The CPU uses JavaScript doubles. WebGPU uses single precision and requires
an existing device. Importing CMKit never requests an adapter.

```js
import { createLatticeBoltzmann3D, createWebGPULattice3D } from '@tonyxtyan/cmkit/fluids';

const n = 16, k = 2*Math.PI/n;
const options = {
  nx: n, ny: n, nz: n, relaxationTime: 0.56, smagorinsky: 0.18,
  velocity: (x,y,z) => [0.05*Math.sin(k*x)*Math.cos(k*y)*Math.cos(k*z),
    -0.05*Math.cos(k*x)*Math.sin(k*y)*Math.cos(k*z), 0],
};
const cpu = createLatticeBoltzmann3D(options);
cpu.step(50);
console.log(cpu.snapshot().kineticEnergy);

async function runOnDevice(device) {
  const gpu = await createWebGPULattice3D(device, options);
  try {
    await gpu.step(50);
    return (await gpu.snapshot()).kineticEnergy;
  } finally {
    gpu.destroy();
  }
}
```

## Controls and fields

Use [lattice units](lattice-boltzmann.md) with spacing and tick duration
one. Give integer `nx, ny, nz` of at least three, with at most 2²¹ sites
in total. Device limits can be smaller. The GPU uses four buffers of
76 bytes per site each, including the link table and a staging buffer.
Allow extra host memory for initialisation and snapshots.

| Option | Default | Meaning |
| --- | --- | --- |
| `density` | 1 | Uniform initial density ρ₀ |
| `velocity(x,y,z)` | [0,0,0] | Initial components at cell centres (i+½, j+½, k+½) |
| `solid(x,y,z)` | false | Boolean mask for stationary obstacles |
| `obstacleBoundary` | 'halfway' | Use 'interpolated' for [curved walls](lattice-boltzmann.md#curved-obstacles) |
| `periodic` | [true,true,true] | Wrap each axis independently, otherwise use halfway bounce-back |
| `acceleration` | [0,0,0] | Constant body acceleration a |
| `relaxationTime` | 0.8 | τ₀ > ½, giving molecular kinematic viscosity ν = (τ₀ − ½)/3 |
| `smagorinsky` | 0 | Dimensionless Cₛ in [0,1], zero disables the eddy viscosity |

`step(ticks = 1)` takes a non-negative integer. `snapshot()` returns
`nx, ny, nz, time` and copies of `density, pressure, u, v, w, eddyViscosity`
and `solid` at index i + nx(j + ny k). Fields on masked sites are zero.
It also gives total `mass, momentum, kineticEnergy`, the constant
`kinematicViscosity` and `maxMach`. Pressure is ρ/3 and the sound speed
is 1/√3. Keep Mach numbers small. A collision or snapshot rejects a speed
of 0.3 or more. That guard is well above the range for accurate
near-incompressible flow. Relaxation times near ½ can be unstable.

On WebGPU await each operation before starting the next. A step dispatches
one collision and streaming pass per tick, alternating buffers. Only a
four-byte failure flag is read back per batch of up to 256 ticks.
A snapshot reads all 19 populations per site and computes the diagnostics
on the host. After a failed batch, discard the solver. Call `destroy()`
to release its buffers. The caller retains the device.

For interpolated walls an extra dispatch per tick corrects the reflected
populations. The wall table takes 16 bytes per corrected link. A single
invocation handles all corrections to the same site's rest population.
It reads only uncorrected neighbours. The tests check this independence
including across periodic seams.

## Collision and eddy viscosity

The velocity set contains rest, six axial and twelve face-diagonal
directions e with respective weights 1/3, 1/18 and 1/36. Use the quadratic
equilibrium and Guo acceleration from the [2D method](lattice-boltzmann.md)
with one BGK relaxation time τ. A precomputed table sends each outgoing
population to its neighbour or reverses it at a wall. Each destination
has exactly one writer. The GPU stores fᵢ − wᵢρ₀ to retain small momentum
changes in single precision. The equilibrium and density use the same shift.

The optional Smagorinsky model uses one cell as the filter width. Compute
the non-equilibrium momentum flux including the half-step force correction

Π = Σᵢ fᵢ eᵢ⊗eᵢ − ρ(I/3 + u⊗u) + ρ(u⊗a + a⊗u)/2.

Remove the isotropic part, Π′ = Π − I tr(Π)/3, and set
M = √(2 Π′∶Π′), where the contraction sums all nine squared entries.
The local strain rate magnitude is 3M/(2ρτ). Multiplying it by Cₛ² gives
the eddy viscosity νₜ. Solving τ = τ₀ + 3νₜ gives the positive root

τ = (τ₀ + √(τ₀² + 18 Cₛ² M/ρ))/2.

This closure adds dissipation at large strain. There is no wall damping
or dynamic coefficient calibration. Validate it for the intended flow
before interpreting turbulent loads. The lattice has no air–water interface.
Use the [particle methods](particle-fluid.md) for splashes and sloshing.

## Physical checks

`tests/lattice3d.test.mjs` checks uniform acceleration, mass and momentum,
and the single-writer property of the streaming table. A diagonal shear
wave with u = −v = 0.02 sin(k(x+y+z)), w = 0, k = 2π/N decays by
exp(−3νk²t). At t = N²/16 ticks and ν = 0.1 the maximum velocity error
fell from 0.001534 at N = 8 to 0.000181 at N = 24. The test requires
errors below 0.11/N². It also checks νₜ against an independently summed
shear stress to 10⁻¹¹. For the periodic Taylor–Green example above at
N = 12, energy after 50 ticks fell from 0.07823 with Cₛ = 0 to 0.07406
with Cₛ = 0.18. The initial energy was 0.54 in both cases.

Run `node tests/validate-pipe.mjs` for an independent test of forcing
and wall placement. Use a pipe D sites across inside a one-cell solid
rim, three periodic planes
along z, density one, ν = 0.1 and acceleration 4ν × 0.04/(D/2)². Start
from [Hagen–Poiseuille flow](fluids.md) and measure the deviation after
3D² ticks. Maximum speed changes over the final D² ticks were below
2 × 10⁻⁵. Compare the discrete profile in relative L² norm at fluid sites
and integrate the flux by summing axial speeds over one plane.

| D | Profile, halfway | Profile, interpolated | Flux, halfway | Flux, interpolated |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 3.90% | 1.177% | +2.55% | −0.241% |
| 12 | 7.51% | 1.075% | −7.61% | −1.003% |
| 16 | 3.51% | 0.188% | +3.76% | +0.213% |
| 20 | 2.93% | 0.250% | −2.40% | −0.207% |
| 24 | 4.07% | 0.299% | −4.23% | −0.317% |
| 32 | 0.84% | 0.057% | +0.28% | −0.026% |

The tests bound the halfway errors by 8%, tightened to 1% and 0.5% at
D = 32. The interpolated errors must be at least three times smaller
and below 0.1% and 0.05% at D = 32. Relative mass drift must stay below
10⁻¹¹. Results vary with the wall location. Check several resolutions.

The exact flow is purely axial. At D = 8 with interpolated walls,
the numerical transverse speed peaked at 1.80 × 10⁻⁵. Halving the
target centre speed to 0.02 reduced this to 4.49 × 10⁻⁶. The test
bounds the first by 2 × 10⁻⁵ and the second by 26% of the first.
The net transverse momentum stayed within 10⁻¹¹ of zero.

## Optional WebGPU checks

In a WebGPU environment import `validateWebGPU` and `benchmarkLattices`
from [the test module](../tests/validate-webgpu.mjs) and await each with
a device. In Node with a compatible adapter, the Dawn runtime can be
installed separately in a temporary directory.

```sh
runtime=$(mktemp -d)
npm install --prefix "$runtime" --no-audit --no-fund webgpu
node tests/validate-webgpu.mjs "$runtime/node_modules/webgpu/index.js"
```

The comparison covers forced flow past a sphere in a 16 × 12 × 10 box
with solid sides and periodic x for 580 ticks, with Cₛ = 0 and 0.18,
using both halfway and interpolated obstacle boundaries.
It also checks a non-unit background density on a 7 × 11 × 5 grid, a
partial workgroup, batching, invalid speeds and resource handling.
The thresholds are 2 × 10⁻⁵ absolute difference for density, each velocity
component and eddy viscosity, and 10⁻⁵ relative drift for mass.

On Linux x64 with an AMD EPYC 9V74, Node 24.22.3, Dawn via webgpu 0.6.2
and SwiftShader 5.0.0, all field differences were below 7 × 10⁻⁹.
Peak relative mass drift in the 580-tick run with Cₛ = 0.18 was
2.1 × 10⁻¹⁰. SwiftShader is a **software adapter**. Hardware WebGPU
performance remains unmeasured.

For the periodic Taylor–Green example, warm up with eight ticks and a
snapshot. Time 40 individual steps, each including a full snapshot. Then
time one batch of 64 ticks, excluding the snapshot. Each number below is
the median of that statistic across three runs, in milliseconds.

| Grid | Backend | Mean step + snapshot | 95th percentile | Batch per tick |
| ---: | --- | ---: | ---: | ---: |
| 16³ | CPU | 4.15 | 7.20 | 1.89 |
| 16³ | WebGPU on SwiftShader | 13.73 | 31.70 | 5.77 |
| 24³ | CPU | 19.13 | 38.51 | 6.49 |
| 24³ | WebGPU on SwiftShader | 45.51 | 97.45 | 19.94 |
| 32³ | CPU | 42.17 | 76.02 | 21.83 |
| 32³ | WebGPU on SwiftShader | 90.63 | 184.50 | 42.09 |

The 32³ WebGPU batch cost ranged from 34.45 to 46.70 ms per tick on
this shared host. These measurements exclude shader compilation, setup
and drawing. A lattice tick advances one lattice time unit. The physical
scaling may require multiple ticks per displayed frame.
