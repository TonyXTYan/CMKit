import { createCPURigid, createWebGPURigid } from '../js/gpu-rigid.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function close(a,b,tol = 1e-5) {
  check(Math.abs(a-b) < tol,`Rigid body ${a} differs from ${b}`);
}

const vector = (a,b,tol) => a.forEach((v,i) => close(v,b[i],tol));

async function compare(device,options,ticks) {
  const sim = await createWebGPURigid(device,options), cpu = createCPURigid(options);
  try {
    const start = await sim.snapshot();
    await sim.step(ticks);
    const end = await sim.snapshot();
    cpu.step(ticks);
    const ref = cpu.snapshot();
    check(end.time === ticks*options.dt && end.bodies.length === options.bodies.length,'Rigid time or count');
    end.bodies.forEach((b,i) => {
      close(Math.hypot(...b.orientation),1,5e-7);
      for (const key of ['position','velocity','omega','orientation']) vector(b[key],ref.bodies[i][key],2e-5);
    });
    return { start,end };
  } finally {
    sim.destroy();
    cpu.destroy();
  }
}

async function free(device) {
  const { end } = await compare(device,{ dt:0.01, bodies:[{ inertia:[2,3,4], omega:[0.5,1,-0.7] }] },200);
  vector(end.angularMomentum,[1,3,-2.8]);
  close(end.kineticEnergy,2.73);

  // Partial second workgroup of independent bodies, two batches in step(129).
  const bodies = Array.from({ length:129 },(_,i) => ({
    mass:2, force:[4,0,0], velocity:[0,2,1], inertia:[2,3,4], torque:[0,0,2], omega:[0,0,i/128],
  }));
  const sim = await createWebGPURigid(device,{ dt:0.01, gravity:[0,-10,0], bodies });
  try {
    await sim.step(129);
    await sim.step();
    const { time:t,bodies:result } = await sim.snapshot();
    close(t,1.3);
    result.forEach((b,i) => {
      const phase = (t*i/128+t*t/4)/2;
      vector(b.orientation,[Math.cos(phase),0,0,Math.sin(phase)]);
      vector(b.omega,[0,0,i/128+t/2]);
      vector(b.velocity,[2*t,2-10*t,1],3e-5);
      vector(b.position,[t*t,2*t-5*t*t,t],3e-5);
    });
  } finally {
    sim.destroy();
  }
  return { angularMomentum:end.angularMomentum, kineticEnergy:end.kineticEnergy };
}

async function pairs(device) {
  const dynamic = { velocity:[1,1,2], omega:[0.5,0.1,2], inertia:[0.5,0.6,0.8] };
  const other = { position:[1,0,0], velocity:[1,0,2], inertia:[1,2,3], omega:[0.5,-0.3,0.2] };
  const { start,end } = await compare(device,{ dt:0.01, bodies:[dynamic,other],
    joints:[{ a:0,b:1, anchorA:[0.5,0,0], anchorB:[-0.5,0,0] }] },100);
  vector(end.momentum,start.momentum,2e-5);
  vector(end.angularMomentum,start.angularMomentum,2e-5);
  check(end.maxAnchorError < 1e-6 && end.maxVelocityError < 1e-6,'Drifting free link');

  const bodies = Array.from({ length:65 },() => [
    { type:'fixed' }, { mass:2, position:[1,0,0], velocity:[0,1,0], omega:[0,0,1] },
  ]).flat();
  bodies.push({ velocity:[2,3,4] });
  const joints = Array.from({ length:65 },(_,i) => ({ a:2*i,b:2*i+1, anchorB:[-1,0,0] }));
  const sim = await createWebGPURigid(device,{ dt:0.01, bodies,joints });
  try {
    await sim.step(50);
    const result = await sim.snapshot();
    check(result.colours === 1,'Disjoint joints should use one colour');
    for (const { b } of joints) {
      vector(result.bodies[b].position,[Math.cos(0.5),Math.sin(0.5),0]);
      vector(result.bodies[b].omega,[0,0,1]);
    }
    vector(result.bodies.at(-1).position,[1,1.5,2]);
    close(result.kineticEnergy,65*1.5+14.5,0.002);
    close(result.angularMomentum[2],65*3,0.002);
  } finally {
    sim.destroy();
  }
  return { freePairMomentum:end.momentum, freePairAnchorError:end.maxAnchorError };
}

