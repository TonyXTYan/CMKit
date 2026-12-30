import { createCPUNBody, createWebGPUNBody } from './gpu-nbody.js';
import { createCPUBoris, createWebGPUBoris } from './gpu-boris.js';
import { createCPUChain, createWebGPUChain } from './gpu-chain.js';
import { createCPURigid, createWebGPURigid } from './gpu-rigid.js';
import { createCPUDeformable, createWebGPUDeformable } from './gpu-deformable.js';
import { createBottleFlip3D } from './bottle3d.js';
import { createWebGPUBottleFlip3D } from './gpu-bottle.js';
import { fluidFactories } from './gpu-fluid-backends.js';
import { compareSimulationStates } from './gpu-parity.js';
import { benchmarkSimulation, describeGPU } from './gpu-timing.js';
import { gpuSimulation } from './gpu-simulation.js';

const matched = {
  nbody: [createCPUNBody,createWebGPUNBody],
  boris: [createCPUBoris,createWebGPUBoris],
  chain: [createCPUChain,createWebGPUChain],
  rigid: [createCPURigid,createWebGPURigid],
  deformable: [createCPUDeformable,createWebGPUDeformable],
  bottle3d: [createBottleFlip3D,createWebGPUBottleFlip3D],
};

function factories(kind,options,{device,wasm}) {
  if (typeof kind !== 'string' || !options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Expected a simulation name and its options');
  }
  if (options.wasm !== undefined) throw new TypeError('Pass wasm in the backend settings');
  if (kind !== 'bottle3d' && wasm !== undefined) throw new RangeError('Wasm applies only to bottle3d');
  if (kind === 'bottle3d' && options.dt !== undefined) throw new RangeError('A bottle tick is 1/60 second');
  let cpu, webgpu;
  if (Object.hasOwn(matched,kind)) {
    const [host,gpu] = matched[kind];
    cpu = () => host(options);
    webgpu = d => gpu(d,options);
  } else {
    ({ cpu,webgpu } = fluidFactories(kind,options));
  }
  return {
    cpu,
    wasm: wasm === undefined ? null : () => createBottleFlip3D({...options,wasm}),
    webgpu: device == null ? null : () => webgpu(device),
  };
}

function settings({ objective = 'interactive', allowSoftware = false, warmup = 1,
  samples = 5, batch = 4, minimumGain = 0.1, absolute, relative, device, wasm } = {}) {
  if (!['interactive','throughput'].includes(objective) || typeof allowSoftware !== 'boolean' ||
      !Number.isFinite(minimumGain) || minimumGain < 0 || minimumGain >= 1 ||
      ![warmup,samples,batch].every(Number.isSafeInteger) || warmup < 0 || samples < 1 || batch < 1 ||
      !Number.isSafeInteger((warmup+samples)*(batch+1)) ||
      [absolute,relative].some(x => x !== undefined && (!Number.isFinite(x) || x < 0))) {
    throw new RangeError('Invalid simulation profiling settings');
  }
  return { objective,allowSoftware,warmup,samples,batch,minimumGain,absolute,relative,device,wasm };
}

// A profile can favour the CPU even with a slightly faster alternative.
// Require the requested saving over CPU time before accepting an alternative.
export function selectMeasured(candidates,{ objective,minimumGain }) {
  const cost = c => objective === 'interactive' ? c.timing.stepAndSnapshotMs.p95 : c.timing.msPerTick.p50;
  const usable = candidates.filter(c => c.status === 'ok' && c.eligible &&
    Number.isFinite(cost(c)) && cost(c) >= 0);
  const cpu = usable.find(c => c.backend === 'cpu');
  if (!cpu) return { chosenBackend:null,reason:'No valid CPU reference for automatic selection' };
  const fastest = usable.reduce((best,c) => cost(c) < cost(best) ? c : best,cpu);
  if (usable.length === 1) return { chosenBackend:'cpu',reason:'CPU was the only eligible result' };
  const metric = objective === 'interactive' ? 'p95 step and snapshot' : 'median batched time per tick';
  if (fastest === cpu) return { chosenBackend:'cpu',reason:'CPU had the lowest '+metric };
  if (cost(fastest) > cost(cpu)*(1-minimumGain)) {
    return { chosenBackend:'cpu',reason:'Measured saving below the requested margin' };
  }
  return { chosenBackend:fastest.backend,reason:'Lowest '+metric+' after numerical checks' };
}

const message = error => error instanceof Error ? error.message : String(error);

