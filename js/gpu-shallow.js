import { grid2D } from './fluid-grid.js';
import { finite, nonnegative } from './fluid-values.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

function prepare(options) {
  const grid = grid2D({ ny:1,...options },1);
  const { nx,ny,n,dx,dy } = grid;
  const { dt, gravity:g = 9.81, manning = 0, order = 2, dryTolerance = 1e-9,
    depth, velocity = () => [0,0], bed = () => 0, maxStep } = options;
  if (![depth,velocity,bed].every(f => typeof f === 'function') || ![1,2].includes(order) ||
      maxStep !== undefined || finite(dt) < 1e-10 || dt > 1e4 || finite(g) < 1e-6 || g > 1e4 ||
      finite(dryTolerance) < 1e-12 || dryTolerance > 1e6 || nonnegative(manning) > 1e3 ||
      ![dx,dy].every(h => h >= 1e-6 && h <= 1e6)) {
    throw new RangeError('Invalid fixed-step shallow-water parameters');
  }
  if (manning && 0.5*dt*g*manning*manning < 2**-126) {
    throw new RangeError('Manning drag is too small for float32');
  }
  const data = new Float32Array(4*n), elevation = new Float64Array(n);
  const dry = Math.fround(dryTolerance);
  let datum;
  for (let k=0; k<n; k++) {
    const x = (k%nx+0.5)*dx, y = (Math.floor(k/nx)+0.5)*dy;
    const h = nonnegative(depth(x,y)), b = finite(bed(x,y));
    const speed = velocity(x,y);
    if ((h > 0 && h < 2**-126) || h > 1e6 || Math.abs(b) > 1e8 || speed?.length !== 2 ||
        Math.max(Math.abs(finite(speed[0])),Math.abs(finite(speed[1]))) > 1e6 ||
        (Math.fround(h) <= dry && (speed[0] || speed[1]))) {
      throw new RangeError('Invalid shallow-water depth, bed or velocity');
    }
    if (h > dry && datum === undefined) datum = h+b;
    elevation[k] = b;
    data[4*k] = h;
    data[4*k+1] = h*speed[0];
    data[4*k+2] = h*speed[1];
  }
  // The first wet surface sets the elevation origin. For a level lake
  // the wet depths and relative beds then cancel in single precision.
  for (let k=0; k<n; k++) data[4*k+3] = elevation[k]-(datum ?? 0);
  return { ...grid,dt,g,dry,manning,order,data,elevation,stripes:n > 1024 ? 128 : 1 };
}

const f32 = x => Math.fround(x)+'f';

function constants({ nx,ny,dx,dy,px,py,dt,g,dry,manning,order,stripes }) {
  return `
const nx = ${nx}u;
const ny = ${ny}u;
const px = ${px};
const py = ${py};
const secondOrder = ${order === 2};
const dt = ${f32(dt)};
const g = ${f32(g)};
const dry = ${f32(dry)};
const ax = ${f32(1/dx)};
const ay = ${ny > 1 ? f32(1/dy) : '0.0'};
const drag = ${f32(0.5*dt*g*manning*manning)};

fn speed(s: vec4f) -> vec2f {
  if (s.x <= dry) { return vec2f(0); }
  return s.yz/s.x;
}
fn signal(s: vec4f) -> vec2f {
  return abs(speed(s)) + 2.0*sqrt(g*s.x);
}
fn friction(s: vec4f) -> vec4f {
  if (s.x <= dry || drag == 0.0) { return s; }
  let t = drag*length(speed(s))/pow(s.x,4.0/3.0);
  // Subtract small losses explicitly so the addition to unity does not
  // round away a weak drag coefficient before multiplying by momentum.
  let q = select(s.yz/(1.0+t),s.yz-s.yz*(t/(1.0+t)),t<0.5);
  return vec4f(s.x,q,s.w);
}
// Spread atomic maxima across lanes on larger grids. The next dispatch
// reduces the partial maxima once, with no extra queue synchronisation.
const stripes = ${stripes}u;
@group(0) @binding(0) var<storage,read_write> rates: array<atomic<u32>,4u*stripes>;
fn record(k: u32, plane: u32, bound: vec2f) {
  let offset = (k%stripes)*4u + plane;
  // Positive f32 values are ordered by their unsigned bit pattern.
  atomicMax(&rates[offset],bitcast<u32>(bound.x));
  if (ny > 1u) { atomicMax(&rates[offset+1u],bitcast<u32>(bound.y)); }
}
fn courant(offset: u32) -> f32 {
  var peak = vec2u(0);
  for (var k = offset; k < 4u*stripes; k += 4u) {
    peak = max(peak,vec2u(atomicLoad(&rates[k]),atomicLoad(&rates[k+1u])));
  }
  return dt * dot(vec2f(ax,ay),bitcast<vec2f>(peak));
}
`;
}

