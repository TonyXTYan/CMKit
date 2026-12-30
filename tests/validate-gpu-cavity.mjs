import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUCavity } from '../js/gpu-cavity.js';
import { createCavity, offsetProfile, shape } from '../js/bottle3d-shape.js';
import { shell } from '../js/bottle3d-body.js';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function difference(a,b) {
  return a.map((x,i) => x-b[i]);
}

function cases(spacing) {
  const d = spacing/2;
  const sections = offsetProfile(d);
  const points = [];
  for (const part of sections) {
    for (const t of [0.125,0.5,0.875]) {
      const y = part.lo + t*(part.hi-part.lo);
      const r = part.arc ? part.r - Math.sqrt(d*d - (y-part.y)**2) : part.r + part.k*(y-part.y);
      const angle = points.length * 1.37;
      for (const radius of [r-0.001,r+0.00025,r+0.002]) {
        points.push([radius*Math.cos(angle),y,radius*Math.sin(angle)]);
      }
    }
  }
  // End discs on and off the axis, cap rim, bevel and extreme overshoot.
  const bottom = sections[0].lo, top = sections.at(-1).hi;
  for (const y of [bottom-0.003,top+0.003]) {
    for (const x of [0,0.002,0.018,0.036]) points.push([x,y,0]);
  }
  // The perpendicular foot is very close to a bevel endpoint. In f32
  // their squared distances can round to the same value.
  for (const s of sections.slice(0,2)) {
    const outward = 0.035 / Math.hypot(1,s.k);
    for (const y of [s.lo+0.000005,s.hi-0.000005]) {
      points.push([s.r + (y-s.y)*s.k + outward, y-s.k*outward, 0]);
    }
  }
  points.push([0,0,0], [0.025,-0.095,0.004], [0.095,0,0.05], [-0.075,0.015,-0.06]);
  return points;
}

// Independent distance to the unshifted frusta and end discs, measured
// in the meridional plane at the particle's own azimuth.
function clearance([x,y,z]) {
  const r = Math.hypot(x,z);
  let best = Infinity;
  let a = shape.profile[0][0], b = 0;
  for (const [h,s] of [...shape.profile,[shape.profile.at(-1)[0],0]]) {
    const u = h-a, v = s-b;
    const t = Math.max(0,Math.min(1,((y-a)*u+(r-b)*v)/(u*u+v*v)));
    best = Math.min(best,Math.hypot(a+t*u-y,b+t*v-r));
    a = h;
    b = s;
  }
  return best;
}

