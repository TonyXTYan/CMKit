import { rigidStep, rigidInvariants } from './rigid.js';
import { colourConstraints } from './gpu-colour.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

const zero = [0,0,0], identity = [1,0,0,0], basis = [[1,0,0],[0,1,0],[0,0,1]];
const add = (a,b,s = 1) => a.map((x,i) => x+s*b[i]);
const sub = (a,b) => add(a,b,-1);
const scale = (a,s) => a.map(x => x*s);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];
const unit = v => scale(v,1/Math.hypot(...v));

function rotate(q,v,sign = 1) {
  const r = q.slice(1);
  return add(v,cross(r,add(cross(r,v),v,sign*q[0])),2);
}

function vector(row,n = 3) {
  if (!(Array.isArray(row) || ArrayBuffer.isView(row)) || row.length !== n ||
      !Array.from(row).every(x => Number.isFinite(x) && Math.abs(x) <= 1e6)) {
    throw new RangeError('Invalid rigid body vector');
  }
  return Array.from(row);
}

function axis(v) {
  const a = vector(v);
  if (Math.abs(Math.hypot(...a)-1) > 1e-6) throw new RangeError('Expected a unit hinge axis');
  return unit(a);
}

function valid(body,material,dt) {
  if (![...body.position,...body.velocity,...body.omega].every(x => Math.abs(x) <= 1e6) ||
      dt*material.factor*(Math.hypot(...body.omega)+dt*Math.hypot(...material.drive)) > 0.5) {
    throw new RangeError('Rescale the body or reduce the rotation per tick');
  }
}

function prepare({ bodies, joints = [], dt, iterations = 8, gravity = zero } = {}) {
  if (!Array.isArray(bodies) || !bodies.length || bodies.length > 2**22 || !Array.isArray(joints) ||
      !(dt >= 1e-7 && dt <= 10 && Number.isFinite(dt)) ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 64) {
    throw new RangeError('Invalid rigid system settings');
  }
  const g = vector(gravity), material = [];
  const initial = Array.from(bodies,item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || ArrayBuffer.isView(item)) {
      throw new RangeError('Expected a rigid body object');
    }
    const { type = 'dynamic', position = zero, velocity = zero, omega = zero, orientation = identity,
      mass = 1, inertia = [1,1,1], force = zero, torque = zero } = item;
    const fixed = type === 'fixed', dynamic = type === 'dynamic';
    const q = vector(orientation,4), I = vector(inertia), F = vector(force), T = vector(torque);
    if (!['dynamic','fixed','kinematic'].includes(type) || !(Math.hypot(...q) > 1e-12) ||
        !Number.isFinite(mass) || mass < 1e-6 || mass > 1e6 || I.some(x => x < 1e-6) ||
        (!dynamic && [...F,...T].some(Boolean))) throw new RangeError('Invalid rigid body');
    const body = { position:vector(position), velocity:vector(velocity), omega:vector(omega), orientation:unit(q) };
    if (fixed && [...body.velocity,...body.omega].some(Boolean)) throw new RangeError('A fixed body cannot move');
    const inv = dynamic ? I.map(x => 1/x) : zero;
    const gyro = inv.map((x,i) => (I[(i+1)%3]-I[(i+2)%3])*x);
    const m = { mass, inertia:dynamic ? I : [1,1,1], inverse:dynamic ? 1/mass : 0, inv,
      acceleration:dynamic ? add(g,F,1/mass) : zero, torque:T, drive:T.map((x,i) => x*inv[i]),
      gyro, factor:Math.max(1,...gyro.map(Math.abs)) };
    valid(body,m,dt);
    material.push(m);
    return body;
  });
  const colours = colourConstraints(Array.from(joints,j => [j?.a,j?.b]),bodies.length);
  const pairs = joints.map(({ a,b,type = 'ball',anchorA = zero,anchorB = zero,axisA,axisB }) => {
    if (!['ball','hinge'].includes(type) || (!material[a].inverse && !material[b].inverse) ||
        (type === 'ball' && (axisA !== undefined || axisB !== undefined))) {
      throw new RangeError('Expected a ball or hinge joint with a dynamic body');
    }
    const A = initial[a], B = initial[b];
    const r = vector(anchorA), s = vector(anchorB);
    const gap = add(sub(B.position,A.position),sub(rotate(B.orientation,s),rotate(A.orientation,r)));
    if (Math.hypot(...gap) > 1e-6*Math.max(1,Math.hypot(...r),Math.hypot(...s))) {
      throw new RangeError('Initial joint anchors must coincide');
    }
    if (type === 'ball') return { a,b,r,s };
    const u = axis(axisA), v = axis(axisB);
    if (Math.hypot(...sub(rotate(A.orientation,u),rotate(B.orientation,v))) > 1e-6) {
      throw new RangeError('Initial hinge axes must align');
    }
    return { a,b,r,s,u,v };
  });
  return { initial, material, pairs, colours, dt, iterations };
}

