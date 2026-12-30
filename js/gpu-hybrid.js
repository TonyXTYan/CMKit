// Free-surface particle / grid transfers on a staggered 2D velocity grid.
import { grid2D } from './fluid-grid.js';
import { finite, positive, nonnegative } from './fluid-values.js';
import { createGPUContext } from './gpu-runtime.js';
import { createGPUSort } from './gpu-sort.js';
import { createGPUProjection2D, defaultSweeps, pressureField } from './gpu-projection.js';
import { gpuSimulation } from './gpu-simulation.js';

const literal = x => Math.fround(x) + 'f';

function common(grid,dt,spacing) {
  const { nx,ny,px,py,nu,nv,dx,dy } = grid;
  return `
const size = vec2i(${nx},${ny});
const cell = vec2f(${literal(dx)},${literal(dy)});
const extent = vec2f(${literal(nx*dx)},${literal(ny*dy)});
const periodic = vec2<bool>(${px},${py});
const nu = ${nu}u;
const faces = ${nu+nv}u;
const dt = ${literal(dt)};
const radius = ${literal(spacing/2)};
struct Marker { p: vec2f, v: vec2f, affine: vec4f }
// 0 = closed or unsupported, 1 = awaiting extension, 2 = valid.
struct Face { speed: f32, state: u32 }

fn index(q: vec2i, dims: vec2i) -> vec2i {
  return select(clamp(q,vec2i(0),dims-1), (q+dims)%dims, periodic);
}
fn dimsOf(horizontal: bool) -> vec2i {
  let extra = select(vec2i(0,1),vec2i(1,0),horizontal);
  return size + select(extra,vec2i(0),periodic);
}
fn shiftOf(horizontal: bool) -> vec2f {
  return select(vec2f(0.5,0),vec2f(0,0.5),horizontal);
}
fn coordinates(f: u32) -> vec2i {
  let h = f < nu;
  let k = i32(select(f-nu,f,h));
  let stride = size.x + select(0,1,h);
  return index(vec2i(k%stride,k/stride),dimsOf(h));
}
fn faceIndex(q: vec2i, horizontal: bool) -> u32 {
  let ij = index(q,dimsOf(horizontal));
  let stride = size.x + select(0,1,horizontal);
  return u32(ij.x + stride*ij.y) + select(nu,0u,horizontal);
}
fn wall(q: vec2i, horizontal: bool) -> bool {
  if (horizontal) { return !periodic.x && (q.x == 0 || q.x == size.x); }
  return !periodic.y && (q.y == 0 || q.y == size.y);
}
fn weight(x: f32) -> f32 {
  let d = abs(x);
  let t = max(0.0,1.5-d);
  return select(0.5*t*t,0.75-x*x,d < 0.5);
}`;
}

// Stable radix sorting bins equal cell keys in marker order. Each range
// endpoint has a single writer, even in a cell containing many markers.
const keyCode = `
@group(0) @binding(0) var<storage,read> markers: array<Marker>;
@group(0) @binding(1) var<storage,read_write> keys: array<u32>;
@group(0) @binding(2) var<storage,read_write> ids: array<u32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&markers)) { return; }
  let q = clamp(vec2i(floor(markers[i].p/cell)),vec2i(0),size-1);
  keys[i] = u32(q.x+size.x*q.y);
  ids[i] = i;
}`;

const spanCode = `
@group(0) @binding(0) var<storage,read> keys: array<u32>;
@group(0) @binding(1) var<storage,read_write> spans: array<u32>;
@group(0) @binding(2) var<storage,read_write> fluid: array<u32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&keys)) { return; }
  let k = keys[i];
  if (i == 0u || keys[i-1u] != k) {
    spans[2u*k] = i;
    fluid[k] = 1u;
  }
  if (i+1u == arrayLength(&keys) || keys[i+1u] != k) {
    spans[2u*k+1u] = i+1u;
  }
}`;

function fields(access) {
  return `
@group(0) @binding(0) var<storage,${access}> u: array<f32>;
@group(0) @binding(1) var<storage,${access}> v: array<f32>;
@group(0) @binding(2) var<storage,${access}> old: array<Face>;

fn speedAt(f: u32) -> f32 {
  if (f < nu) { return u[f]; }
  return v[f-nu];
}
`;
}

