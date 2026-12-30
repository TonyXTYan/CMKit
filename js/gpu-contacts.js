import { ball, bounds, unit, vector } from './contact-utils.js';
import { createGPUContext } from './gpu-runtime.js';
import { createGPUNeighbours } from './gpu-neighbours.js';
import { createGPUScan } from './gpu-scan.js';
import { contactShapes } from './gpu-contact-shapes.js';

const kinds = ['ball','plane','segment','box'];
const literal = x => Math.fround(x)+'f';

function position(point,d) {
  vector(point,d);
  if (point.some(x => Math.abs(x) > 1e9)) throw new RangeError('Rescale the contact coordinates');
  return point;
}

function configure(count, { dimension:d = 3, dt = 0, maxSpeed = 0, maxRadius,
  capacity = 64, maxContacts, planes = [], segments = [], boxes = [] } = {}) {
  if (![2,3].includes(d) || ![count,capacity].every(x => Number.isSafeInteger(x) && x >= 1) ||
      ![dt,maxSpeed,maxRadius].every(Number.isFinite) || dt < 0 || dt > 1e8 ||
      (dt && dt < 1e-12) || maxSpeed < 0 || maxSpeed > 1e8 || maxSpeed*dt > 1e8 ||
      maxRadius < 1e-8 || maxRadius > 1e8 || ![planes,segments,boxes].every(Array.isArray)) {
    throw new RangeError('Invalid contact count, dimension, radius, time or speed');
  }
  const walls = planes.length+segments.length+boxes.length;
  const rowSize = Math.min(count-1,capacity)+walls;
  if (maxContacts === undefined) maxContacts = Math.max(1,Math.min(8,rowSize)*count);
  if (count > 2**22 || walls > 2**22 || count*rowSize > 0xffffffff || !Number.isSafeInteger(maxContacts) ||
      maxContacts < 1 || maxContacts > Math.floor(0xffffffff/12)) {
    throw new RangeError('Contact capacity exceeds the supported index range');
  }

  // During the entire sweep each ball remains within maxRadius+dt*maxSpeed
  // of its start. Enlarge the query slightly to cover f32 rounding at a tie.
  const cutoff = 2*(maxRadius+dt*maxSpeed)*(1+2**-16);
  const data = new Float32Array(8*Math.max(walls,1));
  let offset = 0;
  for (const plane of planes) {
    data.set(position(plane?.point,d),offset);
    vector(plane.normal,d);
    data.set(unit(plane.normal),offset+4);
    offset += 8;
  }
  for (const segment of segments) {
    data.set(position(segment?.start,d),offset);
    data.set(position(segment.end,d),offset+4);
    if (segment.start.some((x,i) => x !== segment.end[i]) &&
        segment.start.every((_,i) => data[offset+i] === data[offset+4+i])) {
      throw new RangeError('Segment collapsed in single precision');
    }
    offset += 8;
  }
  for (const box of boxes) {
    bounds(box,d);
    data.set(position(box.min,d),offset);
    data.set(position(box.max,d),offset+4);
    for (let k = 0; k < d; k++) {
      if (!(data[offset+k] < data[offset+4+k])) throw new RangeError('Box collapsed in single precision');
    }
    offset += 8;
  }
  return { d, dt, maxRadius, maxSpeed, count, cutoff, capacity, maxContacts,
    planes: planes.length, segments: segments.length, walls, data };
}

