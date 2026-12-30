// Extended position-based dynamics (XPBD) in world coordinates, SI units.
// A node occupies eight words: position, inverse mass, velocity and the
// accumulated unilateral displacement for the current plane solve.
import { colourConstraints } from './gpu-colour.js';
import { createGPUContext } from './gpu-runtime.js';
import { gpuSimulation } from './gpu-simulation.js';

function bounded(x,lo=-1e6,hi=1e6) {
  if (!Number.isFinite(x) || x<lo || x>hi) throw new RangeError('Deformable value out of range');
  return x;
}
function vector(v) {
  if (v?.length !== 3) throw new RangeError('Expected a 3D vector');
  return Array.from(v,x => bounded(x));
}
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

// Return the length, area or oriented volume and, when requested, its
// Cartesian derivatives in vertex order. The gradients sum to zero.
function measure(nodes,ids,g) {
  const a = 8*ids[0];
  function edge(i) {
    const k = 8*ids[i];
    return [nodes[k]-nodes[a],nodes[k+1]-nodes[a+1],nodes[k+2]-nodes[a+2]];
  }
  const x = edge(1);
  let value;
  if (ids.length === 2) {
    value = Math.hypot(...x);
    if (g && value > 0) g[1] = x.map(v => v/value);
  } else {
    const y = edge(2), z = cross(x,y);
    if (ids.length === 3) {
      value = Math.hypot(...z)/2;
      if (g && value > 0) {
        const half = z.map(v => v/(4*value));
        g[1] = cross(y,half);
        g[2] = cross(half,x);
      }
    } else {
      const w = edge(3);
      value = dot(z,w)/6;
      if (g) {
        g[1] = cross(y,w).map(v => v/6);
        g[2] = cross(w,x).map(v => v/6);
        g[3] = z.map(v => v/6);
      }
    }
  }
  if (g && value) {
    g[0] = [0,0,0];
    for (let i=1; i<ids.length; i++) for (let k=0; k<3; k++) g[0][k] -= g[i][k];
  }
  return value;
}

function prepare({ positions, velocities, masses = 1, pinned = [], dt, iterations = 8,
  acceleration = [0,-9.81,0], plane, edges = [], triangles = [], tetrahedra = [],
  distanceCompliance = 0, areaCompliance = 0, volumeCompliance = 0 } = {}) {
  const n = positions?.length;
  if (!Array.isArray(positions) || !n || n>2**20 || !Array.isArray(pinned) ||
      (velocities !== undefined && velocities?.length !== n) ||
      (typeof masses !== 'number' && masses?.length !== n) ||
      !Number.isInteger(iterations) || iterations<1 || iterations>256 ||
      ![edges,triangles,tetrahedra].every(Array.isArray) ||
      edges.length+triangles.length+tetrahedra.length>2**21) {
    throw new RangeError('Invalid deformable network');
  }
  bounded(dt,1e-7,1);
  acceleration = vector(acceleration);
  if (plane !== undefined) {
    if (!plane || typeof plane !== 'object' || Array.isArray(plane)) throw new RangeError('Invalid plane');
    const normal = vector(plane.normal ?? [0,1,0]);
    const length = Math.hypot(...normal);
    if (!(length>0)) throw new RangeError('Zero plane normal');
    plane = { normal:normal.map(x => x/length), offset:bounded(plane.offset ?? 0) };
  }
  const fixed = new Set(pinned);
  if (fixed.size !== pinned.length || [...fixed].some(i => !Number.isInteger(i) || i<0 || i>=n)) {
    throw new RangeError('Invalid pinned index');
  }
  const nodes = new Float64Array(8*n), mass = new Float64Array(n);
  for (let i=0; i<n; i++) {
    const p = vector(positions[i]);
    if (plane && dot(p,plane.normal)<plane.offset-1e-12) throw new RangeError('Node below plane');
    nodes.set(p,8*i);
    mass[i] = bounded(typeof masses === 'number' ? masses : masses[i],1e-8,1e8);
    nodes[8*i+3] = fixed.has(i) ? 0 : 1/mass[i];
    if (velocities) nodes.set(vector(velocities[i]),8*i+4);
  }
  const rules = [], seen = new Set();
  function constraints(rows,arity,defaultCompliance) {
    bounded(defaultCompliance,0,1e10);
    for (const row of rows) {
      if (!Array.isArray(row) || row.length<arity || row.length>arity+2) {
        throw new RangeError('Invalid deformable constraint row');
      }
      const ids = row.slice(0,arity);
      const key = ids.slice().sort((a,b) => a-b).join(',');
      if (seen.has(key)) throw new RangeError('Duplicate deformable constraint');
      seen.add(key);
      const compliance = bounded(row[arity+1] === undefined ? defaultCompliance : row[arity+1],0,1e10);
      const alpha = compliance/(dt*dt);
      if (compliance && alpha<2**-126) throw new RangeError('Unrepresentable compliance');
      rules.push({ ids,rest:row[arity],compliance,alpha });
    }
  }
  constraints(edges,2,distanceCompliance);
  constraints(triangles,3,areaCompliance);
  constraints(tetrahedra,4,volumeCompliance);
  const colours = colourConstraints(rules.map(r => r.ids),n);
  for (const rule of rules) {
    const { ids } = rule;
    const value = measure(nodes,ids);
    if (rule.rest === undefined) rule.rest = value;
    const scale = 1e6**(ids.length-1);
    bounded(Math.abs(value),1/scale,scale);
    bounded(Math.abs(rule.rest),1/scale,scale);
    if (!Number.isFinite(rule.rest) || value/rule.rest<=1e-6) throw new RangeError('Invalid rest orientation or scale');
    if (ids.every(i => fixed.has(i)) &&
        (Math.abs(rule.rest-value)>1e-10*Math.abs(value) ||
         ids.some(i => [4,5,6].some(j => nodes[8*i+j] !== nodes[8*ids[0]+j])))) {
      throw new RangeError('Incompatible prescribed constraint');
    }
  }
  return { n,nodes,mass,pinned:pinned.slice(),dt,iterations,acceleration,plane,rules,colours };
}