function scatterCode([ax,ay]) {
  return fields('read_write') + `
@group(0) @binding(3) var<storage,read> markers: array<Marker>;
@group(0) @binding(4) var<storage,read> ids: array<u32>;
@group(0) @binding(5) var<storage,read> spans: array<u32>;
@group(0) @binding(6) var<storage,read> fluid: array<u32>;

fn key(q: vec2i) -> u32 {
  let pair = index(q,size);
  return u32(pair.x + size.x*pair.y);
}

// A clamped wall face can receive a second contribution from a ghost
// face. Retain both the zeroth and first moments for APIC.
fn moments(r: f32, k: i32, n: i32, wrap: bool) -> vec2f {
  var result = weight(r)*vec2f(1,r);
  if (!wrap && (k == 0 || k == n-1)) {
    let ghost = r + select(1.0,-1.0,k == 0);
    result += weight(ghost)*vec2f(1,ghost);
  }
  return result;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let f = id.x;
  if (f >= faces) { return; }
  let h = f < nu;
  let q = coordinates(f);
  let dims = dimsOf(h);
  let centre = vec2f(q) + shiftOf(h);
  let first = q - select(vec2i(1,2),vec2i(2,1),h);
  var mass = 0.0;
  var momentum = 0.0;
  // One face owns its entire sum, so no floating point atomics are
  // needed. A quadratic face stencil can overlap twelve marker cells.
  for (var j = first.y; j <= q.y+1; j++) {
    for (var i = first.x; i <= q.x+1; i++) {
      let c = vec2i(i,j);
      let b = index(c,size);
      if ((!periodic.x && b.x != i) || (!periodic.y && b.y != j)) { continue; }
      let k = u32(b.x + size.x*b.y);
      if (fluid[k] == 0u) { continue; }
      let face = centre - vec2f(c-b);
      for (var s = spans[2u*k]; s < spans[2u*k+1u]; s++) {
        let marker = markers[ids[s]];
        let r = face - marker.p/cell;
        let a = moments(r.x,q.x,dims.x,periodic.x);
        let bWeight = moments(r.y,q.y,dims.y,periodic.y);
        let w = a.x*bWeight.x;
        let offset = cell*vec2f(a.y*bWeight.x,a.x*bWeight.y);
        let gradient = select(marker.affine.zw,marker.affine.xy,h);
        mass += w;
        momentum += w*select(marker.v.y,marker.v.x,h) + dot(gradient,offset);
      }
    }
  }
  var speed = 0.0;
  if (mass > 0.0) { speed = momentum/mass; }
  let closed = wall(q,h);
  let other = q-select(vec2i(0,1),vec2i(1,0),h);
  let open = fluid[key(q)] != 0u || fluid[key(other)] != 0u;
  let state = select(select(0u,1u,mass>0.0),2u,open);
  old[f] = Face(speed,select(state,0u,closed));
  let forced = select(speed + dt*select(${literal(ay)},${literal(ax)},h),0.0,closed);
  if (h) { u[f] = forced; } else { v[f-nu] = forced; }
}`;
}