function drift(b,m,dt) {
  if (!m.inverse && !b.omega.some(Boolean)) return { ...b, position:add(b.position,b.velocity,dt) };
  const z = rigidStep([...b.omega,...b.orientation],dt,m.inertia,m.torque);
  const next = { position:add(b.position,add(b.velocity,m.acceleration,dt/2),dt),
    velocity:add(b.velocity,m.acceleration,dt), omega:z.slice(0,3), orientation:z.slice(3) };
  valid(next,m,dt);
  return next;
}

const spin = b => rotate(b.orientation,b.omega);
const at = (b,r) => add(b.velocity,cross(spin(b),r));
function inverseInertia(b,m,x) {
  const y = rotate(b.orientation,x,-1);
  return rotate(b.orientation,y.map((v,i) => v*m.inv[i]));
}

function apply(b,m,offset,linear,angular,k) {
  if (!m.inverse) return b;
  const torque = add(cross(rotate(b.orientation,offset),linear),angular);
  const bodyTorque = rotate(b.orientation,torque,-1);
  return { ...b, velocity:add(b.velocity,linear,m.inverse*k),
    omega:b.omega.map((x,i) => x+k*m.inv[i]*bodyTorque[i]) };
}

// Solve the three anchor coordinates together. A hinge adds two angular
// constraints. Eliminate translation first, then solve a 2x2 Schur complement.
function impulse(A,B,M,N,joint,position) {
  const r = rotate(A.orientation,joint.r), s = rotate(B.orientation,joint.s);
  const rhs = position ? add(sub(B.position,A.position),sub(s,r)) : sub(at(B,s),at(A,r));
  const columns = basis.map(e => {
    const a = inverseInertia(A,M,cross(r,e)), b = inverseInertia(B,N,cross(s,e));
    return add(add(cross(a,r),cross(b,s)),e,M.inverse+N.inverse);
  });
  const factor = Math.max(...columns.map((v,i) => v[i]));
  const [x,y,z] = columns.map(c => scale(c,1/factor));
  const rows = [cross(y,z),cross(z,x),cross(x,y)];
  const det = dot(x,rows[0]);
  if (!(det > 1e-7)) throw new RangeError('Ill-conditioned anchor response');
  const solve = b => rows.map(row => dot(row,b)/(det*factor));
  const linear = solve(rhs);
  if (!joint.u) return [linear,zero];
  const u = rotate(A.orientation,joint.u), v = rotate(B.orientation,joint.v);
  if (dot(u,v) <= 0) throw new RangeError('Hinge rotated too far');
  const h = unit(add(u,v));
  const p = unit(cross(h,Math.abs(h[0]) < 0.8 ? basis[0] : basis[1])), q = cross(h,p);
  const response = e => {
    const a = inverseInertia(A,M,e), b = inverseInertia(B,N,e);
    return [add(cross(a,r),cross(b,s)),add(a,b)];
  };
  const [l,g] = response(p), [k,f] = response(q);
  const L = solve(l), K = solve(k);
  const xx = dot(p,g)-dot(l,L), xy = dot(p,f)-dot(l,K), yy = dot(q,f)-dot(k,K);
  const area = xx*yy-xy*xy;
  if (!(xx > 0 && yy > 0 && area > 1e-7*Math.max(xx,yy)**2)) {
    throw new RangeError('Ill-conditioned hinge response');
  }
  const relative = position ? cross(u,v) : sub(spin(B),spin(A));
  const a = dot(p,relative)-dot(l,linear), b = dot(q,relative)-dot(k,linear);
  const i = (yy*a-xy*b)/area, j = (xx*b-xy*a)/area;
  return [add(add(linear,L,-i),K,-j),add(scale(p,i),q,j)];
}