function diagnostics(config,nodes,ticks) {
  const { n,mass,pinned,dt,iterations,plane,rules,colours } = config;
  const positions = [], velocities = [], momentum = [0,0,0], angularMomentum = [0,0,0];
  const lengths = [], areas = [], volumes = [];
  const maxError = { distance:0,area:0,volume:0,plane:0 };
  let kineticEnergy = 0, elasticEnergy = 0;
  for (let i=0; i<n; i++) {
    const p = Array.from(nodes.subarray(8*i,8*i+3));
    const v = Array.from(nodes.subarray(8*i+4,8*i+7));
    positions.push(p);
    velocities.push(v);
    kineticEnergy += mass[i]*dot(v,v)/2;
    const l = cross(p,v);
    for (let k=0; k<3; k++) {
      momentum[k] += mass[i]*v[k];
      angularMomentum[k] += mass[i]*l[k];
    }
    if (plane) maxError.plane = Math.max(maxError.plane,plane.offset-dot(p,plane.normal));
  }
  for (const {ids,rest,compliance} of rules) {
    const value = measure(nodes,ids), residual = value-rest;
    const type = ['distance','area','volume'][ids.length-2];
    [lengths,areas,volumes][ids.length-2].push(value);
    maxError[type] = Math.max(maxError[type],Math.abs(residual));
    if (compliance) elasticEnergy += residual*residual/(2*compliance);
  }
  return { time:ticks*dt,dt,iterations,colours:colours.length,positions,velocities,
    masses:Array.from(mass),pinned:pinned.slice(),lengths,areas,volumes,maxError,
    momentum,angularMomentum,kineticEnergy,elasticEnergy };
}