// Extend increments, not absolute velocity, through two air layers.
// Each sweep reads the preceding sweep without any in-place dependencies.
function extendCode(last,tolerance) {
  const bindings = last ? `
@group(0) @binding(0) var<storage,read_write> u: array<f32>;
@group(0) @binding(1) var<storage,read_write> v: array<f32>;
@group(0) @binding(2) var<storage,read> old: array<Face>;
@group(0) @binding(3) var<storage,read> tmp: array<Face>;
@group(0) @binding(4) var<storage,read_write> fault: atomic<u32>;
fn previous(f: u32) -> Face { return tmp[f]; }` : fields('read') + `
@group(0) @binding(3) var<storage,read_write> tmp: array<Face>;
${tolerance ? `@group(0) @binding(4) var<storage,read> fluid: array<u32>;
@group(0) @binding(5) var<storage,read_write> fault: atomic<u32>;` : ''}
fn previous(f: u32) -> Face { return Face(speedAt(f),old[f].state); }`;
  return bindings + `
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let f = id.x;
  if (f >= faces) { return; }
  ${tolerance ? `
  // Air extension leaves all faces adjacent to occupied cells unchanged.
  if (f < arrayLength(&fluid) && fluid[f] != 0u) {
    let k = f + f/u32(size.x);
    let divergence = (u[k+1u]-u[k])/cell.x + (v[f+u32(size.x)]-v[f])/cell.y;
    if (!(abs(divergence) <= ${literal(tolerance)})) { atomicOr(&fault,4u); }
  }` : ''}
  let h = f < nu;
  var value = previous(f);
  if (value.state == 1u) {
    let q = coordinates(f);
    let offsets = array(vec2i(-1,0),vec2i(1,0),vec2i(0,-1),vec2i(0,1));
    var sum = 0.0;
    var count = 0.0;
    for (var i = 0u; i < 4u; i++) {
      let k = faceIndex(q+offsets[i],h);
      let other = previous(k);
      if (other.state == 2u) {
        sum += other.speed-old[k].speed;
        count += 1.0;
      }
    }
    if (count > 0.0) { value = Face(old[f].speed + sum/count,2u); }
  }
  ${last ? `
    if (!(abs(value.speed)*dt <= 0.400001*select(cell.y,cell.x,h))) {
      atomicOr(&fault,1u);
      value.speed = 0.0;
    }
    if (h) { u[f] = value.speed; } else { v[f-nu] = value.speed; }` : 'tmp[f] = value;'}
}`;
}

function gatherCode(blend,apic) {
  return fields('read') + `
@group(0) @binding(3) var<storage,read_write> markers: array<Marker>;
@group(0) @binding(4) var<storage,read_write> fault: atomic<u32>;

fn sampleFace(p: vec2f, h: bool) -> vec4f {
  let centre = p/cell-shiftOf(h);
  let first = vec2i(floor(centre-0.5));
  var result = vec4f(0);
  for (var j = first.y; j < first.y+3; j++) {
    for (var i = first.x; i < first.x+3; i++) {
      let q = vec2i(i,j);
      let r = vec2f(q)-centre;
      let f = faceIndex(q,h);
      let speed = speedAt(f);
      result += (weight(r.x)*weight(r.y))*vec4f(speed,speed-old[f].speed,r*speed);
    }
  }
  return result;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&markers)) { return; }
  var marker = markers[i];
  let x = sampleFace(marker.p,true);
  let y = sampleFace(marker.p,false);
  let pic = vec2f(x.x,y.x);
  marker.v = mix(pic,marker.v+vec2f(x.y,y.y),${literal(blend)});
  ${apic ? 'marker.affine = 4.0*vec4f(x.zw/cell,y.zw/cell);' : ''}
  let q = marker.p+dt*pic;
  for (var k = 0u; k < 2u; k++) {
    let a = q[k];
    let length = extent[k];
    if (periodic[k]) {
      let wrapped = select(a,a+length,a < 0.0);
      marker.p[k] = select(wrapped,wrapped-length,wrapped >= length);
    } else {
      let upper = length-radius;
      marker.p[k] = clamp(a,radius,upper);
      if ((a <= radius && marker.v[k] < 0.0) || (a >= upper && marker.v[k] > 0.0)) {
        marker.v[k] = 0.0;
        marker.affine[2u*k] = 0.0;
        marker.affine[2u*k+1u] = 0.0;
      }
    }
  }
  if (!(all(abs(marker.v) <= vec2f(1e12)) && all(abs(marker.affine) <= vec4f(1e12)) &&
        all(marker.p >= vec2f(0)) && all(marker.p <= extent))) {
    atomicOr(&fault,2u);
    return;
  }
  markers[i] = marker;
}`;
}

