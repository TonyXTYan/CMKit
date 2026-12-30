import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';
import { finite, positive, integer } from './fluid-values.js';

const faces = ['left','right','bottom','top','back','front'];
const literal = x => Math.fround(x)+'f';

function primitive(q,d) {
  const rho = finite(q?.density), p = finite(q?.pressure);
  if (rho < 1e-8 || rho > 1e6 || p < 1e-8 || p > 1e10 || q?.velocity?.length !== d) {
    throw new RangeError('Invalid gas density, pressure or velocity dimension');
  }
  const values = [rho,0,0,0,p];
  for (let i=0; i<d; i++) {
    const v = finite(q.velocity[i]);
    if (Math.abs(v) > 1e5) throw new RangeError('Excessive gas speed');
    values[i+1] = v;
  }
  return values;
}

function boundary(option,d) {
  if (option === undefined || option === 'outflow') return 'outflow';
  if (option === 'wall' || option === 'periodic') return option;
  return primitive(option,d);
}

function prepare({ nx, ny = 1, nz = 1, width = 1, height = 1, depth = 1, gamma = 1.4,
  initial, solid = () => false, boundaries = {}, cfl = 0.4, dt, method = 'hllc', order = 2, maxStep } = {}) {
  const n = integer(nx,3)*integer(ny)*integer(nz);
  const d = nz > 1 ? 3 : ny > 1 ? 2 : 1;
  if (n > 2**21 || ny === 2 || nz === 2 || (d === 3 && ny === 1) ||
      finite(gamma) < 1.001 || gamma > 5 || !['hllc','hlle'].includes(method) ||
      ![1,2].includes(order) || positive(cfl) > 0.5 || positive(dt) < 1e-12 || dt > 1e4 ||
      maxStep !== undefined || typeof initial !== 'function' || typeof solid !== 'function' ||
      !boundaries || Object.keys(boundaries).some(name => !faces.slice(0,2*d).includes(name))) {
    throw new RangeError('Invalid WebGPU Euler flow options');
  }
  const size = [nx,ny,nz], widths = [width,height,depth].map((x,i) => positive(x)/size[i]);
  if (!widths.every(h => h >= 1e-8 && h <= 1e8)) throw new RangeError('Rescale the Euler grid');
  const [dx,dy,dz] = widths;
  const bc = faces.slice(0,2*d).map(name => boundary(boundaries[name],d));
  const periodic = [false,false,false];
  for (let a=0; a<d; a++) {
    periodic[a] = bc[2*a] === 'periodic';
    if (periodic[a] !== (bc[2*a+1] === 'periodic')) throw new RangeError('Unpaired periodic boundaries');
  }

  // A zero density marks a solid site throughout the simulation. Fluid
  // states must retain positive density and resolvable internal energy.
  const values = new Float32Array(5*n), blocked = new Uint8Array(n);
  let count = 0;
  for (let k=0; k<n; k++) {
    const x = (k%nx+0.5)*dx, y = (Math.floor(k/nx)%ny+0.5)*dy, z = (Math.floor(k/(nx*ny))+0.5)*dz;
    const obstacle = solid(x,y,z);
    if (typeof obstacle !== 'boolean') throw new RangeError('Expected a Boolean obstacle mask');
    if (obstacle) { blocked[k] = 1; continue; }
    count++;
    const [rho,u,v,w,p] = primitive(initial(x,y,z),d);
    const c = Math.sqrt(gamma*p/rho);
    const rate = (Math.abs(u)+c)/dx + (d > 1 ? (Math.abs(v)+c)/dy : 0) + (d > 2 ? (Math.abs(w)+c)/dz : 0);
    if (dt*rate > cfl) throw new RangeError('Initial Euler CFL exceeded, reduce dt');
    const internal = p/(gamma-1), energy = internal + 0.5*rho*(u*u+v*v+w*w);
    if (internal < 1e-5*energy) throw new RangeError('Initial internal energy is unresolved');
    values.set([rho,rho*u,rho*v,rho*w,energy],5*k);
  }
  if (!count) throw new RangeError('No gas cells');
  return { nx, ny, nz, n, d, dx, dy, dz, widths, size, periodic, bc, gamma, dt, cfl, method, order,
    volume:dx*dy*dz, values, blocked };
}