/** Double-precision XPBD reference. Advance a fixed number of seconds per tick. */
export function createCPUDeformable(options) {
  const config = prepare(options);
  const { nodes,n,dt,acceleration,iterations,rules,colours,plane } = config;
  const lambda = new Float64Array(rules.length);
  let ticks = 0, closed = false;
  function valid(value,rest) {
    if (!(value/rest > 1e-6)) throw new RangeError('Collapsed or inverted deformable constraint');
  }
  function solve(index) {
    const { ids,rest,alpha } = rules[index];
    const g = [];
    const value = measure(nodes,ids,g);
    valid(value,rest);
    let denominator = 0;
    for (let i=0; i<ids.length; i++) denominator += nodes[8*ids[i]+3]*dot(g[i],g[i]);
    if (!denominator) return;
    const dl = (rest-value-alpha*lambda[index])/(denominator+alpha);
    lambda[index] += dl;
    for (let i=0; i<ids.length; i++) {
      const a = 8*ids[i];
      for (let k=0; k<3; k++) {
        const shift = nodes[a+3]*dl*g[i][k];
        nodes[a+k] = bounded(nodes[a+k]+shift);
        nodes[a+k+4] = bounded(nodes[a+k+4]+shift/dt);
      }
    }
  }
  function contact(final) {
    const { normal,offset } = plane;
    for (let i=0; i<8*n; i+=8) {
      const gap = dot(normal,nodes.subarray(i,i+3))-offset;
      if (!nodes[i+3]) {
        if (gap < -1e-7) throw new RangeError('Pinned node crossed the contact plane');
        continue;
      }
      const shift = Math.max(-nodes[i+7],-gap);
      nodes[i+7] += shift;
      const speed = dot(normal,nodes.subarray(i+4,i+7)) + shift/dt;
      const stop = final && (nodes[i+7]>0 || gap<=0) ? Math.min(0,speed) : 0;
      for (let k=0; k<3; k++) {
        nodes[i+k] = bounded(nodes[i+k]+shift*normal[k]);
        nodes[i+k+4] = bounded(nodes[i+k+4]+(shift/dt-stop)*normal[k]);
      }
    }
  }
  function tick() {
    for (let i=0; i<8*n; i+=8) {
      nodes[i+7] = 0;
      for (let k=0; k<3; k++) {
        if (nodes[i+3]) nodes[i+k+4] = bounded(nodes[i+k+4]+dt*acceleration[k]);
        nodes[i+k] = bounded(nodes[i+k]+dt*nodes[i+k+4]);
      }
    }
    lambda.fill(0);
    for (let k=0; k<iterations; k++) {
      for (const group of colours) for (const index of group) solve(index);
      if (plane) contact(k+1 === iterations);
    }
    for (const { ids,rest } of rules) valid(measure(nodes,ids),rest);
  }
  function active() {
    if (closed) throw new Error('Deformable simulation destroyed');
  }
  function step(count = 1) {
    active();
    if (!Number.isSafeInteger(count) || count<0 || !Number.isSafeInteger(ticks+count)) {
      throw new RangeError('Invalid deformable tick count');
    }
    try {
      for (let t=0; t<count; t++) tick();
      ticks += count;
    } catch (error) {
      closed = true;
      throw error;
    }
  }
  return { step, snapshot() { active(); return diagnostics(config,nodes,ticks); }, destroy() { closed = true; } };
}

