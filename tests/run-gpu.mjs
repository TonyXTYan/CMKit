// Optional Node checks for an actual WebGPU implementation. No runtime
// dependency is needed for the ordinary test suite.
import { pathToFileURL } from 'node:url';
import { describeGPU } from '../js/gpu.js';
import { validateRuntime } from './validate-gpu-runtime.mjs';
import { validateScan } from './validate-gpu-scan.mjs';
import { validateSort } from './validate-gpu-sort.mjs';
import { benchmarkGPU } from './benchmark-gpu.mjs';

const checks = {
  I: [validateRuntime, validateScan, validateSort],
  benchmark: [benchmarkGPU],
};

const [, , runtimePath, ...requested] = process.argv;
const phases = requested.length ? requested : Object.keys(checks).filter(key => key !== 'benchmark');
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
    await check(device);
    await device.queue.onSubmittedWorkDone();
    if (errors.length) throw new Error(errors.join('\n'));
    console.timeEnd(check.name);
  }
} finally {
  device.destroy();
}