// Five tightly packed words per cell. In registers the first vector holds
// density and momentum (or velocity), the scalar total energy (or pressure).
function common({ n,nx,ny,nz,periodic,widths,d,gamma,dt }) {
  const inverse = widths.map((x,i) => i < d ? 1/x : 0);
  return `
const n = ${n}u;
const size = vec3u(${nx},${ny},${nz});
const stride = vec3u(1,${nx},${nx*ny});
const wrap = vec3<bool>(${periodic.join(',')});
const inverse = vec3f(${inverse.map(literal).join(',')});
const gamma = ${literal(gamma)};
const gm = ${literal(gamma-1)};
const dt = ${literal(dt)};
struct Packed { d: f32, x: f32, y: f32, z: f32, e: f32 }
struct State { a: vec4f, e: f32 }
fn pack(q: State) -> Packed { return Packed(q.a.x,q.a.y,q.a.z,q.a.w,q.e); }
fn load(q: Packed) -> State { return State(vec4f(q.d,q.x,q.y,q.z),q.e); }
fn primitive(q: Packed) -> State {
  let v = vec3f(q.x,q.y,q.z)/q.d;
  return State(vec4f(q.d,v),gm*(q.e-0.5*q.d*dot(v,v)));
}
// The lower face belongs to its cell. The high outer face is stored in
// a final plane, except on a periodic seam where the first face is reused.
fn next(k: u32, axis: u32) -> u32 {
  let s = stride[axis];
  if ((k/s)%size[axis]+1u < size[axis]) { return k+s; }
  return select(n,k+s-size[axis]*s,wrap[axis]);
}
fn highFace(k: u32, axis: u32) -> u32 {
  let right = next(k,axis);
  let s = stride[axis];
  return select(right,n+(k/(size[axis]*s))*s+k%s,right == n);
}
@group(0) @binding(0) var<storage,read> src: array<Packed>;
@group(0) @binding(1) var<storage,read_write> failure: atomic<u32>;
`;
}

const riemann = `
fn energy(q: State) -> f32 {
  return q.e/gm + 0.5*q.a.x*dot(q.a.yzw,q.a.yzw);
}
fn physical(q: State, j: u32) -> State {
  let u = q.a[j];
  let mass = q.a.x*u;
  var f = vec4f(mass,mass*q.a.yzw);
  f[j] += q.e;
  return State(f,u*(energy(q)+q.e));
}
fn flux(l: State, r: State, j: u32, useContact: bool) -> State {
  if (all(l.a == r.a) && l.e == r.e) { return physical(l,j); }
  let dl = l.a.x;
  let dr = r.a.x;
  let ul = l.a[j];
  let ur = r.a[j];
  let cl = sqrt(gamma*l.e/dl);
  let cr = sqrt(gamma*r.e/dr);
  let roots = sqrt(vec2f(dl,dr));
  let a = roots.x/(roots.x+roots.y);
  let b = 1.0-a;
  let jump = l.a.yzw-r.a.yzw;
  let c = sqrt(a*cl*cl + b*cr*cr + 0.5*gm*a*b*dot(jump,jump));
  let u = a*ul+b*ur;
  let sl = min(min(ul-cl,ur-cr),u-c);
  let sr = max(max(ul+cl,ur+cr),u+c);
  if (sl >= 0.0) { return physical(l,j); }
  if (sr <= 0.0) { return physical(r,j); }
  if (useContact) {
    let ml = dl*(sl-ul);
    let mr = dr*(sr-ur);
    let contact = (r.e-l.e+ml*ul-mr*ur)/(ml-mr);
    let pressure = l.e+ml*(contact-ul);
    if (pressure > 0.0 && sl < contact && contact < sr) {
      let left = contact >= 0.0;
      let q = State(select(r.a,l.a,left),select(r.e,l.e,left));
      let s = select(sr,sl,left);
      let ratio = (s-q.a[j])/(s-contact);
      let star = ratio*energy(q) + (pressure*contact-q.e*q.a[j])/(s-contact);
      let mass = q.a.x*ratio*contact;
      var f = vec4f(mass,mass*q.a.yzw);
      f[j] = mass*contact+pressure;
      return State(f,contact*(star+pressure));
    }
  }
  // HLLE remains available when the HLLC intermediate wave is invalid.
  let wl = sr/(sr-sl);
  let wr = -sl/(sr-sl);
  let diff = sl*wl;
  let fl = (wl*ul-diff)*dl;
  let fr = (wr*ur+diff)*dr;
  var f = vec4f(fl+fr,fl*l.a.yzw+fr*r.a.yzw);
  f[j] += wl*l.e+wr*r.e;
  let el = energy(l);
  let er = energy(r);
  return State(f,wl*ul*(el+l.e)+wr*ur*(er+r.e)+diff*(er-el));
}`;

function fluxBuffers(d,access) {
  return Array.from({ length:d },(_,a) =>
    `@group(0) @binding(${a+2}) var<storage,${access}> f${a}: array<Packed>;`).join('\n');
}