function prepare(options) {
  const grid = grid2D(options);
  const { nx,ny,dx,dy,px,py } = grid;
  const { positions, velocities, affine, method = 'apic', dt, spacing = Math.min(dx,dy)/2,
    density = 1000, acceleration = [0,-9.81], flipRatio = 1, solver = 'auto',
    iterations = defaultSweeps(grid), tolerance } = options;
  const count = positions?.length;
  const apic = method === 'apic';
  if (!Array.isArray(positions) || !count || count > 65535 || !['pic','flip','apic'].includes(method) ||
      (velocities !== undefined && velocities?.length !== count) ||
      (affine !== undefined && (!apic || affine?.length !== count)) ||
      ![dx,dy].every(h => h >= 1e-8 && h <= 1e8) ||
      positive(spacing) > Math.min(dx,dy) || nonnegative(flipRatio) > 1 ||
      (method !== 'flip' && options.flipRatio !== undefined) ||
      !['auto','relaxation'].includes(solver) || !Number.isInteger(iterations) || iterations < 1 || iterations > 4096 ||
      !(positive(dt) >= 1e-10 && dt <= 1e5) ||
      (tolerance !== undefined && !(positive(tolerance) >= 1e-30 && tolerance <= 1e30)) ||
      options.maxStep !== undefined || options.maxIterations !== undefined) {
    throw new RangeError('Invalid GPU marker settings');
  }
  const mass = positive(positive(density)*spacing*spacing);
  positive(mass*count);
  positive(density/dt);
  const width = nx*dx, height = ny*dy, r = spacing/2;
  if (Math.fround(r) < 2**-126 || (!px && Math.fround(width-r) >= Math.fround(width)) ||
      (!py && Math.fround(height-r) >= Math.fround(height))) {
    throw new RangeError('Marker spacing too small for single precision');
  }
  function vector(x, length, max = 1e12) {
    if (x?.length !== length) throw new RangeError('Invalid marker vector');
    const row = Array.from(x);
    if (row.some(v => !Number.isFinite(v) || Math.abs(v) > max)) {
      throw new RangeError('Invalid marker vector');
    }
    return row;
  }
  const force = vector(acceleration,2);
  const data = new Float32Array(8*count);
  for (let i = 0; i < count; i++) {
    const [x,y] = vector(positions[i],2,Infinity);
    if ((px ? x < 0 || Math.fround(x) >= Math.fround(width) : x < r || x > width-r) ||
        (py ? y < 0 || Math.fround(y) >= Math.fround(height) : y < r || y > height-r)) {
      throw new RangeError('Marker outside domain');
    }
    data.set([x,y],8*i);
    if (velocities) data.set(vector(velocities[i],2),8*i+2);
    if (affine) data.set(vector(affine[i],4),8*i+4);
  }
  return { grid, dt, spacing, mass, density, apic, count, force, data, solver, iterations, tolerance,
    blend:method === 'flip' ? flipRatio : 0 };
}

function markerState(data,grid,apic,mass) {
  const { nx,ny,dx,dy } = grid;
  const positions = [], velocities = [], affine = apic ? [] : null;
  let x = 0, y = 0, angular = 0, kinetic = 0;
  for (let i=0; i<data.length; i+=8) {
    const [a,b,u,v,xx,xy,yx,yy] = data.subarray(i,i+8);
    positions.push([a,b]);
    velocities.push([u,v]);
    if (apic) affine.push([xx,xy,yx,yy]);
    x += u;
    y += v;
    angular += a*v-b*u + (yx*dx*dx - xy*dy*dy)/4;
    kinetic += u*u + v*v + ((xx*xx+yx*yx)*dx*dx + (xy*xy+yy*yy)*dy*dy)/4;
  }
  return { positions, velocities, affine, nx,ny,dx,dy, mass:mass*positions.length,
    momentum:[finite(x*mass),finite(y*mass)], angularMomentum:finite(mass*angular),
    kineticEnergy:finite(mass*kinetic/2) };
}

/** Quadratic PIC, FLIP or APIC in a rectangular tank. One tick advances
 * options.dt seconds. The caller owns the device and releases the solver. */
