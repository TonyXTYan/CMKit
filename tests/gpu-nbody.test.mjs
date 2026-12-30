import test from 'node:test';
import assert from 'node:assert/strict';
import { createCPUNBody, createWebGPUNBody } from '../js/gpu-nbody.js';
import { gravity } from '../js/forces.js';
import { nbodyVerlet, pairForces } from '../js/nbody.js';

function close(rows,reference,tol) {
  assert.equal(rows.length,reference.length);
  rows.forEach((row,i) => {
    assert.equal(row.length,reference[i].length);
    row.forEach((x,k) => assert.ok(Math.abs(x-reference[i][k]) < tol));
  });
}

test('Direct gravity matches generic velocity Verlet and Plummer forces', () => {
  for (const d of [1,2,3]) {
    const m = [1.5,2,0.3,4], dt = -1/256;
    const q = m.map((_,i) => Array.from({ length:d },(_,k) => i*Math.cos(k)+k));
    const v = m.map((_,i) => Array.from({ length:d },(_,k) => 0.5*i-k));
    const acceleration = [1,-2,0.3].slice(0,d);
    const run = createCPUNBody({ m,q,v,G:2,softening:0.2,dt,acceleration });
    function force(x) {
      const pairs = pairForces(x,null,(i,j,dr) => gravity(dr,2,m[i],m[j],0.2).force);
      return pairs.map((row,i) => row.map((f,k) => f + m[i]*acceleration[k]));
    }
    let state = { q,v };
    for (let i=0; i<40; i++) state = nbodyVerlet(m,state.q,state.v,dt,force);
    run.step();
    run.step(39);
    const result = run.snapshot();
    close(result.q,state.q,1e-13);
    close(result.v,state.v,1e-13);
    assert.equal(result.time,40*dt);
    run.destroy();
  }
});

test('Constant acceleration is ballistic for all masses and allows coincidence', () => {
  const run = createCPUNBody({ m:[1,7],q:[[1],[1]],v:[[2],[-1]],dt:1/16,G:0,acceleration:[-4] });
  run.step(8);
  assert.deepEqual(run.snapshot(),{ q:[[1.5],[0]],v:[[0],[-3]],time:0.5 });
});

test('The simulation owns its state and snapshots are detached', () => {
  const m = new Float64Array([2,1]), q = [[0],new Float32Array([1])], v = [[0],[0]];
  const run = createCPUNBody({ m,q,v,dt:0.25 });
  q[0][0] = 1;
  v[0][0] = 200;
  m[1] = 0;
  run.snapshot().v[0][0] = 99;
  run.step(0);
  assert.deepEqual(run.snapshot(),{ q:[[0],[1]],v:[[0],[0]],time:0 });
  run.step();
  assert.deepEqual(run.snapshot().q,[[1/32],[15/16]]);
  run.destroy();
  assert.throws(() => run.step(),/destroyed/);
  assert.throws(() => run.snapshot(),/destroyed/);
});

test('Gravity checks singularities after drifting and accepts a zero step', () => {
  const options = { m:[1,1],q:[[-1],[1]],v:[[0.875],[-0.875]],dt:1 };
  const run = createCPUNBody(options);
  for (const k of [-1,NaN,1.1,2**53]) assert.throws(() => run.step(k),RangeError);
  assert.throws(() => run.step(),/Singular/);
  assert.throws(() => run.snapshot(),/destroyed/);
  const still = createCPUNBody({ ...options,q:[[1],[1]],dt:0 });
  still.step(12);
  assert.equal(still.snapshot().time,0);
});

test('Both N-body factories reject malformed options before device access', async () => {
  const valid = { m:[1],q:[[0]],v:[[0]],dt:0.25 };
  for (const patch of [
    { m:[0] }, { m:[-1] }, { q:[[0,0,0,0]],v:[[1,2,3,4]] },
    { q:[] }, { q:[[NaN]] }, { v:[[Infinity]] }, { v:[[0,0]] },
    { dt:undefined }, { G:-1 }, { softening:-1 }, { acceleration:[0,1] },
  ]) {
    assert.throws(() => createCPUNBody({ ...valid,...patch }),RangeError);
    await assert.rejects(createWebGPUNBody(null,{ ...valid,...patch }),RangeError);
  }
  await assert.rejects(createWebGPUNBody(null,valid),TypeError);
});