const preDrag = `
@group(0) @binding(1) var<storage,read_write> state: array<vec4f>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&state)) { return; }
  let s = state[i];
  record(i,0u,signal(s));
  state[i] = friction(s);
}`;

// State order is depth, x and y discharge, relative bed. Within a sweep
// use depth, normal and transverse velocity, relative bed. Adjacent cells
// evaluate each face in the same left-to-right order from immutable data.
const fluxes = `
@group(0) @binding(1) var<storage,read> src: array<vec4f>;
@group(0) @binding(2) var<storage,read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;

fn sampleCell(k: u32, alongX: bool) -> vec4f {
  let s = src[k];
  let v = speed(s);
  return vec4f(s.x,select(v.yx,v,alongX),s.w);
}
fn slope(l: vec4f, m: vec4f, r: vec4f) -> vec3f {
  if (!secondOrder || min(l.x,min(m.x,r.x)) <= dry) { return vec3f(0); }
  let z = m.x+m.w;
  let a = vec3f(z-(l.x+l.w),m.yz-l.yz);
  let b = vec3f(r.x+r.w-z,r.yz-m.yz);
  let delta = 0.5*select(vec3f(0),select(b,a,abs(a)<abs(b)),a*b > vec3f(0));
  return vec3f(clamp(delta.x,-m.x,m.x),delta.yz);
}

// leftCell selects which side of the hydrostatic bed source belongs
// to this cell. The mass and transverse fluxes are identical on both sides.
fn face(l: vec4f, r: vec4f, leftCell: bool) -> vec3f {
  var dl = max(0.0,l.x-max(0.0,r.w-l.w));
  var dr = max(0.0,r.x-max(0.0,l.w-r.w));
  if (l.x+l.w == 0.0 && r.x+r.w == 0.0) {
    dl = min(l.x,r.x);
    dr = dl;
  }
  let al = select(0.0,l.y,dl>dry);
  let ar = select(0.0,r.y,dr>dry);
  let cl = sqrt(g*dl);
  let cr = sqrt(g*dr);
  let sl = min(0.0,min(al-cl,ar-select(cr,2.0*cr,dl<=dry)));
  let sr = max(0.0,max(ar+cr,al+select(cl,2.0*cl,dr<=dry)));
  let jump = sr-sl;
  var wl = 0.0;
  var wr = 0.0;
  if (jump > 0.0) { wl = sr/jump; wr = -sl/jump; }
  let diff = sl*wl;
  let ml = dl*al;
  let mr = dr*ar;
  let mass = wl*ml + wr*mr + diff*(dr-dl);
  // Combine the source with the pressure before subtraction. The second
  // term vanishes exactly over a still lake, even at a bed discontinuity.
  let h = select(r.x,l.x,leftCell);
  let pressure = 0.5*g*(h*h + select(-wl,wr,leftCell)*(dr-dl)*(dr+dl));
  let normal = pressure + wl*ml*al + wr*mr*ar + diff*(mr-ml);
  let tangent = wl*ml*l.z + wr*mr*r.z + diff*(dr*r.z-dl*l.z);
  return vec3f(mass,normal,tangent);
}

fn sweep(k: u32, alongX: bool) -> vec3f {
  let stride = select(nx,1u,alongX);
  let size = select(ny,nx,alongX);
  let wrap = select(py,px,alongX);
  let i = (k/stride)%size;
  let prev = select(k-stride,select(k,k+(size-1u)*stride,wrap),i==0u);
  let next = select(k+stride,select(k,k-(size-1u)*stride,wrap),i+1u==size);
  let m = sampleCell(k,alongX);
  let l = sampleCell(prev,alongX);
  let r = sampleCell(next,alongX);
  let ds = vec4f(slope(l,m,r),0);
  var left = l;
  var right = r;
  if (secondOrder) {
    let ll = select(k-2u*stride,select(prev,k+(size-2u)*stride,wrap),i<2u);
    let rr = select(k+2u*stride,select(next,k-(size-2u)*stride,wrap),i+2u>=size);
    left += vec4f(slope(sampleCell(ll,alongX),l,m),0);
    right -= vec4f(slope(m,r,sampleCell(rr,alongX)),0);
  }
  if (prev == k) { left.y = -m.y; }
  if (next == k) { right.y = -m.y; }
  let flux = face(left,m-ds,false) - face(m+ds,right,true);
  return select(ay*flux.xzy,ax*flux,alongX);
}`;

