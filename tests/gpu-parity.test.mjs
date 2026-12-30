import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSimulationStates as compare } from '../js/gpu-parity.js';
import { createCPUBoris } from '../js/gpu-boris.js';
import { createCPUChain } from '../js/gpu-chain.js';
import { createCPURigid } from '../js/gpu-rigid.js';
import { createCPUDeformable } from '../js/gpu-deformable.js';
import { createBottleFlip3D } from '../js/bottle3d.js';
import { createFlow2D } from '../js/flow2d.js';
import { createHybridFluid2D } from '../js/hybrid-fluid.js';
import { createParticleFluid } from '../js/particle-fluid.js';
import { createLatticeBoltzmann2D } from '../js/lattice-boltzmann.js';
import { createLatticeBoltzmann3D } from '../js/lattice3d.js';
import { createShallowWater } from '../js/shallow-water.js';
import { createEulerFlow } from '../js/euler-flow.js';

const exact = { absolute:0,relative:0 };
const loose = { absolute:10,relative:1 };
function mismatch(kind,a,field,change,options) {
  const b = structuredClone(a);
  change(b);
  const result = compare(kind,a,b,options);
  assert.equal(result.field,field);
  assert.equal(result.ok,false);
  assert.ok(result.maxRatio > 1);
}
function identical(kind,a,b = structuredClone(a)) {
  const r = compare(kind,a,b,exact);
  assert.ok(r.compared > 1);
  assert.deepEqual(r,{ ok:true,field:'',maxError:0,maxRatio:0,compared:r.compared });
}

test('the worst scaled error and the largest absolute error can occur in different components',() => {
  const a = { time:0,q:[[200],[0]],v:[[1],[1]] }, b = { ...a,q:[[202],new Float64Array([0.25])] };
  const limits = { absolute:1/8,relative:1/64 };
  const result = compare('nbody',a,b,limits);
  // The second difference is 1/4 and its allowance is 1/8 + 1/256.
  assert.deepEqual(result,{ ok:false,field:'q[1][0]',maxError:2,maxRatio:64/33,compared:5 });
  assert.deepEqual(result,compare('nbody',b,a,limits));
  // Absolute tolerance is inclusive, even close to zero.
  const c = { ...a,v:[[1.125],[1]] };
  assert.equal(compare('nbody',a,c,{ absolute:0.125,relative:0 }).maxRatio,1);
  assert.ok(compare('nbody',a,c,{ absolute:0.125,relative:0 }).ok);
  assert.equal(compare('nbody',a,c,exact).maxRatio,Infinity);
});

test('unavailable fields, ragged arrays, non-finite values and bad settings cannot pass',() => {
  const a = { time:0.1,q:[[0,0],[0,1]],v:[[0,1],[2,3]] };
  for (const x of [NaN,Infinity,-Infinity,'1',null,undefined]) {
    mismatch('nbody',a,'v[0][1]',s => { s.v[0][1] = x; },loose);
  }
  assert.equal(compare('nbody',{...a,time:NaN},{...a,time:NaN}).ok,false);
  mismatch('nbody',a,'q[1]',s => s.q[1].pop(),loose);
  mismatch('nbody',a,'v',s => s.v.pop(),loose);
  mismatch('nbody',a,'v',s => { delete s.v; });
  mismatch('nbody',a,'time',s => { s.time += 1e-7; });
  assert.ok(compare('nbody',a,{ ...a,time:0.1+Number.EPSILON }).ok);
  for (const kind of ['bad','toString',null,['nbody']]) assert.throws(() => compare(kind,a,a),RangeError);
  for (const key of ['absolute','relative']) for (const x of [NaN,Infinity,-1,null,'0']) {
    assert.throws(() => compare('nbody',a,a,{ [key]:x }),RangeError);
  }
});

test('bottle parity covers all particles, body, totals, contact and first impact',() => {
  const wet = createBottleFlip3D({ columns:5,fill:0.35,method:'pbf',omega:[0,0,2] });
  wet.step();
  const a = wet.snapshot();
  identical('bottle3d',a);
  mismatch('bottle3d',a,'particles.vz[1]',s => { s.particles.vz[1] += 0.003; });
  mismatch('bottle3d',a,'particles.y',s => { s.particles.y = s.particles.y.slice(1); });
  mismatch('bottle3d',a,'totals.angularMomentum[0]',s => { s.totals.angularMomentum[0] += 0.01; });
  mismatch('bottle3d',a,'contact',s => { s.contact = !s.contact; },loose);
  const dry = createBottleFlip3D({ fill:0,position:[0,0.2,0],velocity:[0,-1,0],omega:[0,0,0] });
  dry.step(12);
  const b = dry.snapshot(), c = structuredClone(b);
  assert.ok(b.firstImpact && !b.particles.x.length);
  c.body.orientation = c.body.orientation.map(x => -x);
  c.firstImpact.orientation = c.firstImpact.orientation.map(x => -x);
  identical('bottle3d',b,c);
  mismatch('bottle3d',b,'firstImpact',s => { s.firstImpact = null; },loose);
  mismatch('bottle3d',b,'firstImpact.time',s => { s.firstImpact.time += 0.01; });
});

