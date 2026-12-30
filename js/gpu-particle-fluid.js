import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';
import { createGPUParticleKernel } from './gpu-particle-kernel.js';
import { boxSupport, forceStepLimit } from './particle-fluid.js';
import { particleKernel } from './particle-kernel.js';
import { finite, positive } from './fluid-values.js';

function vector(row,d) {
  if (!(Array.isArray(row) || ArrayBuffer.isView(row)) || row.length !== d) {
    throw new RangeError('Wrong fluid vector dimension');
  }
  return Array.from(row,finite);
}

function prepare({ positions, velocities, spacing: h, dt, method = 'dfsph', density = 1000,
  gravity = 9.81, soundSpeed = 6, artificialViscosity = 0.05, kinematicViscosity = 0,
  surfaceTension = 0, capacity = 64, iterations = 12, bounds, planes = [], ...other } = {}) {
  const n = positions?.length, d = positions?.[0]?.length;
  if (Object.keys(other).length || !Array.isArray(positions) || !n || n > 65535 ||
      ![2,3].includes(d) || !['sph','pbf','dfsph'].includes(method) ||
      (velocities !== undefined && (!Array.isArray(velocities) || velocities.length !== n)) ||
      positive(h) < 1e-6 || h > 1e3 || positive(dt) < 1e-12 || dt > 1e3 ||
      positive(soundSpeed) < 1e-3 || soundSpeed > 1e4 ||
      !Number.isInteger(capacity) || capacity < 1 || capacity > 1024 ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 256) {
    throw new RangeError('Invalid WebGPU particle fluid options');
  }
  const particleMass = positive(positive(density)*h**d), mass = positive(n*particleMass);
  const limit = forceStepLimit(h,density,soundSpeed,gravity,artificialViscosity,kinematicViscosity,surfaceTension);
  const coordinateLimit = 2**19*h;
  const faces = [];
  if (bounds !== undefined) {
    if (!Array.isArray(bounds) || bounds.length !== 2) throw new RangeError('Invalid box');
    bounds = Array.from(bounds,row => vector(row,d));
    for (let i=0; i<d; i++) {
      const lo = bounds[0][i], hi = bounds[1][i];
      if (hi-lo < h || Math.max(Math.abs(lo),Math.abs(hi)) > coordinateLimit) {
        throw new RangeError('Invalid box dimensions');
      }
      const axis = [0,0,0];
      axis[i] = 1;
      faces.push({ normal:axis, offset:lo, speed:0 },
        { normal:axis.map(a => -a), offset:-hi, speed:0 });
    }
  }
  if (!Array.isArray(planes) || planes.length > 8) throw new RangeError('Expected up to eight planes');
  let wallSpeed = 0;
  for (const plane of planes) {
    const normal = vector(plane?.normal,d), offset = finite(plane.offset);
    const length = Math.hypot(...normal);
    if (Math.abs(length-1) > 1e-6 || Math.abs(offset) > coordinateLimit) {
      throw new RangeError('Expected a unit wall normal and resolvable offset');
    }
    const speed = plane.velocity === undefined ? 0 :
      vector(plane.velocity,d).reduce((s,v,i) => s + v*normal[i],0)/length;
    if (!Number.isFinite(speed) || Math.abs(speed) > 1e6) throw new RangeError('Excessive wall speed');
    wallSpeed = Math.max(wallSpeed,Math.abs(speed));
    faces.push({ normal:normal.map(x => x/length), offset, speed });
  }
  const speedLimit = 0.25*h/dt - wallSpeed - (method === 'sph' ? soundSpeed : 0);
  if (dt > limit || speedLimit < 0) throw new RangeError('Reduce the fixed fluid step');
  const x = new Float32Array(4*n), v = new Float32Array(4*n);
  // Subtract a common translation in double precision before packing
  // either side of a contact. The midpoint minimises the largest local
  // coordinate along each axis and preserves the neighbour hash range.
  const lo = Array(d).fill(Infinity), hi = Array(d).fill(-Infinity);
  const points = Array.from(positions,row => vector(row,d));
  for (let i=0; i<n; i++) {
    const p = points[i];
    const u = velocities === undefined ? [0,0,0] : vector(velocities[i],d);
    if (Math.hypot(...u) > Math.min(speedLimit,1e6) || p.some(t => Math.abs(t) > coordinateLimit)) {
      throw new RangeError('Reduce the step or rescale the particle state');
    }
    for (const face of faces) {
      const distance = p.reduce((s,value,k) => s + value*face.normal[k],-face.offset);
      if (distance < h*(0.5-1e-6)) throw new RangeError('Initial particle intersects a wall');
    }
    for (let k=0; k<d; k++) {
      lo[k] = Math.min(lo[k],p[k]);
      hi[k] = Math.max(hi[k],p[k]);
    }
    v.set(u,4*i);
  }
  const origin = lo.map((a,k) => (a+hi[k])/2);
  const seen = new Set();
  for (let i=0; i<n; i++) {
    for (let k=0; k<d; k++) x[4*i+k] = points[i][k]-origin[k];
    const key = x.subarray(4*i,4*i+d).join(',');
    if (seen.has(key)) throw new RangeError('Coincident particle centres in single precision');
    seen.add(key);
  }
  return { n, d, h, dt, x, v, origin, particleMass, mass, gravity, bounds, faces,
    extraPlanes: planes.length, wallSpeed, speedLimit, coordinateLimit,
    kernel: { dimension:d, spacing:h, method, density, soundSpeed, artificialViscosity,
      kinematicViscosity, surfaceTension, capacity, iterations } };
}

