// Optional Node checks for an actual WebGPU implementation. No runtime
// dependency is needed for the ordinary test suite.
import { pathToFileURL } from 'node:url';
import { describeGPU } from '../js/gpu.js';
import { validateRuntime } from './validate-gpu-runtime.mjs';
import { validateScan } from './validate-gpu-scan.mjs';
import { validateSort } from './validate-gpu-sort.mjs';
import { benchmarkGPU } from './benchmark-gpu.mjs';
import { validateBoris } from './validate-gpu-boris.mjs';
import { validateNBody } from './validate-gpu-nbody.mjs';
import { validateNeighbours } from './validate-gpu-neighbours.mjs';
import { benchmarkNBody } from './benchmark-gpu-nbody.mjs';
import { benchmarkNeighbours } from './benchmark-gpu-neighbours.mjs';
import { validateBottle, validateFlights } from './validate-gpu-bottle.mjs';
import { validateCavity } from './validate-gpu-cavity.mjs';
import { validateParticleKernel } from './validate-gpu-kernel.mjs';
import { validateParticleFluid } from './validate-gpu-particle.mjs';
import { validateFlow2D } from './validate-gpu-flow2d.mjs';
import { validateHybrid } from './validate-gpu-hybrid.mjs';
import { validateMultigrid } from './validate-gpu-multigrid.mjs';
import { validateProjection } from './validate-gpu-projection.mjs';
import { validateLattice2D } from './validate-gpu-lattice2d.mjs';
import { validateWebGPU, benchmarkLattices } from './validate-webgpu.mjs';
import { validateShallowWater } from './validate-gpu-shallow.mjs';
import { validateEuler } from './validate-gpu-euler.mjs';
import { validateContacts } from './validate-gpu-contacts.mjs';
import { validateChain } from './validate-gpu-chain.mjs';
import { validateRigid } from './validate-gpu-rigid.mjs';
import { validateDeformable } from './validate-gpu-deformable.mjs';
import { benchmarkContacts } from './benchmark-gpu-contacts.mjs';
import { validateFluidBackends } from './validate-gpu-fluid-backends.mjs';
import { validateSelection } from './validate-gpu-selection.mjs';

const checks = {
  I: [validateRuntime, validateScan, validateSort],
  II: [validateBoris, validateNBody, validateNeighbours],
  III: [validateCavity, validateParticleKernel, validateParticleFluid, validateBottle],
  IV: [validateMultigrid, validateProjection, validateFlow2D, validateHybrid],
  V: [validateLattice2D, validateWebGPU, validateShallowWater, validateEuler],
  VI: [validateContacts, validateRigid, validateChain, validateDeformable],
  VII: [validateFluidBackends, validateSelection],
  flight: [validateFlights],
  lattice: [benchmarkLattices],
  benchmark: [benchmarkGPU, benchmarkNBody, benchmarkNeighbours, benchmarkContacts],
};

const [, , runtimePath, ...requested] = process.argv;
const phases = requested.length ? requested : Object.keys(checks).filter(key => /^[IVX]+$/.test(key));
if (phases.some(name => !Object.hasOwn(checks, name))) {
  throw new Error('Choose from ' + Object.keys(checks).join(', '));
}
let gpu = globalThis.navigator?.gpu;
if (runtimePath && runtimePath !== '-') {
  const runtime = await import(pathToFileURL(runtimePath).href);
  Object.assign(globalThis, runtime.globals);
  gpu = runtime.create([]);
}
const adapter = await gpu?.requestAdapter();
if (!adapter) throw new Error('No WebGPU adapter. See docs/gpu.md for optional runtime instructions.');
const device = await adapter.requestDevice();
const errors = [];
device.addEventListener('uncapturederror', event => errors.push(event.error.message));
try {
  console.log(process.version, describeGPU(device));
  for (const phase of phases) for (const check of checks[phase]) {
    console.time(check.name);
    const result = await check(device);
    if (result !== undefined) console.log(result);
    await device.queue.onSubmittedWorkDone();
    if (errors.length) throw new Error(errors.join('\n'));
    console.timeEnd(check.name);
  }
} finally {
  device.destroy();
  // Retain the native runtime through the final device operation.
  gpu = null;
}