// Both execution paths use exactly the same point updates. A small network
// lives in one workgroup. For larger networks each colour is a dispatch,
// so storage writes are visible before any dependent constraint executes.
function shader(config,local) {
  const { n,rules,colours,acceleration,dt,iterations,plane } = config;
  const m = rules.length;
  // The local path synchronises every colour. Avoid a full group of idle
  // lanes for a short constraint list, retaining one lane per eight nodes.
  const width = colours.reduce((max,group) => Math.max(max,group.length),Math.ceil(n/8));
  const lanes = Math.min(128,2**Math.ceil(Math.log2(width)));
  const scalar = x => Math.fround(x)+'f';
  return `
struct Node { p:vec3f, w:f32, v:vec3f, accumulated:f32 }
struct Rule { ids:vec4u, rest:f32, alpha:f32, arity:u32, pad:u32 }
struct Geometry { value:f32, a:vec3f, b:vec3f, c:vec3f, d:vec3f }
const DT = ${scalar(dt)};
const N = ${n}u;
const M = ${m}u;
const ITERATIONS = ${iterations}u;
@group(0) @binding(1) var<storage, read_write> fault:atomic<u32>;
@group(0) @binding(2) var<storage, read> rules:array<Rule>;
${local ? `
@group(0) @binding(0) var<storage, read_write> state:array<Node>;
@group(0) @binding(3) var<storage, read> colours:array<vec2u>;
var<workgroup> nodes:array<Node,N>;
var<workgroup> multipliers:array<f32,M>;` : `
@group(0) @binding(0) var<storage, read_write> nodes:array<Node>;
@group(0) @binding(3) var<storage, read_write> multipliers:array<f32>;
@group(0) @binding(4) var<storage, read> bounds:vec2u;`}

fn storeNode(i:u32, node:Node) {
  let limit = vec3u(bitcast<u32>(1e6f));
  let mask = vec3u(0x7fffffffu);
  if (any((bitcast<vec3u>(node.p) & mask) > limit) ||
      any((bitcast<vec3u>(node.v) & mask) > limit)) {
    atomicOr(&fault, 1u);
    return;
  }
  nodes[i] = node;
}
fn predict(i:u32) {
  var node = nodes[i];
  node.accumulated = 0.0;
  if (node.w > 0.0) { node.v += DT*vec3f(${acceleration.map(scalar).join(',')}); }
  node.p += DT*node.v;
  storeNode(i,node);
}
fn contact(i:u32, last:bool) {
  ${plane ? `
  let normal = vec3f(${plane.normal.map(scalar).join(',')});
  var node = nodes[i];
  let gap = dot(normal,node.p)-(${scalar(plane.offset)});
  if (node.w == 0.0) {
    if (gap < -1e-7) { atomicOr(&fault, 4u); }
    return;
  }
  let shift = max(-node.accumulated,-gap);
  node.accumulated += shift;
  let speed = dot(normal,node.v)+shift/DT;
  let stop = select(0.0,min(0.0,speed),last && (node.accumulated>0.0 || gap<=0.0));
  node.p += shift*normal;
  node.v += (shift/DT-stop)*normal;
  storeNode(i,node);` : ''}
}
fn geometry(rule:Rule) -> Geometry {
  let ids = rule.ids;
  let origin = nodes[ids.x].p;
  let x = nodes[ids.y].p - origin;
  var g:Geometry;
  if (rule.arity == 2u) {
    g.value = length(x);
    if (g.value>0.0) { g.b = x/g.value; }
  } else {
    let y = nodes[ids.z].p - origin;
    let z = cross(x,y);
    if (rule.arity == 3u) {
      g.value = 0.5*length(z);
      if (g.value>0.0) {
        let halfNormal = z/(4.0*g.value);
        g.b = cross(y,halfNormal);
        g.c = cross(halfNormal,x);
      }
    } else {
      let w = nodes[ids.w].p - origin;
      g.value = dot(z,w)/6.0;
      g.b = cross(y,w)/6.0;
      g.c = cross(w,x)/6.0;
      g.d = z/6.0;
    }
  }
  g.a = -(g.b+g.c+g.d);
  return g;
}
fn valid(value:f32,rest:f32) -> bool {
  if (!(value/rest>1e-6)) {
    atomicOr(&fault, 2u);
    return false;
  }
  return true;
}
fn correct(i:u32,g:vec3f,dl:f32) {
  var node = nodes[i];
  let shift = node.w*dl*g;
  node.p += shift;
  node.v += shift/DT;
  storeNode(i,node);
}
fn solve(i:u32) {
  let rule = rules[i];
  let ids = rule.ids;
  let g = geometry(rule);
  if (!valid(g.value,rule.rest)) { return; }
  // Unused indices alias the first vertex, whose weight multiplies zero.
  let denom = nodes[ids.x].w*dot(g.a,g.a)+nodes[ids.y].w*dot(g.b,g.b)
            + nodes[ids.z].w*dot(g.c,g.c)+nodes[ids.w].w*dot(g.d,g.d);
  if (denom==0.0) { return; }
  let dl = (rule.rest-g.value-rule.alpha*multipliers[i])/(denom+rule.alpha);
  multipliers[i] += dl;
  correct(ids.x,g.a,dl);
  correct(ids.y,g.b,dl);
  if (rule.arity>=3u) { correct(ids.z,g.c,dl); }
  if (rule.arity==4u) { correct(ids.w,g.d,dl); }
}
fn inspect(i:u32) {
  let rule = rules[i];
  _ = valid(geometry(rule).value,rule.rest);
}
${local ? `
const LANES = ${lanes}u;
@compute @workgroup_size(LANES)
fn main(@builtin(local_invocation_index) lane:u32) {
  // WebGPU zero-initialises the workgroup multipliers at every dispatch.
  for (var i=lane; i<N; i+=LANES) {
    nodes[i] = state[i];
    predict(i);
  }
  workgroupBarrier();
  for (var k=0u; k<ITERATIONS; k++) {
    for (var c=0u; c<${colours.length}u; c++) {
      let range = colours[c];
      for (var i=range.x+lane; i<range.y; i+=LANES) { solve(i); }
      workgroupBarrier();
    }
    ${plane ? `
    for (var i=lane; i<N; i+=LANES) { contact(i,k+1u==ITERATIONS); }
    workgroupBarrier();` : ''}
  }
  for (var i=lane; i<M; i+=LANES) { inspect(i); }
  for (var i=lane; i<N; i+=LANES) { state[i] = nodes[i]; }
}` : `
@compute @workgroup_size(128)
fn startTick(@builtin(global_invocation_id) id:vec3u) {
  if (id.x<N) { predict(id.x); ${plane && !m ? 'contact(id.x,true);' : ''} }
}
@compute @workgroup_size(128)
fn project(@builtin(global_invocation_id) id:vec3u) {
  let i = bounds.x+id.x;
  if (i<bounds.y) { solve(i); }
}
@compute @workgroup_size(128)
fn applyPlane(@builtin(global_invocation_id) id:vec3u) {
  if (id.x<N) { contact(id.x,false); }
}
@compute @workgroup_size(128)
fn finishPlane(@builtin(global_invocation_id) id:vec3u) {
  if (id.x<N) { contact(id.x,true); }
}
@compute @workgroup_size(128)
fn verify(@builtin(global_invocation_id) id:vec3u) {
  if (id.x<M) { inspect(id.x); }
}`}`;
}