function faceShader(config) {
  const { d,bc,method,order } = config;
  const kinds = bc.map(q => Array.isArray(q) ? '2u' : q === 'wall' ? '1u' : '0u');
  const exterior = bc.map(q => Array.isArray(q)
    ? `State(vec4f(${q.slice(0,4).map(literal).join(',')}),${literal(q[4])})` : 'State()');
  const write = Array.from({ length:d },(_,a) =>
    `if (axis == ${a}u) { f${a}[k] = pack(value); }`);
  return common(config) + riemann + `
${fluxBuffers(d,'read_write')}
const kind = array(${kinds.join(',')});
const exterior = array(${exterior.join(',')});

fn previous(k: u32, axis: u32) -> u32 {
  let s = stride[axis];
  if ((k/s)%size[axis] != 0u) { return k-s; }
  return select(n,k+(size[axis]-1u)*s,wrap[axis]);
}
fn gas(k: u32) -> bool { return k < n && src[k].d != 0.0; }
fn slope(l: vec4f, r: vec4f) -> vec4f {
  let s = sign(l)*min(min(abs(l),abs(r)),0.25*abs(l+r));
  return select(vec4f(0),s,l*r > vec4f(0));
}
fn reconstruct(k: u32, axis: u32, side: f32) -> State {
  let q = primitive(src[k]);
  ${order === 2 ? `
  let i = previous(k,axis);
  let j = next(k,axis);
  if (gas(i) && gas(j)) {
    let l = primitive(src[i]);
    let r = primitive(src[j]);
    let a = q.a + side*slope(q.a-l.a,r.a-q.a);
    let e = q.e + side*slope(vec4f(q.e-l.e),vec4f(r.e-q.e)).x;
    // A very large jump can round a reconstructed tiny state to zero.
    if (a.x > 0.0 && e > 0.0) { return State(a,e); }
  }` : ''}
  return q;
}

fn interfaceFlux(i: u32, k: u32, axis: u32) -> State {
  let left = gas(i);
  let right = gas(k);
  if (!left && !right) { return State(); }
  let j = axis+1u;
  var l: State;
  var r: State;
  if (left) { l = reconstruct(i,axis,1.0); }
  if (right) { r = reconstruct(k,axis,-1.0); }
  var wall = false;
  if (!left || !right) {
    let face = 2u*axis + select(0u,1u,left);
    // An interior solid always reflects. A prescribed state supplies
    // only the exterior trace of the Riemann problem.
    let mode = select(1u,kind[face],i == n || k == n);
    wall = mode == 1u;
    var ghost = l;
    if (!left) { ghost = r; }
    if (wall) { ghost.a[j] = -ghost.a[j]; }
    if (mode == 2u) { ghost = exterior[face]; }
    if (left) { r = ghost; } else { l = ghost; }
  }
  let f = flux(l,r,j,${method === 'hllc'});
  if (wall) {
    // Exact slip-wall symmetry. Only normal momentum crosses the face.
    var result: State;
    result.a[j] = f.a[j];
    return result;
  }
  return f;
}
fn storeFlux(axis: u32, k: u32, value: State) {
  ${write.join('\n  ')}
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  let axis = id.y;
  if (k >= n || atomicLoad(&failure) != 0u) { return; }
  storeFlux(axis,k,interfaceFlux(previous(k,axis),k,axis));
  if (next(k,axis) == n) {
    storeFlux(axis,highFace(k,axis),interfaceFlux(k,n,axis));
  }
}`;
}