const literal = value => Math.fround(value)+'f';
const vec3 = v => 'vec3f('+[v[0],v[1],v[2] ?? 0].map(literal).join(',')+')';

// Generate the same inclusion-exclusion sum as boxSupport(). The xyz
// components are the negative density gradient, w the ghost density.
function boxShaders({ bounds:[lo,hi], h, d }) {
  const low = vec3(lo.map(a => a+h/2)), high = vec3(hi.map(a => a-h/2));
  const boxSupport = `
fn boxSupport(p: vec3f) -> vec4f {
  let h = ${literal(h)};
  let a = p - ${vec3(lo.map(q => q-h/2))};
  let b = p - ${vec3(hi.map(q => q+h/2))};
  var mask = 0u;
  for (var j = 0u; j < ${d}u; j++) {
    if (a[j] < 2.0*h) { mask |= 1u << (2u*j); }
    if (b[j] > -2.0*h) { mask |= 2u << (2u*j); }
  }
  var result = vec4f(0);
  for (var bits = mask; bits != 0u; bits = (bits-1u) & mask) {
    if ((bits & (bits >> 1u) & 21u) != 0u) { continue; }
    var delta = vec3f(0);
    for (var j = 0u; j < ${d}u; j++) {
      if ((bits & (1u << (2u*j))) != 0u) { delta[j] = a[j]; }
      if ((bits & (2u << (2u*j))) != 0u) { delta[j] = b[j]; }
    }
    let axes = countOneBits(bits);
    let freeAxes = ${d}u - axes;
    let signFactor = select(1.0,-1.0,axes == 2u);
    for (var k = 0u; k <= freeAxes; k++) {
      let r = 0.5*sqrt(dot(delta,delta)/(h*h) + f32(k));
      if (r >= 1.0) { break; }
      let copies = select(select(4.0,2.0*f32(freeAxes),k == 1u),1.0,k == 0u);
      let t = 1.0-r;
      result += signFactor*copies*t*t*t * vec4f(5.0*delta/(h*h),t*(1.0+4.0*r));
    }
  }
  return result;
}
`;
  const resolveVelocity = `
fn resolveVelocity(point: vec4f, v: vec3f, dt: f32) -> vec3f {
  let p = point.xyz;
  let tol = min(vec3f(${literal(1e-4*h)}),5e-7*max(vec3f(${literal(h)}),abs(p)));
  let u = select(v,max(v,vec3f(0)),p <= ${low}+tol);
  return select(u,min(u,vec3f(0)),p >= ${high}-tol);
}
`;
  return { boxSupport, resolveVelocity, clip: 'return clamp(p,'+low+','+high+');' };
}