function shader({ d, dt, maxRadius, maxSpeed, count, capacity, planes, segments, walls }, emitting) {
  // Specialise away shape tests for empty obstacle groups. The second
  // pass only visits rows with hits, in ascending index order.
  const test = (kind,id,expr) => `{
      let hit = ${expr};
      if (hit.time >= 0.0) {
        ${emitting ? `let dest = offsets[i]+total;
        if (total < counts[i] && dest < arrayLength(&events)) {
          events[dest] = Event(vec4u(i,${kind}u,${id},0u),hit);
        }` : 'firstTime = min(firstTime,hit.time);'}
        total++;
      }
    }`;
  return `
const dt = ${literal(dt)};
const dim = ${d}u;
${contactShapes}
struct Wall { first: vec4f, second: vec4f }
struct Event { ids: vec4u, hit: Hit }
struct Status { fault: atomic<u32>, hits: u32, neighbours: u32, firstTime: atomic<u32> }
@group(0) @binding(0) var<storage,read> positions: array<vec4f>;
@group(0) @binding(1) var<storage,read> velocities: array<vec4f>;
@group(0) @binding(2) var<storage,read> rows: array<u32>;
@group(0) @binding(3) var<storage,read_write> counts: array<u32>;
@group(0) @binding(4) var<storage,read_write> status: Status;
${emitting ? `@group(0) @binding(5) var<storage,read> offsets: array<u32>;
@group(0) @binding(6) var<storage,read_write> events: array<Event>;` : ''}
${walls ? `@group(0) @binding(${emitting ? 7 : 5}) var<storage,read> walls: array<Wall>;` : ''}

fn centre(i: u32) -> vec4f {
  let p = positions[i];
  return ${d === 3 ? 'p' : 'vec4f(p.xy,0,p.w)'};
}
fn velocity(i: u32) -> vec3f {
  return ${d === 3 ? 'velocities[i].xyz' : 'vec3f(velocities[i].xy,0)'};
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ${count}u) { return; }
  let a = centre(i);
  let v = velocity(i);
  ${emitting ? `
  if (i == ${count-1}u) {
    status.hits = offsets[i]+counts[i];
    if (status.hits > arrayLength(&events)) { atomicOr(&status.fault,2u); }
  }
  if (counts[i] == 0u) { return; }` : `
  if (!(a.w >= 1e-8 && a.w <= ${literal(maxRadius)} &&
        all(abs(a.xyz) <= vec3f(1e9)) && (dt == 0.0 || length(v) <= ${literal(maxSpeed)}*(1.0+tolerance)))) {
    atomicOr(&status.fault,1u);
    counts[i] = 0u;
    return;
  }`}
  var total = 0u;
  var firstTime = dt;
  let base = i*${capacity+1}u;
  for (var k = 1u; k <= rows[base]; k++) {
    let j = rows[base+k];
    if (j <= i) { continue; }
    ${test(0,'j','balls(a,v,centre(j),velocity(j))')}
  }
  ${planes ? `for (var k = 0u; k < ${planes}u; k++) {
    ${test(1,'k','plane(a,v,walls[k].first.xyz,walls[k].second.xyz)')}
  }` : ''}
  ${segments ? `for (var k = ${planes}u; k < ${planes+segments}u; k++) {
    ${test(2,'k-'+planes+'u','segment(a,v,walls[k].first.xyz,walls[k].second.xyz)')}
  }` : ''}
  ${walls > planes+segments ? `for (var k = ${planes+segments}u; k < ${walls}u; k++) {
    ${test(3,'k-'+(planes+segments)+'u','box(a,v,walls[k].first.xyz,walls[k].second.xyz)')}
  }` : ''}
  ${emitting ? 'if (total != counts[i]) { atomicOr(&status.fault,4u); }' : `
  counts[i] = total;
  // Non-negative binary32 times sort by unsigned representation.
  if (total > 0u) { atomicMin(&status.firstTime,bitcast<u32>(firstTime)&0x7fffffffu); }`}
}`;
}

