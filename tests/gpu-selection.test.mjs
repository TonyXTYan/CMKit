import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, profileSimulation, compareSimulationStates } from '@tonyxtyan/cmkit/gpu';
import { selectMeasured } from '../js/gpu-selection.js';
import { profileCase, profileSuite } from './profile-gpu.mjs';

const inertial = { q:[[1]],v:[[2]],m:[1],dt:0.125,G:0 };
const probes = { warmup:0,samples:1,batch:1 };

test('selection compares p95 latency or median throughput, observes the margin and vetoes failed profiles', () => {
  function result(backend,p95,p50) {
    return { backend,eligible:true,status:'ok',timing:{stepAndSnapshotMs:{p95},msPerTick:{p50}} };
  }
  const cpu = result('cpu',10,5), wasm = result('wasm',9,4.8), gpu = result('webgpu',20,2);
  const fast = { objective:'interactive',minimumGain:0.1 };
  const batch = { ...fast,objective:'throughput' };
  const choose = (items,options=fast) => selectMeasured(items,options).chosenBackend;
  assert.equal(choose([cpu,wasm,gpu]),'wasm');
  assert.equal(choose([cpu,wasm,gpu],batch),'webgpu');
  assert.equal(choose([cpu,wasm,gpu],{...fast,minimumGain:0.11}),'cpu');
  assert.equal(choose([cpu,wasm,{...gpu,eligible:false}],batch),'cpu');
  assert.equal(choose([cpu,{...gpu,status:'mismatch'}],batch),'cpu');
  assert.equal(choose([cpu,result('webgpu',0,NaN)],batch),'cpu');
  assert.equal(choose([cpu,result('webgpu',10,2)],{...fast,minimumGain:0}),'cpu');
  assert.equal(choose([{...cpu,status:'failed'},gpu]),null);
});

test('a CPU-only selection starts at zero, accepts integer ticks and owns its lifecycle', async () => {
  const sim = await createSimulation('nbody',inertial);
  assert.equal(sim.backend,'cpu');
  assert.equal(sim.profile,null);
  assert.equal((await sim.snapshot()).time,0);
  await assert.rejects(sim.step(0.25),RangeError);
  await sim.step(0);
  const pending = sim.step(5);
  await assert.rejects(sim.snapshot(),/previous/);
  await pending;
  const state = await sim.snapshot();
  assert.equal(state.time,5/8);
  assert.deepEqual(state.q,[[2.25]]);
  state.q[0][0] = 88;
  assert.equal((await sim.snapshot()).q[0][0],2.25);
  sim.destroy();
  sim.destroy();
  await assert.rejects(sim.step(),/destroyed/);
  await assert.rejects(sim.snapshot(),/destroyed/);
  assert.equal(inertial.q[0][0],1);
});

test('software is skipped automatically, unusable hardware is reported, no live state is advanced', async () => {
  const device = { queue:{async onSubmittedWorkDone() {}},adapterInfo:{description:'SwiftShader'} };
  const sim = await createSimulation('nbody',inertial,{device});
  assert.equal(sim.backend,'cpu');
  assert.match(sim.reason,/Software/);
  assert.equal(sim.profile,null);
  sim.destroy();
  device.adapterInfo = {vendor:'Unidentified'};
  const fallback = await createSimulation('nbody',inertial,{device,...probes});
  assert.equal(fallback.backend,'cpu');
  assert.equal(fallback.profile.candidates[1].status,'failed');
  assert.equal((await fallback.snapshot()).time,0);
  fallback.destroy();
  await assert.rejects(createSimulation('nbody',inertial,{device,backend:'webgpu'}),TypeError);
});

test('profiling neither swallows a failed reference nor chooses an invalid Wasm kernel', async () => {
  const failed = await profileSimulation('nbody',{...inertial,m:[0]},probes);
  assert.equal(failed.chosenBackend,null);
  assert.equal(failed.candidates[0].status,'failed');
  assert.equal(failed.candidates[1].status,'skipped');
  const wasm = await WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0]));
  const options = {columns:5,fill:0.1};
  const sim = await createSimulation('bottle3d',options,{wasm,...probes});
  assert.equal(sim.backend,'cpu');
  assert.equal(sim.profile.candidates.find(c => c.backend==='wasm').status,'failed');
  assert.equal((await sim.snapshot()).time,0);
  sim.destroy();
  await assert.rejects(createSimulation('bottle3d',options,{wasm,backend:'wasm'}));
});

test('all time-stepping solvers profile CPU snapshots without a GPU or Wasm runtime', async () => {
  const results = await profileSuite({...probes,report() {}});
  assert.equal(new Set(results.map(row => row.kind)).size,13);
  for (const {kind,profile,scenario} of results) {
    const [cpu,...others] = profile.candidates;
    assert.equal(profile.adapter,null);
    assert.equal(profile.chosenBackend,'cpu',kind+' '+cpu.reason);
    assert.ok(cpu.coldSetupMs>=0 && cpu.timing.setupMs>=0);
    assert.equal(cpu.status,'ok');
    assert.equal(cpu.parity.maxError,0);
    assert.ok(cpu.parity.compared>0);
    assert.ok(others.every(c => c.status==='skipped'));
    const sim = await createSimulation(kind,profileCase(kind),{backend:'cpu'});
    await sim.step(scenario.ticks);
    const state = await sim.snapshot();
    assert.ok(Math.abs(state.time-scenario.duration)<1e-12,kind);
    assert.ok(compareSimulationStates(kind,state,state).ok);
    sim.destroy();
  }
});

test('a profile refuses invalid options and the selector respects explicit backend requirements', async () => {
  for (const opt of [{warmup:-1},{batch:0},{samples:0.5},{samples:Number.MAX_SAFE_INTEGER},
    {minimumGain:1},{objective:'fastest'},{relative:NaN},{absolute:-1},{allowSoftware:'true'}]) {
    await assert.rejects(profileSimulation('nbody',inertial,opt),RangeError);
  }
  for (const backend of ['webgpu','wasm','other','constructor','__proto__']) {
    await assert.rejects(createSimulation('nbody',inertial,{backend}),RangeError);
  }
  await assert.rejects(createSimulation('constructor',{}),RangeError);
  await assert.rejects(createSimulation('nbody',inertial,{wasm:{}}),RangeError);
  await assert.rejects(createSimulation('bottle3d',{method:'dfsph'}),/explicit/);
  await assert.rejects(createSimulation('bottle3d',{dt:1}),/1\/60/);
  await assert.rejects(profileSuite({kinds:['unknown']}),RangeError);
});