function diagnostics({ material,pairs,colours },state,time) {
  let momentum = zero.slice(), angularMomentum = zero.slice(), kineticEnergy = 0;
  const bodies = state.map((b,i) => {
    const m = material[i];
    if (m.inverse) {
      const p = scale(b.velocity,m.mass);
      const rot = rigidInvariants([...b.omega,...b.orientation],m.inertia);
      momentum = add(momentum,p);
      angularMomentum = add(add(angularMomentum,rot.angularMomentum),cross(b.position,p));
      kineticEnergy += rot.energy + dot(b.velocity,p)/2;
    }
    return { position:b.position.slice(), velocity:b.velocity.slice(),
      omega:b.omega.slice(), orientation:b.orientation.slice() };
  });
  let maxAnchorError = 0, maxVelocityError = 0, maxAxisError = 0, maxAxisRateError = 0;
  for (const { a,b,r,s,u,v } of pairs) {
    const A = state[a], B = state[b];
    const l = rotate(A.orientation,r), k = rotate(B.orientation,s);
    maxAnchorError = Math.max(maxAnchorError,Math.hypot(...add(sub(B.position,A.position),sub(k,l))));
    maxVelocityError = Math.max(maxVelocityError,Math.hypot(...sub(at(A,l),at(B,k))));
    if (u) {
      const p = rotate(A.orientation,u), q = rotate(B.orientation,v);
      maxAxisError = Math.max(maxAxisError,Math.hypot(...sub(p,q)));
      maxAxisRateError = Math.max(maxAxisRateError,Math.hypot(...cross(unit(add(p,q)),sub(spin(A),spin(B)))));
    }
  }
  return { time,bodies,momentum,angularMomentum,kineticEnergy,colours:colours.length,
    maxAnchorError,maxVelocityError,maxAxisError,maxAxisRateError };
}

export function createCPURigid(options) {
  const config = prepare(options);
  const { initial, material, colours, pairs, dt, iterations } = config;
  let ticks = 0, state = initial, closed = false;
  function active() {
    if (closed) throw new Error('Rigid simulation has been destroyed');
  }
  function project(trial,position) {
    const src = position ? state : trial;
    const k = position ? 1/dt : 1;
    for (let pass=0; pass<iterations; pass++) for (const group of colours) for (const index of group) {
      const joint = pairs[index], { a,b,r,s } = joint;
      const [J,T] = impulse(trial[a],trial[b],material[a],material[b],joint,position);
      src[a] = apply(src[a],material[a],r,J,T,k);
      src[b] = apply(src[b],material[b],s,J,T,-k);
      valid(src[a],material[a],dt);
      valid(src[b],material[b],dt);
      if (position) {
        trial[a] = drift(src[a],material[a],dt);
        trial[b] = drift(src[b],material[b],dt);
      }
    }
  }
  function advance() {
    const trial = state.map((b,i) => drift(b,material[i],dt));
    if (pairs.length) {
      project(trial,true);
      project(trial,false);
    }
    trial.forEach((b,i) => valid(b,material[i],dt));
    state = trial;
  }
  function step(count = 1) {
    active();
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(ticks+count)) {
      throw new RangeError('Expected a safe integer tick count');
    }
    try {
      if (!ticks && count && pairs.length) project(state,false);
      for (let i=0; i<count; i++) advance();
      ticks += count;
    } catch (error) {
      closed = true;
      throw error;
    }
  }
  return { step, snapshot() { active(); return diagnostics(config,state,ticks*dt); },
    destroy() { closed = true; } };
}

