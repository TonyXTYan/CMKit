import assert from 'node:assert/strict';
import { createSimulation, profileSimulation, describeGPU } from '../js/gpu.js';
import { profileSuite } from './profile-gpu.mjs';

export async function validateSelection(device) {
  const software = describeGPU(device).software;
  const settings = {device,samples:2,batch:2,warmup:0};
  const rows = await profileSuite({...settings,report() {}});
  assert.equal(rows.length,13);
  const ratios = {};
  for (const {kind,profile} of rows) {
    const cpu = profile.candidates[0];
    const gpu = profile.candidates.find(c => c.backend === 'webgpu');
    for (const candidate of [cpu,gpu]) {
      assert.equal(candidate.status,'ok',kind+' '+candidate.reason);
      assert.deepEqual(candidate.parity.checks.map(x => x.tick),[0,1,6]);
      assert.ok(candidate.parity.checks.every(x => x.ok && x.maxRatio<=1));
      assert.ok(candidate.timing.stepAndSnapshotMs.p95>=0);
    }
    assert.equal(gpu.eligible,!software);
    if (software) assert.equal(profile.chosenBackend,'cpu');
    ratios[kind] = gpu.parity.maxRatio;
  }

  const exact = {m:[1],q:[[1]],v:[[2]],dt:0.125,G:0};
  const sim = await createSimulation('nbody',exact,{...settings,allowSoftware:true,objective:'throughput'});
  try {
    assert.ok(sim.profile.candidates.every(c => c.status==='ok' && c.eligible));
    assert.equal(sim.backend,sim.profile.chosenBackend);
    assert.equal((await sim.snapshot()).time,0);
    await sim.step(5);
    assert.deepEqual((await sim.snapshot()).q,[[2.25]]);
  } finally {
    sim.destroy();
  }
  // One tenth cannot be represented exactly in binary32. A request for
  // exact equality must veto its use even when the device is eligible.
  const strict = {...settings,allowSoftware:true,absolute:0,relative:0};
  const veto = await createSimulation('nbody',{...exact,q:[[0.1]]},strict);
  try {
    assert.equal(veto.backend,'cpu');
    const gpu = veto.profile.candidates[1];
    assert.equal(gpu.status,'mismatch');
    assert.equal(gpu.eligible,false);
    assert.equal(gpu.parity.tick,0);
    assert.equal((await veto.snapshot()).q[0][0],0.1);
  } finally {
    veto.destroy();
  }
  // Choose a binary step and velocity with an inexact final sum. The
  // initial and first states must pass before this late mismatch.
  const late = await profileSimulation('nbody',{...exact,dt:1,v:[[2**-24]],q:[[1-2**-24]]},
    {...strict,samples:1,batch:1});
  assert.equal(late.candidates[1].status,'mismatch');
  assert.deepEqual(late.candidates[1].parity.checks.map(c => c.ok),[true,true,false]);
  assert.equal(late.candidates[1].parity.tick,2);
  assert.ok(late.candidates[1].timing);
  assert.equal(late.chosenBackend,'cpu');
  // A failed or rejected probe never invalidates the shared device.
  const explicit = await createSimulation('nbody',exact,{device,backend:'webgpu'});
  try {
    assert.equal(explicit.backend,'webgpu');
    assert.equal(explicit.profile,null);
    await explicit.step(2);
    assert.equal((await explicit.snapshot()).time,0.25);
  } finally {
    explicit.destroy();
  }
  return ratios;
}