// Validate two short-lived snapshots before spending time on a candidate.
// Use a separate fresh instance for the benchmark so every backend advances
// the same number of ticks, irrespective of warm-up and batch settings.
async function measure(kind,backend,create,config,reference) {
  const { absolute,relative,warmup,samples,batch } = config;
  const device = backend === 'webgpu' ? config.device : undefined;
  const end = (warmup+samples)*(batch+1);
  let worst;
  const checks = [];
  function parity() {
    return worst && { ...worst,checks,compared:checks.reduce((n,c) => n+c.compared,0) };
  }
  function compare(state,tick) {
    if (backend === 'cpu') reference.set(tick,state);
    const result = compareSimulationStates(kind,reference.get(tick),state,{absolute,relative});
    const check = { ...result,tick };
    checks.push(check);
    if (!worst || !result.ok || result.maxRatio > worst.maxRatio) worst = check;
    if (!result.ok && tick !== end) throw new RangeError(mismatch());
  }
  function mismatch() {
    return 'Numerical mismatch at tick '+worst.tick+' in '+worst.field;
  }
  let deviceError;
  const record = event => { deviceError ??= event.error; };
  device?.addEventListener?.('uncapturederror',record);
  try {
    const start = performance.now();
    const first = await create();
    let coldSetupMs;
    try {
      if (device) await device.queue.onSubmittedWorkDone();
      coldSetupMs = performance.now()-start;
      compare(await first.snapshot(),0);
      await first.step(1);
      compare(await first.snapshot(),1);
    } finally {
      await first.destroy?.();
    }
    if (deviceError) throw deviceError;
    const timing = await benchmarkSimulation(create,{device,warmup,samples,batch,
      check(state,tick) { if (tick === end) compare(state,tick); },
    });
    if (deviceError) throw deviceError;
    const result = { coldSetupMs,timing,parity:parity() };
    return worst.ok ? { ...result,status:'ok' } : { ...result,status:'mismatch',reason:mismatch() };
  } catch (error) {
    return { status:worst?.ok === false ? 'mismatch' : 'failed',reason:message(error),parity:parity() };
  } finally {
    device?.removeEventListener?.('uncapturederror',record);
  }
}

async function profile(kind,make,config,adapter,automatic) {
  const { objective,minimumGain,allowSoftware } = config;
  const candidates = [], reference = new Map();
  for (const backend of ['cpu','wasm','webgpu']) {
    const create = make[backend];
    if (backend === 'wasm' && kind !== 'bottle3d') continue;
    const software = backend === 'webgpu' && adapter?.software && !allowSoftware;
    let reason;
    if (!create) reason = backend === 'wasm' ? 'No Wasm module supplied' : 'No device supplied';
    else if (software && automatic) reason = 'Software adapter excluded from automatic selection';
    else if (backend !== 'cpu' && candidates[0].status !== 'ok') reason = 'No valid CPU reference';
    if (reason) {
      candidates.push({backend,status:'skipped',eligible:false,reason});
      continue;
    }
    const result = await measure(kind,backend,create,config,reference);
    const eligible = !software && result.status === 'ok';
    if (software && result.status === 'ok') result.reason = 'Software adapter measured for comparison only';
    candidates.push({backend,...result,eligible});
  }
  return { kind,adapter,objective,minimumGain,candidates,...selectMeasured(candidates,config) };
}

/** Compare fresh simulations on this machine. Supply a WebGPU device or
 * compiled bottle Wasm module to include it. Each candidate is destroyed. */
export async function profileSimulation(kind,options,preferences) {
  const config = settings(preferences);
  const make = factories(kind,options,config);
  const adapter = config.device == null ? null : describeGPU(config.device);
  return profile(kind,make,config,adapter,false);
}

/** Select once before starting. All returned simulations accept integer
 * ticks. No device is requested and a failed live step is never replayed. */
export async function createSimulation(kind,options,preferences = {}) {
  const config = settings(preferences);
  const make = factories(kind,options,config);
  let { backend = 'auto' } = preferences;
  let report = null, reason = 'Explicit backend';
  if (typeof backend !== 'string') throw new TypeError('Expected a backend name');
  if (backend === 'auto') {
    if (kind === 'bottle3d' && options.method === 'dfsph') {
      throw new RangeError('The DFSPH bottle needs an explicit webgpu backend and a device');
    }
    const adapter = config.device == null ? null : describeGPU(config.device);
    if (!make.wasm && (!adapter || (adapter.software && !config.allowSoftware))) {
      backend = 'cpu';
      reason = adapter ? 'Software adapter excluded from automatic selection' : 'No accelerator supplied';
    } else {
      report = await profile(kind,make,config,adapter,true);
      if (!report.chosenBackend) throw new RangeError(report.reason+' – '+report.candidates[0].reason);
      backend = report.chosenBackend;
      reason = report.reason;
    }
  }
  if (!Object.hasOwn(make,backend) || !make[backend]) {
    throw new RangeError('Expected cpu, a supplied webgpu device, or a supplied bottle3d wasm module');
  }
  let sim;
  try {
    sim = await make[backend]();
  } catch (error) {
    if (!report || backend === 'cpu') throw error;
    // The selected device may have been lost since the probe. No live
    // state has advanced yet, so the verified CPU factory is still safe.
    reason = 'Using CPU after '+backend+' initialisation failed – '+message(error);
    backend = 'cpu';
    sim = await make.cpu();
  }
  const life = gpuSimulation({ destroy:() => sim.destroy?.() },count => sim.step(count),() => sim.snapshot());
  return { backend,reason,profile:report,...life };
}