async function compare(ctx, spacing, q, centre, errors) {
  const points = cases(spacing);
  const { project } = createCavity(spacing);
  const cavity = await createGPUCavity(ctx,points.length,spacing);
  const R = shell(centre,[0,0,0],q.slice(),[0,0,0],0.025).R;
  const world = ([x,y,z]) => [0,3,6].map(k => R[k]*x+R[k+1]*y+R[k+2]*z);
  const local = ([x,y,z]) => [0,1,2].map(k => R[k]*x+R[k+3]*y+R[k+6]*z);
  const dt = Math.fround(0.001), gravity = Math.fround(9.81);
  const start = new Float32Array(points.length*4), speed = new Float32Array(start.length);
  for (let i=0; i<points.length; i++) {
    const target = world(points[i]);
    const velocity = i < points.length-2 ? [0.75,-0.25,-1.25] : target.map(x => x/dt);
    const p = target.map((x,k) => centre[k]+x-dt*(velocity[k]-(k===1 ? gravity*dt/2 : 0)));
    start.set([...p,11],4*i);
    speed.set([...velocity,-7],4*i);
  }
  const positions = ctx.buffer(start), velocities = ctx.buffer(speed);
  const body = ctx.buffer(new Float32Array([...centre,0, 1,2,3,0, ...q]));
  const step = ctx.buffer(new Float32Array([dt,gravity]));
  const skip = ctx.buffer(new Float32Array([0,gravity]));
  const contacts = ctx.buffer(new Float32Array(8*points.length).fill(-10));
  const encoder = ctx.encoder();
  cavity(encoder,positions,velocities,body,step,contacts);
  cavity(encoder,positions,velocities,body,skip,contacts);
  ctx.submit(encoder);
  const moved = await ctx.read(positions), velocity = await ctx.read(velocities);
  const data = await ctx.read(contacts);
  for (let i=0; i<points.length; i++) {
    const j = 4*i;
    for (let k=0; k<3; k++) {
      const dv = k===1 ? -dt*gravity : 0;
      const expected = start[j+k]+dt*(speed[j+k]+dv/2);
      check(Math.abs(moved[j+k]-expected) < 1e-7,'Drift did not preserve the unprojected position');
      const expectedSpeed = speed[j+k] + dv;
      check(Math.abs(velocity[j+k] - expectedSpeed) < 2e-7*Math.max(1,Math.abs(expectedSpeed)),
        'Incorrect gravitational kick');
    }
    check(moved[j+3] === 11 && velocity[j+3] === -7,'Drift changed the spare component');
    const pos = difference([...moved.slice(j,j+3)],centre);
    const out = [];
    const hit = project(...local(pos),out);
    const shift = [...data.slice(2*j,2*j+3)], normal = [...data.slice(2*j+4,2*j+7)];
    check(data[2*j+3] === 0 && data[2*j+7] === 0,'Invalid contact padding');
    if (!hit) {
      check(shift.every(x => x===0) && normal.every(x => x===0),'Interior contact');
      continue;
    }
    const expectedShift = difference(world(out.slice(0,3)),pos);
    const expectedNormal = world(out.slice(3));
    const projected = local(pos.map((x,k) => x + shift[k]));
    errors.shift = Math.max(errors.shift,Math.hypot(...difference(shift,expectedShift)));
    errors.normal = Math.max(errors.normal,Math.hypot(...difference(normal,expectedNormal)));
    errors.clearance = Math.max(errors.clearance,Math.abs(clearance(projected)-spacing/2));
    check(Math.abs(Math.hypot(...normal)-1)<2e-6,'Expected a unit normal');
    errors.contacts++;
  }
  errors.samples += points.length;
}

async function validateTangent(ctx) {
  const spacing = shape.diameter/7;
  const cavity = await createGPUCavity(ctx,1,spacing);
  const positions = ctx.buffer(new Float32Array([(shape.diameter-spacing)/2,-0.06,0,0]));
  const velocities = ctx.buffer(16);
  const body = ctx.buffer(new Float32Array([0,0,0,0, 0,0,0,0, 1,0,0,0]));
  const step = ctx.buffer(new Float32Array([0.001,0]));
  const contacts = ctx.buffer(new Float32Array(8).fill(1));
  const encoder = ctx.encoder();
  let caught = false;
  try {
    cavity(encoder,positions,positions,body,step,contacts);
  } catch (error) { caught = error instanceof RangeError; }
  check(caught,'Aliased position and velocity buffers accepted');
  cavity(encoder,positions,velocities,body,step,contacts);
  ctx.submit(encoder);
  check((await ctx.read(contacts)).every(x => x === 0),'Tangency should clear the contact');
}

export async function validateCavity(device) {
  const ctx = createGPUContext(device);
  const errors = { samples:0, contacts:0, shift:0, normal:0, clearance:0 };
  try {
    await validateTangent(ctx);
    for (const [n,spacing] of [[0,0.01],[1,0.1],[1,NaN],[1,0.001]]) {
      let caught = false;
      try { await createGPUCavity(ctx,n,spacing); } catch (error) { caught = error instanceof RangeError; }
      check(caught,'Invalid cavity geometry accepted');
    }
    for (const columns of [5,7,11,12]) {
      const spacing = shape.diameter/columns;
      await compare(ctx,spacing,[1,0,0,0],[0,0,0],errors);
      await compare(ctx,spacing,[0.5,0.5,0.5,0.5],[0.5,-0.25,0],errors);
      await compare(ctx,spacing,[1,-2,3,4].map(x => x/Math.sqrt(30)),[-0.125,0.25,-0.375],errors);
    }
    check(errors.contacts > 1000,'Too few wall samples');
    check(errors.shift < 5e-7 && errors.clearance < 1e-7 && errors.normal < 5e-4,
      'Incorrect cavity projection ' + JSON.stringify(errors));
    return errors;
  } finally {
    ctx.destroy();
  }
}