// State and coefficients use padded vec3 rows, except scalar-first q.
// Accelerations are in world coordinates. Torque and spin use body axes.
function motionShader(dt) {
  return `
const dt = ${dt}f;
struct Body { x:vec4f, v:vec4f, q:vec4f, w:vec4f }
struct Material { inv:vec4f, accel:vec4f, drive:vec4f, gyro:vec4f }
struct Spin { w:vec3f, q:vec4f }
@group(0) @binding(0) var<storage,read_write> start:array<Body>;
@group(0) @binding(1) var<storage,read_write> trial:array<Body>;
@group(0) @binding(2) var<storage,read> materials:array<Material>;
@group(0) @binding(3) var<storage,read_write> fault:atomic<u32>;
@group(0) @binding(4) var<storage,read> mode:u32;

fn checked(b:Body, m:Material) -> Body {
  let peak=max(abs(b.x),max(abs(b.v),abs(b.w)));
  if (!(all(peak<=vec4f(1e6)) && all(abs(b.q)<=vec4f(1.001))
     && dt*m.gyro.w*(length(b.w.xyz)+dt*length(m.drive.xyz))<=0.5)) {
    atomicOr(&fault,1u);
    return Body(vec4f(0),vec4f(0),vec4f(1,0,0,0),vec4f(0));
  }
  return b;
}
fn rate(s:Spin,m:Material)->Spin {
  let w=s.w;
  return Spin(m.drive.xyz+m.gyro.xyz*w.yzx*w.zxy,
    0.5*vec4f(-dot(s.q.yzw,w),s.q.x*w+cross(s.q.yzw,w)));
}
fn offsetSpin(s:Spin,k:Spin,h:f32)->Spin {
  return Spin(s.w+h*k.w,s.q+h*k.q);
}
fn drift(b:Body,m:Material)->Body {
  if (m.inv.w==0 && all(b.w==vec4f(0))) { return checked(Body(b.x+dt*b.v,b.v,b.q,b.w),m); }
  let s=Spin(b.w.xyz,b.q);
  let a=rate(s,m);
  let c=rate(offsetSpin(s,a,dt*0.5),m);
  let d=rate(offsetSpin(s,c,dt*0.5),m);
  let e=rate(offsetSpin(s,d,dt),m);
  let z=offsetSpin(s,Spin(a.w+2*(c.w+d.w)+e.w,a.q+2*(c.q+d.q)+e.q),dt/6);
  return checked(Body(b.x+dt*(b.v+(dt*0.5)*m.accel),b.v+dt*m.accel,
    normalize(z.q),vec4f(z.w,0)),m);
}`;
}

const integrate = `
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if (i>=arrayLength(&start)) { return; }
  let m=materials[i];
  var b=start[i];
  for (var tick=0u;tick<mode;tick++) { b=drift(b,m); }
  trial[i]=b;
}`;