function updateShader(config) {
  const { d,cfl } = config;
  const changes = Array.from({ length:d },(_,a) => `
  let lo${a} = load(f${a}[k]);
  let hi${a} = load(f${a}[highFace(k,${a}u)]);
  rhs.a += inverse[${a}u]*(lo${a}.a-hi${a}.a);
  rhs.e += inverse[${a}u]*(lo${a}.e-hi${a}.e);`);
  return common(config) + `
${fluxBuffers(d,'read')}
@group(0) @binding(${d+2}) var<storage,read> base: array<Packed>;
@group(0) @binding(${d+3}) var<storage,read_write> dst: array<Packed>;
@group(0) @binding(${d+4}) var<storage,read> weight: f32;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= n || atomicLoad(&failure) != 0u || src[k].d == 0.0) { return; }
  var rhs: State;
  ${changes.join('')}
  let old = load(base[k]);
  let q = load(src[k]);
  let a = old.a + weight*((q.a-old.a) + dt*rhs.a);
  let e = old.e + weight*((q.e-old.e) + dt*rhs.e);
  let density = a.x;
  let exponent = 0x7f800000u;
  if (any((bitcast<vec4u>(a) & vec4u(exponent)) == vec4u(exponent)) ||
      (bitcast<u32>(e) & exponent) == exponent || !(density >= 1e-8 && density <= 1e6 && e > 0.0 && e <= 2e16)) {
    atomicOr(&failure,1u);
    return;
  }
  let v = a.yzw/density;
  if (!all(abs(v) <= vec3f(1e5))) {
    atomicOr(&failure,1u);
    return;
  }
  let internal = e - 0.5*density*dot(v,v);
  let pressure = gm*internal;
  if (!(pressure >= 1e-8 && pressure <= 1e10 && internal >= 1e-5*e)) {
    atomicOr(&failure,1u);
    return;
  }
  let speed = sqrt(gamma*pressure/density);
  let courant = dt*dot(abs(v)+vec3f(speed),inverse);
  if (!(courant <= ${literal(cfl)})) { atomicOr(&failure,2u); return; }
  dst[k] = pack(State(a,e));
}`;
}

function unpack(config,state,time,substeps) {
  const { nx, ny, nz, dx, dy, dz, d, n, blocked, volume, gamma } = config;
  const [density,u,v,w,pressure,energy] = Array.from({ length:6 },() => new Float64Array(n));
  const momentum = Array(d).fill(0);
  let mass = 0, totalEnergy = 0, maxMach = 0;
  for (let k=0; k<n; k++) if (!blocked[k]) {
    const i = 5*k;
    const rho = density[k] = positive(state[i]);
    u[k] = state[i+1]/rho;
    v[k] = state[i+2]/rho;
    w[k] = state[i+3]/rho;
    energy[k] = state[i+4];
    const speed2 = u[k]**2+v[k]**2+w[k]**2;
    const p = pressure[k] = positive((gamma-1)*(energy[k]-0.5*rho*speed2));
    maxMach = Math.max(maxMach,Math.sqrt(speed2*rho/(gamma*p)));
    mass += rho*volume;
    totalEnergy += energy[k]*volume;
    for (let a=0; a<d; a++) momentum[a] += state[i+a+1]*volume;
  }
  return { nx, ny, nz, dx, dy, dz, time, substeps, retries:0, fallbackSteps:0,
    density, u, v, w, pressure, energy, solid:blocked.slice(), mass, totalEnergy, momentum, maxMach };
}

/** Conservative fixed-step ideal gas on a uniform Cartesian grid. */
export async function createWebGPUEulerFlow(device,options) {
  const { values, ...config } = prepare(options);
  const { d, n, size, periodic, dt } = config;
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(n/128);
    const lengths = Array.from({ length:d },(_,axis) => n + (periodic[axis] ? 0 : n/size[axis]));
    const limits = device.limits;
    if (limits.maxStorageBuffersPerShaderStage < 5+d || groups > limits.maxComputeWorkgroupsPerDimension ||
        20*Math.max(...lengths) > Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize)) {
      throw new RangeError('Euler grid exceeds device limits');
    }
    const solve = await ctx.kernel(faceShader(config),'Euler intercell fluxes');
    const update = await ctx.kernel(updateShader(config),'Conservative RK2 stage');
    const fluxes = lengths.map(length => ctx.buffer(20*length));
    const status = ctx.buffer(4);
    const weights = [1,0.5].map(value => ctx.buffer(new Float32Array([value])));
    let state = ctx.buffer(values), next = ctx.buffer(values.byteLength), substeps = 0;
    const stage = ctx.buffer(values.byteLength);
    function pass(encoder,src,dst,weight) {
      solve(encoder,[src,status,...fluxes],groups,d);
      update(encoder,[src,status,...fluxes,state,dst,weight],groups);
    }
    async function advance(count) {
      substeps = count;
      while (count) {
        const batch = Math.min(count,64);
        const encoder = ctx.encoder();
        for (let i=0; i<batch; i++) {
          pass(encoder,state,stage,weights[0]);
          pass(encoder,stage,next,weights[1]);
          [state,next] = [next,state];
        }
        ctx.submit(encoder);
        const [failure] = await ctx.read(status,Uint32Array);
        if (failure & 1) throw new RangeError('Euler stage lost positivity or exceeded the supported range');
        if (failure & 2) throw new RangeError('Euler CFL exceeded, reduce dt');
        count -= batch;
      }
    }
    async function snapshot(ticks) {
      return unpack(config,await ctx.read(state),ticks*dt,substeps);
    }
    return gpuSimulation(ctx,advance,snapshot);
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