async function detector(ctx, config) {
  const { d, count, cutoff, capacity, maxContacts, walls, data } = config;
  const limits = ctx.device.limits;
  if (Math.max(48*maxContacts,data.byteLength) > Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize) ||
      limits.maxStorageBuffersPerShaderStage < (walls ? 8 : 7)) {
    throw new RangeError('Contact search exceeds device limits');
  }
  const near = await createGPUNeighbours(ctx,count,{ dimension:d, cutoff, capacity });
  const scan = await createGPUScan(ctx,count);
  const tally = await ctx.kernel(shader(config,false),'Count contacts');
  const emit = await ctx.kernel(shader(config,true),'Write contacts');
  const obstacles = walls ? [ctx.buffer(data)] : [];
  const counts = ctx.buffer(4*count), offsets = ctx.buffer(4*count);
  const events = ctx.buffer(48*maxContacts), status = ctx.buffer(16);
  const horizon = ctx.buffer(new Float32Array([config.dt]));
  const groups = Math.ceil(count/128);
  function encode(encoder, positions, velocities) {
    if (positions?.size !== 16*count || velocities?.size !== 16*count ||
        [positions,velocities].some(buffer => buffer === events || buffer === status)) {
      throw new RangeError('Expected one vec4f position and velocity per ball');
    }
    encoder.copyBufferToBuffer(horizon,0,status,12,4);
    near.encode(encoder,positions);
    const common = [positions,velocities,near.list,counts,status];
    tally(encoder,[...common,...obstacles],groups);
    scan(encoder,counts,offsets);
    emit(encoder,[...common,offsets,events,...obstacles],groups);
    encoder.copyBufferToBuffer(near.fault,0,status,8,4);
  }
  async function summary() {
    const words = await ctx.read(status,Uint32Array);
    const [fault,hits,neighbours] = words;
    if (neighbours) await near.check();
    if (fault & 1) throw new RangeError('Invalid coordinates, radius or speed beyond the declared bounds');
    if (fault & 2) throw new RangeError('Contact capacity exceeded');
    if (fault & 4) throw new RangeError('Inconsistent contact count at a numerical boundary');
    return { count:hits, firstTime:hits ? new Float32Array(words.buffer)[3] : null };
  }
  async function read() {
    const { count:hits } = await summary();
    if (!hits) return [];
    // Pool readback at geometric sizes to bound the staging allocation
    // when the number of contacts changes on every call.
    const size = Math.min(maxContacts,2**Math.ceil(Math.log2(hits)));
    const values = await ctx.read(events,Float32Array,12*size);
    const ids = new Uint32Array(values.buffer);
    return Array.from({ length:hits },(_,i) => {
      const k = 12*i;
      const vec = start => Array.from(values.subarray(k+start,k+start+d));
      return { a:ids[k], kind:kinds[ids[k+1]], b:ids[k+2], normal:unit(vec(4)),
        time:values[k+7], point:vec(8), depth:values[k+11] };
    });
  }
  return { encode, events, status, summary, read };
}

/** Encode continuous contact queries for resident vec4f positions (w is
 * radius) and velocities. The context owns all scratch and output buffers. */
export async function createGPUContacts(ctx,count,options) {
  return detector(ctx,configure(count,options));
}

/** Reuse a detector with ordinary CMKit balls. Each query returns all first
 * contacts within the fixed time interval, ordered by ball, kind and index. */
export async function createWebGPUContacts(device,count,options) {
  const config = configure(count,options);
  const { d, dt, maxRadius, maxSpeed } = config;
  const ctx = createGPUContext(device);
  try {
    const search = await detector(ctx,config);
    const positions = ctx.buffer(16*count), velocities = ctx.buffer(16*count);
    const p = new Float32Array(4*count), v = new Float32Array(4*count);
    let busy = false, closed = false;
    async function run(balls,read) {
      if (closed || busy) throw new Error(closed ? 'Detector has been destroyed' : 'Await the previous query');
      if (!Array.isArray(balls) || balls.length !== count) throw new RangeError('Incorrect number of balls');
      for (let i = 0; i < count; i++) {
        const a = balls[i];
        ball(a,dt>0,d);
        if (a.r < 1e-8 || a.r > maxRadius || (dt && Math.hypot(...a.v) > maxSpeed)) {
          throw new RangeError('Radius or speed beyond the declared bounds');
        }
        p.set(position(a.x,d),4*i);
        p[4*i+3] = a.r;
        if (dt) v.set(a.v,4*i);
      }
      busy = true;
      try {
        ctx.write(positions,p);
        if (dt) ctx.write(velocities,v);
        const commands = ctx.encoder();
        search.encode(commands,positions,velocities);
        ctx.submit(commands);
        return await read();
      } catch (error) {
        closed = true;
        throw error;
      } finally {
        busy = false;
      }
    }
    function destroy() {
      if (busy) throw new Error('Await the previous query before destroying the detector');
      closed = true;
      ctx.destroy();
    }
    return { query:balls => run(balls,search.read), summary:balls => run(balls,search.summary), destroy };
  } catch (error) {
    ctx.destroy();
    throw error;
  }
}