test('rigid orientation allows the antipodal quaternion and checks every body and joint diagnostic',() => {
  const sim = createCPURigid({ dt:0.01,bodies:[{}, { omega:[0,0,1] }] });
  sim.step(20);
  const a = sim.snapshot(), b = structuredClone(a);
  b.bodies[1].orientation = b.bodies[1].orientation.map(x => -x);
  b.colours++;
  identical('rigid',a,b);
  mismatch('rigid',b,'bodies[1].orientation[3]',s => { s.bodies[1].orientation[3] *= -1; });
  mismatch('rigid',b,'maxVelocityError',s => { s.maxVelocityError = NaN; });
});

test('staggered flow compares face arrays, cell masks and pressure while ignoring solver counters',() => {
  const flow = createFlow2D({ nx:8,ny:6,dye:(x,y) => x+y,solid:(x,y) => x<0.2 && y>0.7 });
  flow.step(0.01);
  const a = flow.snapshot();
  identical('flow2d',a,{ ...a,substeps:99,iterations:77,solver:'another',u:Float32Array.from(a.u) });
  mismatch('flow2d',a,'fluid[3]',s => { s.fluid[3] ^= 1; },loose);
  mismatch('flow2d',a,'nx',s => { s.nx++; },loose);
  mismatch('flow2d',a,'v',s => { s.v = s.v.slice(0,48); },loose);
  mismatch('flow2d',a,'u[53]',s => { s.u[53] = Infinity; });
  mismatch('flow2d',a,'pressure[5]',s => { s.pressure[5] = 0.002; });
});

test('hybrid fluid checks APIC derivatives and the optional grid after a step',() => {
  const sim = createHybridFluid2D({ nx:8,ny:6,positions:[[0.5,0.5]] });
  identical('hybrid2d',sim.snapshot());
  sim.step(0.001);
  const a = sim.snapshot();
  identical('hybrid2d',a);
  mismatch('hybrid2d',a,'grid',s => { s.grid = null; });
  mismatch('hybrid2d',a,'grid.pressure[3]',s => { s.grid.pressure[3] += 0.2; });
  mismatch('hybrid2d',a,'affine[0][3]',s => { s.affine[0][3] += 0.01; });
});

test('remaining native snapshots retain diagnostics, geometry and boundary data',() => {
  const cases = [
    ['boris',createCPUBoris({ q:[[0,0,0]],v:[[1,0,1]],chargeToMass:1,dt:0.01 }),
      'v[0][2]',s => { s.v[0][2] += 1; }],
    ['particle',createParticleFluid({ positions:[[0,0]],spacing:0.01 }),
      'compressionRate[0]',s => { s.compressionRate[0] += 1; }],
    ['lattice2d',createLatticeBoltzmann2D({ nx:6,ny:5 }),
      'obstacleForce[1]',s => { s.obstacleForce[1] += 1; }],
    ['lattice3d',createLatticeBoltzmann3D({ nx:4,ny:5,nz:6 }),
      'eddyViscosity[119]',s => { s.eddyViscosity[119] += 1; }],
    ['shallow',createShallowWater({ nx:8,depth:() => 1 }),
      'bed[0]',s => { s.bed[0] += 1; }],
    ['euler',createEulerFlow({ nx:8,initial:() => ({ density:1,pressure:1,velocity:[0] }) }),
      'energy[0]',s => { s.energy[0] += 1; }],
    ['chain',createCPUChain({ x:[1,2],dt:0.01 }),
      'modifiedEnergy',s => { s.modifiedEnergy += 1; }],
    ['deformable',createCPUDeformable({ positions:[[0,0,0],[1,0,0]],pinned:[0],edges:[[0,1]],dt:0.01 }),
      'pinned[0]',s => { s.pinned[0]++; },loose],
  ];
  for (const [kind,sim,field,edit,options] of cases) {
    const a = sim.snapshot();
    identical(kind,a);
    mismatch(kind,a,field,edit,options);
    if (kind.startsWith('lattice')) mismatch(kind,a,'time',s => { s.time++; },loose);
    sim.destroy?.();
  }
});
