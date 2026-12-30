import { createGPUNeighbours } from './gpu-neighbours.js';
import { positive, nonnegative, integer } from './fluid-values.js';

// Specialise to the fixed solver settings. A padded fourth component of
// position or velocity belongs to the caller and is never used in a dot.
function coefficients(d,h,c,alpha,nu,sigma,rho) {
  const weight = q => (1-q)**4*(1+4*q);
  const planar = d === 2, b = Math.SQRT1_2, t = Math.sqrt(3)/2;
  const rest = planar ? 1+4*(weight(0.5)+weight(b))
    : 1+6*weight(0.5)+12*weight(b)+8*weight(t);
  const bonds = weight(0.5)+(planar ? 2 : 4)*weight(b)+(planar ? 0 : 4*weight(t));
  const shear = 2*nu/(10*(1-b)**3+(planar ? 0 : 40/3*(1-t)**3));
  const cohesion = 2*sigma/(rho*h*bonds);
  if (!(h >= 1e-6 && h <= 1e3 && c >= 1e-3 && c <= 1e4 &&
        alpha <= 1e3 && shear <= 1e4 && cohesion <= 1e8)) {
    throw new RangeError('Particle parameters outside single-precision range');
  }
  return { rest, shear, cohesion, viscosity:2*alpha*c*h, softening:0.01*h*h,
    gradient:5/(h*h), invRadius:0.5/h, sound2:c*c, dtLimit:0.25*h/c, compliance:(rest/c)**2 };
}

function common(d,capacity,coeff) {
  return `
const capacity = ${capacity}u;
${Object.entries(coeff).map(([key,x]) => `const ${key} = ${Math.fround(x)}f;`).join('\n')}
struct Row {
  rho: f32, diag: f32, lambda: f32, pressure: f32,
  wall: vec3f, count: u32,
  column: vec3f, centre: f32, previous: f32, sweep: u32,
}
struct Gradient { g: vec3f, j: u32 }
@group(0) @binding(0) var<storage,read> stepSize: f32;
@group(0) @binding(1) var<storage,read_write> fault: atomic<u32>;
fn duration() -> f32 {
  let bits = bitcast<u32>(stepSize);
  if ((bits & 0x7fffffffu) == 0u) { return 0.0; }
  if (bits < bitcast<u32>(1e-12f) || bits > bitcast<u32>(1e3f)) {
    atomicOr(&fault,4u);
    return 0.0;
  }
  return stepSize;
}
fn xyz(a: vec4f) -> vec3f { return ${d === 2 ? 'vec3f(a.xy,0)' : 'a.xyz'}; }
fn checked(v: vec3f) -> vec3f {
  if (any((bitcast<vec3u>(v) & vec3u(0x7fffffffu)) > vec3u(bitcast<u32>(1e6f)))) {
    atomicOr(&fault,4u);
    return vec3f(0);
  }
  return v;
}
fn slope(r2: f32) -> f32 {
  let t = max(0.0,1.0 - sqrt(r2)*invRadius);
  return gradient*t*t*t;
}`;
}

function rowsShader(project,df,box) {
  return `
@group(0) @binding(2) var<storage,read> positions: array<vec4f>;
@group(0) @binding(3) var<storage,read> list: array<u32>;
@group(0) @binding(4) var<storage,read_write> rows: array<Row>;
${project ? '@group(0) @binding(5) var<storage,read_write> edges: array<Gradient>;' : ''}
${box}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&positions) || duration() == 0.0) { return; }
  let p = xyz(positions[i]);
  let ghost = ${box ? 'boxSupport(p)' : 'vec4f(0)'};
  let base = i*(capacity+1u);
  let count = list[base];
  var rho = 1.0 + ghost.w;
  var centre = ghost.xyz;
  var diag = 0.0;
  var column = vec3f(0);
  for (var k = 0u; k < count; k++) {
    let j = list[base+1u+k];
    let r = p - xyz(positions[j]);
    let r2 = dot(r,r);
    if (r2 < 0x1p-126f) { atomicOr(&fault,8u); }
    let q = sqrt(r2)*invRadius;
    let t = max(0.0,1.0-q);
    rho += t*t*t*t*(1.0+4.0*q);
    ${project ? `
    let g = (gradient*t*t*t)*r;
    edges[i*capacity+k] = Gradient(g,j);
    centre += g;
    diag += dot(g,g);
    column += abs(g);` : ''}
  }
  column += abs(centre);
  let pressure = ${project ? '0.0' : 'sound2*max(0.0,rho-rest)/(rho*rho)'};
  rows[i] = Row(rho,${df ? '0.0' : 'diag+dot(centre,centre)'},0.0,pressure,
                ghost.xyz,count,column,dot(column,abs(centre)),0.0,0u);
}`;
}