function pack(config) {
  const { rules,nodes,colours } = config;
  const state = new Float32Array(nodes);
  const data = new Uint32Array(8*rules.length);
  const floats = new Float32Array(data.buffer);
  let cursor = 0;
  const ranges = colours.map(group => {
    const start = cursor;
    for (const index of group) {
      const { ids,rest,alpha } = rules[index];
      const ratio = measure(state,ids)/measure(nodes,ids);
      if (Math.abs(1-ratio)>0.01) throw new RangeError('Deformable geometry loses precision in f32');
      const offset = 8*cursor++;
      data.fill(ids[0],offset,offset+4);
      data.set(ids,offset);
      floats[offset+4] = rest;
      floats[offset+5] = alpha;
      data[offset+6] = ids.length;
    }
    return [start,cursor];
  });
  return { state,data,ranges };
}

/** GPU-resident, graph-coloured XPBD. The caller retains the WebGPU device. */
export async function createWebGPUDeformable(device,options) {
  const config = prepare(options);
  const { n,iterations,plane,rules } = config;
  const { state,data,ranges } = pack(config);
  const ctx = createGPUContext(device);
  try {
    const m = rules.length;
    const shared = Math.min(16384,device.limits.maxComputeWorkgroupStorageSize);
    const local = m>0 && 32*n+16*Math.ceil(m/4)<=shared;
    const source = shader(config,local);
    const nodes = ctx.buffer(state,'deformable nodes');
    const fault = ctx.buffer(4,'deformable fault');
    const constraints = m && ctx.buffer(data,'deformable constraints');
    const points = [nodes,fault];
    const pipeline = entry => ctx.kernel(source,'deformable '+entry,entry);
    let encode;
    if (local) {
      const main = await pipeline('main');
      const colours = ctx.buffer(new Uint32Array(ranges.flat()),'deformable ranges');
      encode = dispatch => dispatch(main,[nodes,fault,constraints,colours],1);
    } else {
      const start = await pipeline('startTick');
      const project = m && await pipeline('project');
      const verify = m && await pipeline('verify');
      const apply = m && plane && await pipeline('applyPlane');
      const finish = m && plane && await pipeline('finishPlane');
      const lambda = m && ctx.buffer(4*m,'deformable multipliers');
      const groups = ranges.map(([lo,hi]) => ({
        buffers:[nodes,fault,constraints,lambda,ctx.buffer(new Uint32Array([lo,hi]),'deformable range')],
        count:hi-lo,
      }));
      encode = (dispatch,encoder) => {
        if (m) ctx.clear(encoder,lambda);
        dispatch(start,points,n);
        if (!m) return;
        for (let k=0; k<iterations; k++) {
          for (const group of groups) dispatch(project,group.buffers,group.count);
          if (plane) dispatch(k+1===iterations ? finish : apply,points,n);
        }
        dispatch(verify,[nodes,fault,constraints],m);
      };
    }
    async function advance(count) {
      let encoder = ctx.encoder(), passes = 0;
      function dispatch(kernel,buffers,size) {
        if (passes===1024) {
          ctx.submit(encoder);
          encoder = ctx.encoder();
          passes = 0;
        }
        kernel(encoder,buffers,Math.ceil(size/128));
        passes++;
      }
      for (let i=0; i<count; i++) encode(dispatch,encoder);
      ctx.submit(encoder);
      const [flags] = await ctx.read(fault,Uint32Array);
      if (flags & 2) throw new RangeError('Collapsed or inverted deformable constraint');
      if (flags & 4) throw new RangeError('Pinned node crossed the contact plane');
      if (flags) throw new RangeError('Deformable value out of range');
    }
    return gpuSimulation(ctx,advance,async ticks => diagnostics(config,await ctx.read(nodes),ticks));
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
