// Optional GPU checks. The browser entry point accepts an existing device.
// The Node CLI can import Dawn from a separate temporary installation.
import { createLatticeBoltzmann3D, createWebGPULattice3D } from '../js/fluids.js';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function compare(device, options, batches, report) {
  const cpu = createLatticeBoltzmann3D(options);
  const gpu = await createWebGPULattice3D(device,options);
  const errors = { density: 0, u: 0, v: 0, w: 0, eddyViscosity: 0 };
  let massDrift = 0;
  const mass = cpu.snapshot().mass;
  try {
    const pending = gpu.snapshot();
    let busy = false;
    try { await gpu.step(); } catch (error) { busy = /previous operation/.test(error.message); }
    await pending;
    check(busy, 'Concurrent WebGPU operations should fail');
    for (const batch of batches) {
      cpu.step(batch);
      await gpu.step(batch);
      const a = cpu.snapshot(), b = await gpu.snapshot();
      check(a.time === b.time, 'Mismatched batch time');
      check(a.solid.every((v,i) => b.solid[i] === v), 'Mismatched mask');
      for (const key of Object.keys(errors)) {
        for (let k = 0; k < a[key].length; k++) {
          errors[key] = Math.max(errors[key],Math.abs(a[key][k]-b[key][k]));
        }
      }
      massDrift = Math.max(massDrift,Math.abs(b.mass/mass-1));
    }
    report({ shape: [options.nx,options.ny,options.nz], cs: options.smagorinsky,
      obstacleBoundary: options.obstacleBoundary ?? 'halfway',
      ticks: batches.reduce((a,b) => a+b,0), errors, massDrift });
    check(Object.values(errors).every(x => x < 2e-5) && massDrift < 1e-5, 'WebGPU lattice mismatch');
  } finally {
    gpu.destroy();
  }
  let closed = false;
  try { await gpu.snapshot(); } catch (error) { closed = /destroyed/.test(error.message); }
  check(closed,'WebGPU snapshot succeeded after destroy');
}

export async function validateWebGPU(device, report = console.log) {
  for (const obstacleBoundary of ['halfway','interpolated']) for (const smagorinsky of [0,0.18]) {
    await compare(device, {
      nx: 16, ny: 12, nz: 10, smagorinsky, periodic: [true,false,false], obstacleBoundary,
      velocity: (x,y,z) => [Math.cos(y)*0.01,Math.sin(z)*0.02,Math.cos(x)*0.03],
      solid: (x,y,z) => Math.hypot(x-7,y-4,z-5) < 2, acceleration: [1e-5,-1e-6,0],
    }, [0,1,2,12,65,500], report);
  }
  // Non-unit density and a workgroup with only one live invocation.
  await compare(device, { nx: 7, ny: 11, nz: 5, density: 1.2, relaxationTime: 0.64,
    velocity: (x,y,z) => [0.01*Math.sin(y),0.03*Math.cos(z),0.02*Math.sin(x)],
    smagorinsky: 0.14 }, [3,6,20], report);

  const fast = await createWebGPULattice3D(device, {
    nx: 4, ny: 4, nz: 4, acceleration: [0.11,0,0],
  });
  try {
    let caught = false;
    try { await fast.step(6); } catch (e) { caught = e instanceof RangeError; }
    check(caught,'GPU did not flag excessive lattice speed');
  } finally {
    fast.destroy();
  }
}

async function timeLattice(sim, label, n, report) {
  const samples = [];
  try {
    await sim.step(8);
    await sim.snapshot();
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      await sim.step();
      const state = await sim.snapshot();
      samples.push(performance.now()-start);
      check(state.time === 9+i && state.kineticEnergy > 0, 'Invalid timed state');
    }
    samples.sort((a,b) => a-b);
    const start = performance.now();
    await sim.step(64);
    const batched = (performance.now()-start)/64;
    check((await sim.snapshot()).time === 112,'Batch did not complete');
    report({ label, n, meanMs: samples.reduce((a,b) => a+b)/samples.length,
      p95Ms: samples[37], batchedMsPerTick: batched, millionSitesPerSecond: n**3/batched/1000 });
  } finally {
    sim.destroy?.();
  }
}

export async function benchmarkLattices(device, report = console.log) {
  for (const n of [16,24,32]) {
    const k = 2*Math.PI/n;
    const options = { nx: n, ny: n, nz: n, relaxationTime: 0.56, smagorinsky: 0.18,
      velocity: (x,y,z) => [0.05*Math.sin(k*x)*Math.cos(k*y)*Math.cos(k*z),
        -0.05*Math.cos(k*x)*Math.sin(k*y)*Math.cos(k*z),0] };
    await timeLattice(createLatticeBoltzmann3D(options),'CPU',n,report);
    await timeLattice(await createWebGPULattice3D(device,options),'WebGPU',n,report);
  }
}

if (typeof process !== 'undefined' && process.versions?.node && process.argv[1]) {
  const { pathToFileURL } = await import('node:url');
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    let gpu = globalThis.navigator?.gpu;
    if (!gpu || process.argv[2]) {
      const runtime = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : 'webgpu');
      Object.assign(globalThis,runtime.globals);
      gpu = runtime.create([]);
    }
    const adapter = await gpu.requestAdapter();
    if (!adapter) throw new Error('No WebGPU adapter available');
    console.log(process.version, adapter.info.description, adapter.info.architecture);
    const device = await adapter.requestDevice();
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    try {
      await validateWebGPU(device);
      await benchmarkLattices(device);
      check(!errors.length,errors.join('\n'));
    } finally {
      device.destroy();
    }
  }
}