// At oblique intersections a later contact may release an earlier one.
// Project velocities with a non-negative accumulated impulse per face.
function wallShaders(options) {
  const { faces, bounds, h, extraPlanes, wallSpeed, origin } = options;
  const local = bounds?.map(row => row.map((a,k) => a-origin[k]));
  const box = bounds ? boxShaders({ ...options, bounds:local }) : { clip:'return p;', resolveVelocity:'' };
  if (!extraPlanes) return box;
  const normals = faces.map(f => vec3(f.normal)).join(',');
  const radii = faces.map(f => literal(origin.reduce((a,x,k) => a-x*f.normal[k],f.offset)+h/2)).join(',');
  const speeds = faces.map(f => literal(f.speed)).join(',');
  const resolveVelocity = `
const wallCount = ${faces.length}u;
const normals = array(${normals});
const initial = array(${radii});
const speeds = array(${speeds});

fn clearance(p: vec3f, t: f32, j: u32) -> vec2f {
  let distance = initial[j] + speeds[j]*t;
  let scale = max(${literal(h)},abs(distance)+dot(abs(p),abs(normals[j])));
  return vec2f(distance - dot(p,normals[j]),min(${literal(1e-4*h)},5e-7*scale));
}

fn resolveVelocity(point: vec4f, v: vec3f, dt: f32) -> vec3f {
  let tolerance = 1e-6*max(${literal(Math.max(1,wallSpeed))},length(v));
  var result = v;
  var lambda: array<f32,wallCount>;
  var contacts = 0u;
  for (var j = 0u; j < wallCount; j++) {
    let gap = clearance(point.xyz,point.w,j);
    if (gap.x >= -gap.y) { contacts |= 1u << j; }
  }
  if (contacts == 0u) { return result; }
  for (var sweep = 0u; sweep < 256u; sweep++) {
    var change = 0.0;
    for (var j = 0u; j < wallCount; j++) {
      if ((contacts & (1u << j)) == 0u) { continue; }
      let delta = max(-lambda[j],speeds[j]-dot(result,normals[j]));
      result += delta*normals[j];
      lambda[j] += delta;
      change = max(change,abs(delta));
    }
    if (change <= tolerance) { return result; }
  }
  atomicOr(&fault,16u);
  return result;
}
`;
  const clip = `
  var result = p;
  for (var sweep = 0u; sweep < 256u; sweep++) {
    var moved = false;
    for (var j = 0u; j < wallCount; j++) {
      let gap = clearance(result,t,j);
      if (gap.x > gap.y) {
        result += gap.x*normals[j];
        moved = true;
      }
    }
    if (!moved) { return result; }
  }
  atomicOr(&fault,16u);
  return result;`;
  return { ...box, resolveVelocity, clip };
}

const halfKick = `
@group(0) @binding(0) var<storage,read_write> v: array<vec4f>;
@group(0) @binding(1) var<storage,read> params: vec4f;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&v)) { v[id.x].y -= params.y; }
}`;

function driftShader({ resolveVelocity, clip }, { coordinateLimit, origin }) {
  return `
@group(0) @binding(0) var<storage,read_write> positions: array<vec4f>;
@group(0) @binding(1) var<storage,read_write> velocities: array<vec4f>;
@group(0) @binding(2) var<storage,read> params: vec4f;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;
${resolveVelocity}
fn projectPosition(p: vec3f, t: f32) -> vec3f { ${clip} }
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&positions)) { return; }
  let old = positions[i];
  let dt = params.x;
  var v = velocities[i].xyz;
  ${resolveVelocity ? 'v = resolveVelocity(old,v,dt);' : ''}
  if (!(length(v) <= params.z)) { atomicOr(&fault,32u); }
  let point = vec4f(projectPosition(old.xyz+dt*v,params.w),params.w);
  v.y -= params.y;
  ${resolveVelocity ? 'v = resolveVelocity(point,v,dt);' : ''}
  let extent = max(abs(point.xyz),abs(point.xyz+${vec3(origin)}));
  if (!all(extent <= vec3f(${literal(coordinateLimit)})) || !all(abs(v) <= vec3f(1e6))) {
    atomicOr(&fault,64u);
    return;
  }
  positions[i] = point;
  velocities[i] = vec4f(v,0);
}`;
}