function stage(average) {
  return fluxes + `
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= arrayLength(&src)) { return; }
  ${average ? `
  if (k == 0u && (courant(0u) > 0.400001 || courant(2u) > 0.500001)) {
    atomicOr(&fault,1u);
  }` : ''}
  let s = src[k];
  var rhs = sweep(k,true);
  if (ny > 1u) { rhs += sweep(k,false); }
  var q = s.xyz + dt*rhs;
  if (!(q.x >= 0.0 && q.x <= 1e6)) {
    atomicOr(&fault,2u);
    q = vec3f(0);
  }
  ${average ? 'q = 0.5*(dst[k].xyz+q);' : ''}
  if (q.x <= dry) { q.y = 0.0; q.z = 0.0; }
  if (!all(abs(q.yz) <= vec2f(1e6*q.x))) {
    atomicOr(&fault,4u);
    q = vec3f(0);
  }
  let candidate = vec4f(q,s.w);
  ${average ? 'dst[k] = friction(candidate);' : `
  if (drag == 0.0) { record(k,0u,signal(s)); }
  record(k,2u,signal(candidate));
  dst[k] = candidate;`}
}`;
}

function snapshotFields({ n,nx,ny,dx,dy,dt,g,dry,elevation },data,ticks,substeps) {
  const depth = new Float64Array(n), u = new Float64Array(n), v = new Float64Array(n);
  let volume = 0, x = 0, y = 0, energy = 0, maxFroude = 0;
  for (let k=0; k<n; k++) {
    const h = depth[k] = data[4*k], a = data[4*k+1], b = data[4*k+2];
    volume += h;
    x += a;
    y += b;
    if (h > dry) {
      u[k] = a/h;
      v[k] = b/h;
      maxFroude = Math.max(maxFroude,Math.hypot(u[k],v[k])/Math.sqrt(g*h));
    }
    energy += 0.5*(u[k]*a+v[k]*b) + g*h*(elevation[k]+0.5*h);
  }
  const area = dx*dy;
  return { nx,ny,dx,dy,time:ticks*dt,substeps,depth,bed:elevation.slice(),u,v,
    volume:finite(volume*area),momentum:[finite(x*area),finite(y*area)],
    energy:finite(energy*area),maxFroude:finite(maxFroude) };
}

/** Hydrostatic HLL shallow water on a fixed time grid. Each tick advances
 * dt seconds. Only a sticky error word is read back between batches. */
export async function createWebGPUShallowWater(device,options) {
  const { data,...input } = prepare(options);
  const { n,manning } = input;
  const ctx = createGPUContext(device);
  try {
    const groups = Math.ceil(n/128);
    const state = ctx.buffer(data), temporary = ctx.buffer(data.byteLength);
    const rates = ctx.buffer(16*input.stripes), fault = ctx.buffer(4);
    const code = constants(input);
    const drag = manning && await ctx.kernel(code+preDrag,'Shallow-water Manning split');
    const predict = await ctx.kernel(code+stage(false),'Shallow-water predictor');
    const finish = await ctx.kernel(code+stage(true),'Shallow-water corrector');
    let substeps = 0;
    async function advance(count) {
      substeps = count;
      while (count) {
        const commands = ctx.encoder();
        const batch = Math.min(count,128);
        for (let j=0; j<batch; j++) {
          ctx.clear(commands,rates);
          if (drag) drag(commands,[rates,state],groups);
          predict(commands,[rates,state,temporary,fault],groups);
          finish(commands,[rates,temporary,state,fault],groups);
        }
        ctx.submit(commands);
        const [flags] = await ctx.read(fault,Uint32Array);
        if (flags & 1) throw new RangeError('Shallow-water Courant limit exceeded, reduce dt');
        if (flags & 2) throw new RangeError('Invalid shallow-water depth, reduce dt');
        if (flags & 4) throw new RangeError('Invalid shallow-water speed, reduce dt');
        count -= batch;
      }
    }
    return gpuSimulation(ctx,advance,async ticks =>
      snapshotFields(input,await ctx.read(state),ticks,substeps));
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