// Read velocities from an immutable plane. A separate pass or copy commits
// the result so drag and shear use the same pre-kick velocities at both ends.
function impulseShader(project,resolve) {
  return `
@group(0) @binding(2) var<storage,read> positions: array<vec4f>;
@group(0) @binding(3) var<storage,read> velocity: array<vec4f>;
@group(0) @binding(4) var<storage,read> list: array<u32>;
@group(0) @binding(5) var<storage,read> rows: array<Row>;
@group(0) @binding(6) var<storage,read_write> result: array<vec4f>;
${resolve}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&positions)) { return; }
  let dt = duration();
  if (dt == 0.0) { result[i] = velocity[i]; return; }
  let p = xyz(positions[i]);
  let v = checked(xyz(velocity[i]));
  let damping = viscosity * ${project ? 'min(dt,dtLimit)' : 'dt'};
  var dv = dt * rows[i].pressure * rows[i].wall;
  let base = i*(capacity+1u);
  for (var k = 0u; k < rows[i].count; k++) {
    let j = list[base+1u+k];
    let r = p - xyz(positions[j]);
    let r2 = dot(r,r);
    if (r2 < 0x1p-126f) { continue; }
    let radial = dot(v - checked(xyz(velocity[j])),r);
    let drag = -damping * min(0.0,radial) / ((r2+softening)*(rows[i].rho+rows[j].rho));
    let force = rows[i].pressure + rows[j].pressure - shear*radial/r2 - cohesion;
    dv += (slope(r2)*r) * (dt*force + drag);
  }
  let updated = checked(v+dv);
  result[i] = vec4f(${resolve ? 'checked(resolveVelocity(positions[i],updated,dt))' : 'updated'},velocity[i].w);
}`;
}

// DFSPH uses a diagonal upper bound on G G^T, constructed by applying
// weighted Cauchy-Schwarz to each column of G. Reuse it over all sweeps.
function multiplierShader(df,divergence,iterations) {
  return `
@group(0) @binding(2) var<storage,read> velocity: array<vec4f>;
@group(0) @binding(3) var<storage,read> edges: array<Gradient>;
@group(0) @binding(4) var<storage,read_write> rows: array<Row>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let dt = duration();
  if (i >= arrayLength(&velocity) || dt == 0.0) { return; }
  let v = checked(xyz(velocity[i]));
  let density = rows[i].rho;
  ${divergence ? 'if (density < 0.98*rest) { return; }' : ''}
  var rate = -dot(v,rows[i].wall);
  var diag = rows[i].diag;
  let build = ${df ? 'diag == 0.0' : 'false'};
  if (build) { diag = rows[i].centre; }
  for (var k = 0u; k < rows[i].count; k++) {
    let edge = edges[i*capacity+k];
    let j = edge.j;
    rate -= dot(v - checked(xyz(velocity[j])),edge.g);
    if (build) { diag += dot(abs(edge.g),rows[j].column); }
  }
  let old = rows[i].lambda;
  ${df ? `
  if (diag <= 1e-12*gradient) { return; }
  if (build) { rows[i].diag = diag; }
  let delta = density-rest;
  let violation = ${divergence ? 'rate' : 'rate + delta/select(dt,max(dt,dtLimit),delta>0.0)'};
  let value = max(0.0,old + 1.2*violation/diag);
  // Extrapolate non-negative multipliers between restarts. Always end
  // on an ordinary projected step, even with a partial final cycle.
  let k = rows[i].sweep;
  let beta = select(f32(k%16u)/(f32(k%16u)+3.0),0.0,(k+1u)%16u == 0u || k+1u == ${iterations}u);
  let next = max(0.0,value + beta*(value - rows[i].previous));
  rows[i].sweep = k+1u;
  rows[i].previous = value;
  rows[i].pressure = next-old;` : `
  let error = density - rest + dt*rate - compliance*old;
  let next = max(0.0,old + 0.35*error/(dt*dt*diag + compliance));
  rows[i].pressure = dt*(next-old);`}
  rows[i].lambda = next;
}`;
}