function constraints(localIterations) {
  return `
struct Joint { r:vec4f, s:vec4f, u:vec4f, v:vec4f }
struct Impulse { linear:vec3f, angular:vec3f }
@group(0) @binding(5) var<storage,read> joints:array<Joint>;

fn rot(q:vec4f,x:vec3f,k:f32)->vec3f {
  return x+2*cross(q.yzw,cross(q.yzw,x)+(k*q.x)*x);
}
fn spin(b:Body)->vec3f { return rot(b.q,b.w.xyz,1); }
fn response(b:Body,m:Material,x:vec3f)->vec3f {
  return rot(b.q,m.inv.xyz*rot(b.q,x,-1),1);
}
fn impulse(A:Body,B:Body,M:Material,N:Material,joint:Joint,pos:bool)->Impulse {
  let r=rot(A.q,joint.r.xyz,1);
  let s=rot(B.q,joint.s.xyz,1);
  let rhs=select((B.v.xyz+cross(spin(B),s))-(A.v.xyz+cross(spin(A),r)),
                 (B.x.xyz-A.x.xyz)+(s-r),pos);
  let axes=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
  var columns:mat3x3f;
  for (var t=0;t<3;t++) {
    let e=axes[t];
    columns[t]=(M.inv.w+N.inv.w)*e+cross(response(A,M,cross(r,e)),r)
                                  +cross(response(B,N,cross(s,e)),s);
  }
  let factor=max(columns[0].x,max(columns[1].y,columns[2].z));
  let x=columns[0]/factor;
  let y=columns[1]/factor;
  let z=columns[2]/factor;
  let det=dot(x,cross(y,z));
  if (!(det>1e-7)) { atomicOr(&fault,2u); return Impulse(); }
  let solve=transpose(mat3x3f(cross(y,z),cross(z,x),cross(x,y)))*(1/(det*factor));
  let linear=solve*rhs;
  if (joint.u.w==0) { return Impulse(linear,vec3f(0)); }
  let u=rot(A.q,joint.u.xyz,1);
  let v=rot(B.q,joint.v.xyz,1);
  if (!(dot(u,v)>0)) { atomicOr(&fault,4u); return Impulse(); }
  let h=normalize(u+v);
  let p=normalize(cross(h,select(axes[1],axes[0],abs(h.x)<0.8)));
  let q=cross(h,p);
  let ap=response(A,M,p);
  let bp=response(B,N,p);
  let aq=response(A,M,q);
  let bq=response(B,N,q);
  let l=cross(ap,r)+cross(bp,s);
  let k=cross(aq,r)+cross(bq,s);
  let L=solve*l;
  let K=solve*k;
  let xx=dot(p,ap+bp)-dot(l,L);
  let xy=dot(p,aq+bq)-dot(l,K);
  let yy=dot(q,aq+bq)-dot(k,K);
  let area=xx*yy-xy*xy;
  if (!(xx>0 && yy>0 && area>1e-7*max(xx,yy)*max(xx,yy))) {
    atomicOr(&fault,8u);
    return Impulse();
  }
  let relative=select(spin(B)-spin(A),cross(u,v),pos);
  let a=dot(p,relative)-dot(l,linear);
  let b=dot(q,relative)-dot(k,linear);
  let i=(yy*a-xy*b)/area;
  let j=(xx*b-xy*a)/area;
  return Impulse(linear-i*L-j*K,i*p+j*q);
}
fn change(b:Body,m:Material,r:vec3f,J:Impulse,k:f32)->Body {
  if (m.inv.w==0) { return b; }
  let torque=cross(rot(b.q,r,1),J.linear)+J.angular;
  let v=b.v.xyz+(k*m.inv.w)*J.linear;
  let w=b.w.xyz+k*m.inv.xyz*rot(b.q,torque,-1);
  return checked(Body(b.x,vec4f(v,0),b.q,vec4f(w,0)),m);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u) {
  if (id.x>=arrayLength(&joints)) { return; }
  let joint=joints[id.x];
  let a=u32(joint.r.w);
  let b=u32(joint.s.w);
  let M=materials[a];
  let N=materials[b];
  let pos=mode==1u;
  var oldA=start[a];
  var oldB=start[b];
  var A=trial[a];
  var B=trial[b];
  for (var passIndex=0;passIndex<${localIterations};passIndex++) {
    let J=impulse(A,B,M,N,joint,pos);
    if (pos) {
      oldA=change(oldA,M,joint.r.xyz,J,1/dt);
      oldB=change(oldB,N,joint.s.xyz,J,-1/dt);
      A=drift(oldA,M);
      B=drift(oldB,N);
    } else {
      A=change(A,M,joint.r.xyz,J,1);
      B=change(B,N,joint.s.xyz,J,-1);
    }
  }
  if (pos) {
    start[a]=oldA;
    start[b]=oldB;
  }
  trial[a]=A;
  trial[b]=B;
}`;
}