async function hinge(device) {
  const { end } = await compare(device,{ dt:0.01, bodies:[
    { type:'kinematic', velocity:[1,2,3], omega:[0,0,0.3] },
    { position:[1,0,0], inertia:[1,2,3], omega:[0.5,-0.3,0.2],
      orientation:[Math.SQRT1_2,Math.SQRT1_2,0,0] },
  ], joints:[{ type:'hinge', a:0,b:1, anchorB:[-1,0,0], axisA:[0,0,1], axisB:[0,1,0] }] },60);
  // In the moving pivot frame initial angular momentum along the free
  // axis is -2 - 0.3*2 and moment of inertia about the pivot is 1 + 2.
  vector(end.bodies[1].omega,[0,-2.6/3,0]);
  vector(end.bodies[0].position,[0.6,1.2,1.8]);
  check(end.maxAnchorError < 1e-6 && end.maxVelocityError < 1e-6 &&
    end.maxAxisError < 1e-6 && end.maxAxisRateError < 1e-6,'Moving hinge residual');

  // A perpendicular drive carries both anchor and axis around the x-axis.
  const { end:driven } = await compare(device,{ dt:0.01, bodies:[
    { type:'kinematic', omega:[1,0,0] }, { position:[0,2,0], inertia:[1,2,3] },
  ], joints:[{ type:'hinge', a:0,b:1, anchorA:[0,1,0], anchorB:[0,-1,0], axisA:[0,1,0], axisB:[0,1,0] }] },100);
  vector(driven.bodies[1].position,[0,2*Math.cos(1),2*Math.sin(1)]);
  vector(driven.bodies[1].velocity,[0,-2*Math.sin(1),2*Math.cos(1)]);
  vector(driven.bodies[1].omega,[1,0,0]);
  close(driven.kineticEnergy,2.5);
  return { hingeAnchor:end.maxAnchorError, hingeAxis:end.maxAxisError };
}

async function chain(device) {
  const bodies = [{ type:'fixed' }];
  const joints = [];
  for (let i=0; i<4; i++) {
    bodies.push({ position:[i+0.5,0,0], inertia:[0.1,0.1,0.1] });
    joints.push({ a:i,b:i+1, anchorA:[i ? 0.5 : 0,0,0], anchorB:[-0.5,0,0] });
  }
  const options = { dt:0.01, gravity:[0,-9.81,0], bodies,joints };
  const { end:coarse } = await compare(device,{ ...options, iterations:1 },12);
  const { end:fine } = await compare(device,{ ...options, iterations:12 },12);
  check(fine.colours === 2 && fine.bodies[4].position[1] < -0.06,'Pinned chain did not fall');
  check(fine.maxAnchorError < 2e-5 && fine.maxAnchorError < coarse.maxAnchorError/30 &&
    fine.maxVelocityError < 0.002 && fine.maxVelocityError < coarse.maxVelocityError/10,'Chain convergence');
  return { chainAnchor:[coarse.maxAnchorError,fine.maxAnchorError],
    chainVelocity:[coarse.maxVelocityError,fine.maxVelocityError] };
}

async function failures(device) {
  for (const [options,pattern] of [
    [{ dt:0.1, bodies:[{ torque:[0,0,30] }] },/rotation/],
    [{ dt:0.01, bodies:[{ type:'fixed' },{ position:[1e4,0,0] }],
       joints:[{ a:0,b:1, anchorB:[-1e4,0,0] }] },/anchor response/],
  ]) {
    const sim = await createWebGPURigid(device,options);
    try {
      let rejected = false;
      try { await sim.step(2); } catch (e) { rejected = e instanceof RangeError && pattern.test(e.message); }
      check(rejected,'Unsafe rigid step accepted');
      try { await sim.snapshot(); } catch (e) { if (/destroyed/.test(e.message)) continue; throw e; }
      throw new Error('Failed rigid simulation remained usable');
    } finally {
      sim.destroy();
    }
  }
}

export async function validateRigid(device) {
  const spin = await free(device), links = await pairs(device);
  const pivot = await hinge(device), shared = await chain(device);
  await failures(device);
  return { ...spin,...links,...pivot,...shared };
}