// Snapshot diagnostics use the CPU density kernel on the read-back state.
// Subtracting the change of momentum from the gravity impulse accounts
// for both contact and pressure impulses, up to floating-point residuals.
function diagnostics({ n, d, h, origin, particleMass, mass, gravity, bounds, kernel }) {
  const box = bounds && boxSupport(bounds,n,h,d);
  const measure = particleKernel(n,h,{ dimensions:d, method:'sph', box, density:kernel.density }).measure;
  const state = Object.fromEntries(['x','y','z','vx','vy','vz'].map(key => [key,new Float64Array(n)]));
  return (x,v,before,time,duration) => {
    const positions = [], velocities = [];
    const momentum = Array(d).fill(0), centre = Array(d).fill(0), wallImpulse = Array(d).fill(0);
    const angularMomentum = [0,0,0];
    let kineticEnergy = 0;
    for (let i=0; i<n; i++) {
      const j = 4*i;
      const p = Array.from(x.subarray(j,j+d),(a,k) => a+origin[k]), u = Array.from(v.subarray(j,j+d));
      positions.push(p);
      velocities.push(u);
      [state.x[i],state.y[i],state.z[i]=0] = p;
      [state.vx[i],state.vy[i],state.vz[i]=0] = u;
      for (let k=0; k<d; k++) {
        momentum[k] += particleMass*u[k];
        centre[k] += p[k]/n;
        kineticEnergy += 0.5*particleMass*u[k]**2;
        if (before) wallImpulse[k] += particleMass*(before[j+k]-u[k]);
      }
      for (let k=0; k<3; k++) {
        const a = (k+1)%3, b = (k+2)%3;
        angularMomentum[k] += particleMass*((p[a] ?? 0)*v[j+b]-(p[b] ?? 0)*v[j+a]);
      }
    }
    if (before) wallImpulse[1] -= mass*gravity*duration;
    return { time, positions, velocities, particleMass, mass, centre, momentum, angularMomentum,
      wallImpulse, kineticEnergy:finite(kineticEnergy), ...measure(state) };
  };
}

/** Fixed-tick SPH, PBF or DFSPH with prescribed planes and optional box. */
export async function createWebGPUParticleFluid(device,options) {
  const config = prepare(options);
  const { n, x, v, dt, gravity, coordinateLimit, wallSpeed, faces, speedLimit, kernel } = config;
  const ctx = createGPUContext(device);
  try {
    const walls = wallShaders(config);
    const fluid = await createGPUParticleKernel(ctx,n,{ ...kernel,
      boxSupport:walls.boxSupport, resolveVelocity:walls.resolveVelocity });
    const gravityKick = gravity && await ctx.kernel(halfKick,'First half gravity kick');
    const drift = await ctx.kernel(driftShader(walls,config),'Fluid drift and wall contacts');
    const positions = ctx.buffer(x), velocities = ctx.buffer(v);
    const before = faces.length && ctx.buffer(v.byteLength);
    const df = kernel.method === 'dfsph';
    const maxBatch = df ? Math.max(1,Math.floor(512/(12+4*kernel.iterations))) : 32;
    const groups = Math.ceil(n/128);
    // Separate parameter buffers keep each moving-plane time fixed until submission.
    const steps = Array.from({ length:wallSpeed ? maxBatch : 1 },() =>
      ctx.buffer(new Float32Array([dt,dt*gravity/2,speedLimit*(1+1e-6),0])));
    let duration = 0, summarise;
    async function advance(ticks,prior) {
      duration = ticks*dt;
      if (wallSpeed) {
        const end = (prior+ticks)*dt;
        if (prior+ticks > 2**23 || faces.some(f => Math.abs(f.offset+f.speed*end) > coordinateLimit)) {
          throw new RangeError('Moving plane exceeds the resolvable time or position range');
        }
      }
      let first = true;
      while (ticks) {
        const batch = Math.min(maxBatch,ticks);
        const encoder = ctx.encoder();
        if (before && first) encoder.copyBufferToBuffer(velocities,0,before,0,v.byteLength);
        for (let i=0; i<batch; i++) {
          const step = steps[wallSpeed ? i : 0];
          if (wallSpeed) ctx.write(step,new Float32Array([(prior+i+1)*dt]),12);
          if (gravityKick) gravityKick(encoder,[velocities,step],groups);
          // Validate the final configuration too. SPH and PBF leave
          // these rows untouched until the next kick, even across a
          // step boundary. DFSPH consumes its rows in the rate solve.
          fluid.kick(encoder,positions,velocities,step,!df && prior+i>0);
          drift(encoder,[positions,velocities,step,fluid.fault],groups);
          if (df) fluid.divergence(encoder,positions,velocities,step);
          else fluid.buildRows(encoder,positions,step);
        }
        ctx.submit(encoder);
        const flags = await fluid.check();
        if (flags & 16) throw new RangeError('Unresolved wall projection');
        if (flags & 32) throw new RangeError('Excessive particle travel, reduce dt');
        if (flags & 64) throw new RangeError('Invalid particle state after drift');
        first = false;
        ticks -= batch;
        prior += batch;
      }
    }

    async function snapshot(ticks) {
      summarise ??= diagnostics(config);
      return summarise(await ctx.read(positions),await ctx.read(velocities),
        before && ticks ? await ctx.read(before) : null,ticks*dt,duration);
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