function unpack(data) {
  const state = [];
  for (let i=0; i<data.length; i+=16) {
    const row = (offset,n=3) => Array.from(data.subarray(i+offset,i+offset+n));
    state.push({ position:row(0), velocity:row(4), orientation:row(8,4), omega:row(12) });
  }
  return state;
}

export async function createWebGPURigid(device,options) {
  const config = prepare(options);
  const { initial, material, colours, pairs, dt, iterations } = config;
  const ctx = createGPUContext(device);
  try {
    const state = new Float32Array(16*initial.length);
    const data = new Float32Array(state.length);
    initial.forEach(({ position,velocity,orientation,omega },i) => {
      const m = material[i];
      state.set([...position,0,...velocity,0,...orientation,...omega,0],16*i);
      data.set([...m.inv,m.inverse,...m.acceleration,0,...m.drive,0,...m.gyro,m.factor],16*i);
    });
    let start = ctx.buffer(state), trial = ctx.buffer(state.byteLength);
    const materials = ctx.buffer(data), fault = ctx.buffer(4);
    const mode = [ctx.buffer(4),ctx.buffer(new Uint32Array([1]))];
    const groups = colours.map(group => {
      const data = new Float32Array(16*group.length);
      group.forEach((index,i) => {
        const { a,b,r,s,u,v } = pairs[index];
        data.set([...r,a,...s,b,...(u ?? zero),u ? 1 : 0,...(v ?? zero),0],16*i);
      });
      return { buffer:ctx.buffer(data), width:Math.ceil(group.length/64) };
    });
    const code = motionShader(dt);
    const advance = await ctx.kernel(code+integrate,'Rigid body RK4');
    // Disjoint pairs can run all their iterations locally. Shared bodies
    // require a global barrier (separate dispatch) after each colour.
    const sweeps = groups.length > 1 ? iterations : 1;
    const project = groups.length
      ? await ctx.kernel(code+constraints(iterations/sweeps),'Rigid body joint impulses') : null;
    const limit = Math.max(1,Math.min(128,Math.floor(512/(1+2*groups.length*sweeps))));
    function sweep(encoder,buffers,position) {
      for (let j=0; j<sweeps; j++) for (const { buffer,width } of groups) {
        project(encoder,[...buffers,mode[position],buffer],width);
      }
    }
    async function step(count,ticks) {
      while (count) {
        const batch = Math.min(count,limit);
        const encoder = ctx.encoder();
        if (!project) ctx.write(mode[1],new Uint32Array([batch]));
        else if (!ticks) sweep(encoder,[trial,start,materials,fault],0);
        for (let i=0; i<(project ? batch : 1); i++) {
          const buffers = [start,trial,materials,fault];
          advance(encoder,[...buffers,mode[1]],Math.ceil(initial.length/128));
          if (project) {
            sweep(encoder,buffers,1);
            sweep(encoder,buffers,0);
          }
          [start,trial] = [trial,start];
        }
        ctx.submit(encoder);
        const [flags] = await ctx.read(fault,Uint32Array);
        if (flags & 1) throw new RangeError('Rescale the body or reduce the rotation per tick');
        if (flags & 2) throw new RangeError('Ill-conditioned anchor response');
        if (flags & 4) throw new RangeError('Hinge rotated too far');
        if (flags & 8) throw new RangeError('Ill-conditioned hinge response');
        ticks += batch;
        count -= batch;
      }
    }
    return gpuSimulation(ctx,step,async ticks => diagnostics(config,unpack(await ctx.read(start)),ticks*dt));
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
