import test from 'node:test';
import assert from 'node:assert/strict';
import { createCPURigid, createWebGPURigid } from '../js/gpu-rigid.js';

function near(a,b,tol = 1e-10) {
  assert.ok(Math.abs(a-b) < tol,`${a} vs ${b}`);
}
const vector = (a,b,tol) => a.forEach((v,i) => near(v,b[i],tol));

test('rigid motion with constant force and principal-axis torque', () => {
  const sim = createCPURigid({ dt:0.01, gravity:[0,-10,0], bodies:[{
    mass:2, force:[4,0,0], position:[1,0,0], velocity:[0,2,1], orientation:[3,0,0,0],
    inertia:[2,3,4], torque:[0,0,2], omega:[0,0,0.5],
  }] });
  sim.step(40);
  sim.step(60);
  const { time,bodies,momentum } = sim.snapshot();
  assert.equal(time,1);
  vector(bodies[0].position,[2,-3,1]);
  vector(momentum,[4,-16,2]);
  vector(bodies[0].omega,[0,0,1]);
  vector(bodies[0].orientation,[Math.cos(0.375),0,0,Math.sin(0.375)]);
});

test('a ball joint between centres shares linear momentum and leaves both spins free', () => {
  const sim = createCPURigid({ dt:0.01, bodies:[
    { mass:2, velocity:[1,0,0], omega:[0,1,0] }, { velocity:[-1,3,0], omega:[0,0,2] },
  ], joints:[{ a:0,b:1 }] });
  assert.ok(sim.snapshot().maxVelocityError > 3);
  sim.step();
  const result = sim.snapshot();
  vector(result.momentum,[1,3,0]);
  vector(result.angularMomentum,[0,1,2]);
  vector(result.bodies[0].omega,[0,1,0]);
  vector(result.bodies[1].omega,[0,0,2]);
  for (const b of result.bodies) vector(b.velocity,[1/3,1,0]);
  near(result.maxAnchorError,0);
  near(result.maxVelocityError,0);
});

test('pinned body with a one-metre arm orbits with second-order phase accuracy', () => {
  let previous = Infinity;
  for (const ticks of [10,20,40]) {
    const sim = createCPURigid({ dt:0.5/ticks, bodies:[
      { type:'fixed' }, { mass:2, position:[1,0,0], velocity:[0,1,0], omega:[0,0,1] },
    ], joints:[{ type:'hinge', a:0,b:1, anchorB:[-1,0,0], axisA:[0,0,1], axisB:[0,0,1] }] });
    sim.step(ticks);
    const { bodies,kineticEnergy,angularMomentum,maxAnchorError } = sim.snapshot();
    const [x,y] = bodies[1].position;
    const error = Math.abs(Math.atan2(y,x)-0.5);
    assert.ok(error < previous/3.95);
    previous = error;
    near(kineticEnergy,1.5);
    vector(angularMomentum,[0,0,3]);
    near(maxAnchorError,0);
  }
});

test('rigid inputs are checked before requesting GPU buffers', async () => {
  const fixed = { type:'fixed' }, joint = { a:0,b:1 };
  const hinge = { ...joint, type:'hinge', axisA:[0,0,1], axisB:[0,0,1] };
  const invalid = [
    { dt:NaN }, { dt:0 }, { gravity:[0,Infinity,0] }, { iterations:0 }, { iterations:65 },
    { bodies:[] }, { bodies:[null] }, { bodies:[3] }, { bodies:[{}], joints:[joint] },
    { bodies:[fixed,fixed], joints:[joint] },
    ...[{ type:'free' }, { mass:0 }, { inertia:[1,1,-1] }, { position:[0,0] },
      { orientation:[0,0,0,0] }, { omega:[0,0,99] }, { velocity:[0,NaN,0] },
      { ...fixed, omega:[0,1,0] }, { type:'kinematic', torque:[0,0,1] }].map(body => ({ bodies:[body] })),
    ...[{ a:0,b:0 }, { a:-1,b:0 }, { ...joint, type:'unknown' }, { ...joint, anchorB:[1,0,0] },
      { ...joint, axisB:[0,1,0] }, { ...hinge, axisB:[0,0,2] }, { ...hinge, axisA:[1,0,0] },
    ].map(j => ({ joints:[j] })),
  ];
  for (const entry of invalid) {
    const options = { dt:0.01, bodies:[fixed,{}], ...entry };
    assert.throws(() => createCPURigid(options),RangeError);
    await assert.rejects(createWebGPURigid(null,options),RangeError);
  }
});

test('snapshot isolation and resource lifetime', () => {
  const body = { type:'kinematic', velocity:[1,2,3] };
  const sim = createCPURigid({ dt:0.1, bodies:[body] });
  body.velocity[0] = 2;
  const copy = sim.snapshot();
  copy.bodies[0].position[2] = 1;
  copy.momentum[0] = 2;
  assert.throws(() => sim.step(-1),RangeError);
  sim.step(0);
  assert.equal(sim.snapshot().time,0);
  sim.step();
  vector(sim.snapshot().bodies[0].position,[0.1,0.2,0.3]);
  vector(sim.snapshot().momentum,[0,0,0]);
  sim.destroy();
  assert.throws(() => sim.snapshot(),/destroyed/);

  const unsafe = createCPURigid({ dt:0.1, bodies:[{ torque:[0,0,30] }] });
  assert.throws(() => unsafe.step(),/rotation/);
  assert.throws(() => unsafe.step(),/destroyed/);
});