function correctionShader(resolve) {
  return `
@group(0) @binding(2) var<storage,read_write> velocity: array<vec4f>;
@group(0) @binding(3) var<storage,read> edges: array<Gradient>;
@group(0) @binding(4) var<storage,read> rows: array<Row>;
${resolve ? '@group(0) @binding(5) var<storage,read> positions: array<vec4f>;' : ''}
${resolve}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let dt = duration();
  if (i >= arrayLength(&velocity) || dt == 0.0) { return; }
  let impulse = rows[i].pressure;
  var dv = impulse * rows[i].wall;
  for (var k = 0u; k < rows[i].count; k++) {
    let edge = edges[i*capacity+k];
    dv += (impulse + rows[edge.j].pressure) * edge.g;
  }
  let updated = checked(xyz(velocity[i]) + dv);
  velocity[i] = vec4f(${resolve ? 'checked(resolveVelocity(positions[i],updated,dt))' : 'updated'},velocity[i].w);
}`;
}

/** Internal particle operators shared by the bottle and prescribed walls.
 * The caller owns gravity, advection, wall contacts and the time step. */
export async function createGPUParticleKernel(ctx,count,{
  dimension = 3, spacing, method = 'pbf', soundSpeed = 6, artificialViscosity = 0.25,
  kinematicViscosity = 0, surfaceTension = 0, density = 1000, capacity = 64,
  iterations = 12, boxSupport = '', resolveVelocity = '',
} = {}) {
  if (!['sph','pbf','dfsph'].includes(method) || ![2,3].includes(dimension) ||
      integer(capacity)>1024 || integer(iterations)>256 || integer(count)>65535) {
    throw new RangeError('Invalid particle solver settings');
  }
  const coeff = coefficients(dimension,positive(spacing),positive(soundSpeed),
    nonnegative(artificialViscosity),nonnegative(kinematicViscosity),nonnegative(surfaceTension),positive(density));
  const project = method !== 'sph', df = method === 'dfsph';
  if (ctx.device.limits.maxStorageBuffersPerShaderStage < 7) {
    throw new RangeError('Insufficient storage bindings for particle impulses');
  }
  const resolve = df ? resolveVelocity : '';
  const groups = Math.ceil(count/128), bytes = 16*count;
  const neighbours = await createGPUNeighbours(ctx,count,{ dimension,cutoff:2*spacing,capacity });
  const { list,fault } = neighbours;
  const rows = ctx.buffer(64*count);
  const edges = project && ctx.buffer(bytes*capacity);
  const scratch = ctx.buffer(bytes);
  const base = common(dimension,capacity,coeff);
  const gather = await ctx.kernel(base + rowsShader(project,df,boxSupport),'Wendland density');
  const impulses = await ctx.kernel(base + impulseShader(project,resolve),'Particle impulses');
  const pressure = project && await ctx.kernel(base + multiplierShader(df,false,iterations),'Density multipliers');
  const divergence = df && await ctx.kernel(base + multiplierShader(true,true,iterations),'Divergence multipliers');
  const correct = project && await ctx.kernel(base + correctionShader(resolve),'Pressure impulse');

  function buildRows(encoder,p,step) {
    neighbours.encode(encoder,p);
    gather(encoder,[step,fault,p,list,rows,...(project ? [edges] : [])],groups);
  }
  function encode(encoder,p,v,step,afterDrift,prepared) {
    if (v?.size !== bytes || !(step?.size >= 4) || p === v || v === step || p === step) {
      throw new RangeError('Expected distinct position, velocity and step buffers');
    }
    if (!prepared) buildRows(encoder,p,step);
    if (!afterDrift) {
      impulses(encoder,[step,fault,p,v,list,rows,scratch],groups);
      encoder.copyBufferToBuffer(scratch,0,v,0,bytes);
    }
    if (project) {
      const solve = afterDrift ? divergence : pressure;
      const update = [step,fault,v,edges,rows];
      const apply = resolve ? [...update,p] : update;
      for (let k=0; k<(df ? iterations : 2); k++) {
        solve(encoder,update,groups);
        correct(encoder,apply,groups);
      }
    }
  }
  async function check() {
    const [flags] = await ctx.read(fault,Uint32Array);
    if (flags & 2) throw new RangeError('Invalid particle coordinates');
    if (flags & 1) throw new RangeError('Neighbour capacity exceeded');
    if (flags & 4) throw new RangeError('Invalid particle velocity or time step');
    if (flags & 8) throw new RangeError('Coincident particle centres');
    return flags;
  }
  return { fault,check,buildRows,
    kick:(encoder,p,v,step,prepared = false) => encode(encoder,p,v,step,false,prepared),
    divergence:(encoder,p,v,step) => { if (df) encode(encoder,p,v,step,true); },
  };
}