export async function createWebGPUHybridFluid2D(device, options = {}) {
  const { grid,dt,spacing,mass,density,apic,count,force,data,solver,iterations,blend,tolerance } = prepare(options);
  const { n,nu,nv,nx,dx,dy } = grid;
  const ctx = createGPUContext(device);
  try {
    const faces = Math.ceil((nu+nv)/128), particles = Math.ceil(count/128);
    if (device.limits.maxStorageBuffersPerShaderStage < 7 ||
        Math.max(faces,particles) > device.limits.maxComputeWorkgroupsPerDimension) {
      throw new RangeError('GPU marker solver exceeds device limits');
    }
    const projection = await createGPUProjection2D(ctx,grid,{ freeSurface:true,solver,iterations });
    const base = common(grid,dt,spacing);
    const bin = await ctx.kernel(base+keyCode,'Marker cell keys');
    const sort = await createGPUSort(ctx,count,{ keyBits:Math.ceil(Math.log2(n)) });
    const ranges = await ctx.kernel(spanCode,'Occupied cell spans');
    const scatter = await ctx.kernel(base+scatterCode(force),'Marker momentum to faces');
    const extend = await ctx.kernel(base+extendCode(false,tolerance),'First layer of air');
    const finish = await ctx.kernel(base+extendCode(true),'Second layer of air');
    const gather = await ctx.kernel(base+gatherCode(blend,apic),'Grid to markers');
    const markers = ctx.buffer(data);
    const keys = ctx.buffer(4*count), ids = ctx.buffer(4*count);
    const ordered = ctx.buffer(4*count), order = ctx.buffer(4*count);
    const spans = ctx.buffer(8*n), fluid = ctx.buffer(4*n);
    const u = ctx.buffer(4*nu), v = ctx.buffer(4*nv);
    const old = ctx.buffer(8*(nu+nv)), tmp = ctx.buffer(8*(nu+nv));
    const fault = ctx.buffer(4);
    const fields = [u,v,old];
    const extension = tolerance ? [...fields,tmp,fluid,fault] : [...fields,tmp];
    function tick(encoder) {
      bin(encoder,[markers,keys,ids],particles);
      sort(encoder,keys,ids,ordered,order);
      ctx.clear(encoder,fluid);
      ranges(encoder,[ordered,spans,fluid],particles);
      scatter(encoder,[...fields,markers,order,spans,fluid],faces);
      projection.project(encoder,u,v,fluid);
      extend(encoder,extension,faces);
      finish(encoder,[...fields,tmp,fault],faces);
      gather(encoder,[...fields,markers,fault],particles);
    }
    let sweeps = 0;
    async function advance(ticks, prior) {
      if (!(finite((prior+ticks)*dt) > prior*dt)) throw new RangeError('Unresolvable marker time');
      const batch = n <= 4096 ? 32 : Math.max(1,Math.floor(1024/(3*iterations+32)));
      for (let k = 0; k < ticks; k += batch) {
        const encoder = ctx.encoder();
        for (let i=k; i<Math.min(ticks,k+batch); i++) tick(encoder);
        ctx.submit(encoder);
        const [flags] = await ctx.read(fault,Uint32Array);
        if (flags & 1) throw new RangeError('Marker grid speed exceeds the 0.4-cell travel limit');
        if (flags & 2) throw new RangeError('Unrepresentable marker update');
        if (flags & 4) throw new RangeError('Unresolved grid divergence');
      }
      sweeps = iterations*ticks;
    }
    async function snapshot(ticks) {
      const state = markerState(await ctx.read(markers),grid,apic,mass);
      const result = { ...state,time:ticks*dt,grid:null };
      if (ticks) {
        const a = await ctx.read(u), b = await ctx.read(v);
        const mask = Uint8Array.from(await ctx.read(fluid,Uint32Array));
        const pressure = pressureField(await ctx.read(projection.phi),mask,density/dt,true);
        let divergence = 0;
        for (let k=0; k<n; k++) if (mask[k]) {
          const f = k + Math.floor(k/nx);
          const value = (a[f+1]-a[f])/dx + (b[k+nx]-b[k])/dy;
          divergence = Math.max(divergence,Math.abs(value));
        }
        result.grid = { u:a,v:b,fluid:mask,pressure,maxDivergence:finite(divergence),time:(ticks-1)*dt,
          dt,iterations:sweeps,solver:projection.solver };
      }
      return result;
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
