import { offsetProfile, shape } from './bottle3d-shape.js';

const cavityCode = `
// The profile is offset inwards by d = half the particle spacing.
struct Section {
  lo: f32, hi: f32, y: f32, r: f32,
  k: f32, invDen: f32, d: f32, arc: f32
}
@group(0) @binding(0) var<storage, read_write> positions: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> velocities: array<vec4f>;
@group(0) @binding(2) var<storage, read> body: array<vec4f>;
@group(0) @binding(3) var<storage, read> params: vec2f;
@group(0) @binding(4) var<storage, read_write> contacts: array<vec4f>;
@group(0) @binding(5) var<storage, read> profile: array<Section>;

// Work in the axial/radial plane. At a fixed height, the boundary is a
// single circle. Initialise the search by clipping to the ends and radius.
fn project(point: vec2f) -> vec2f {
  let n = arrayLength(&profile);
  let y = clamp(point.x,profile[0].lo,profile[n-1u].hi);
  var low = 0u;
  var high = n-1u;
  while (low < high) {
    let mid = (low+high)/2u;
    if (profile[mid].hi < y) { low = mid+1u; } else { high = mid; }
  }
  let section = profile[low];
  let dy = y - section.y;
  var r = section.r + section.k * dy;
  if (section.arc > 0.0) {
    r = section.r - sqrt(max(0.0,section.d*section.d - dy*dy));
  }
  var delta = vec2f(y-point.x,min(0.0,r-point.y));
  var best = dot(delta,delta);
  var bestAtEnd = point.y > r;
  // Two binary32 spacings at 0.1 m, squared. Suppress round-off contacts.
  if (best <= 0x1p-52f) { return vec2f(0); }

  for (var i = 0u; i < n; i++) {
    let s = profile[i];
    if (point.x < s.lo && (s.lo-point.x)*(s.lo-point.x) >= best) { break; }
    if (point.x > s.hi && (point.x-s.hi)*(point.x-s.hi) >= best) { continue; }
    let u = point - vec2f(s.y,s.r);
    var correction: vec2f;
    var atEnd = false;
    if (s.arc > 0.0) {
      // The two adjacent straight sections include the arc endpoints.
      if (u.y >= 0.0) { continue; }
      let scale = s.d / length(u);
      let h = s.y + u.x * scale;
      if (h < s.lo || h > s.hi) { continue; }
      correction = (scale - 1.0) * u;
    } else {
      // Compute small displacements directly along the normal to reduce
      // cancellation between heights on an inclined wall.
      correction = vec2f(-s.k,1.0) * ((s.k*u.x-u.y)*s.invDen);
      let h = point.x + correction.x;
      if (h < s.lo || h > s.hi) {
        atEnd = true;
        let end = clamp(h,s.lo,s.hi);
        correction = vec2f(end - point.x,s.k*(end - s.y)-u.y);
      }
    }
    let d2 = dot(correction,correction);
    // At a shared endpoint, two rounded squared distances can agree even
    // when the actual projection is a few micrometres along the next line.
    // Prefer its perpendicular foot over either endpoint in a close tie.
    let gap = correction-delta;
    let tied = abs(d2-best) <= 0x1p-20f*best && dot(gap,gap) <= 0x1p-18f*best;
    if (select(d2 < best,bestAtEnd,tied && bestAtEnd != atEnd)) {
      best = d2;
      delta = correction;
      bestAtEnd = atEnd;
    }
  }
  return delta;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let dt = params.x;
  if (i >= arrayLength(&positions) || dt == 0.0) { return; }
  let p = positions[i];
  let v = velocities[i];
  let dv = vec3f(0, -dt * params.y, 0);
  let moved = p.xyz + dt * (v.xyz + 0.5 * dv);
  positions[i] = vec4f(moved,p.w);
  velocities[i] = vec4f(v.xyz + dv,v.w);
  contacts[2u*i] = vec4f(0);
  contacts[2u*i+1u] = vec4f(0);

  // Only the second column of the rotation matrix matters for a surface
  // of revolution. The shell orientation is stored scalar first.
  let q = body[2];
  let axis = normalize(vec3f(2.0*(q.y*q.z - q.x*q.w),
      1.0 - 2.0*(q.y*q.y + q.w*q.w), 2.0*(q.z*q.w + q.x*q.y)));
  let offset = moved - body[0].xyz;
  let height = dot(offset,axis);
  let radial = offset - height*axis;
  let radius = length(radial);
  let delta = project(vec2f(height,radius));
  if (dot(delta,delta) <= 0x1p-52f) { return; }
  var shift = delta.x * axis;
  if (radius > 0.0) { shift += (delta.y / radius) * radial; }
  contacts[2u*i] = vec4f(shift,0);
  contacts[2u*i+1u] = vec4f(normalize(shift),0);
}`;

/** Drift particles and record corrections in world coordinates, leaving
 * the coupled solver to apply the displacements and reaction impulses. */
export async function createGPUCavity(ctx, count, spacing) {
  if (!Number.isFinite(spacing) || spacing < shape.diameter / 12 || spacing > shape.diameter / 5) {
    throw new RangeError('Expected 5 to 12 spacings across the diameter');
  }
  const { maxComputeWorkgroupsPerDimension, maxStorageBufferBindingSize,
    maxBufferSize, maxStorageBuffersPerShaderStage } = ctx.device.limits;
  const groups = Math.ceil(count / 128);
  if (!Number.isSafeInteger(count) || count < 1 || groups > maxComputeWorkgroupsPerDimension ||
      32 * count > Math.min(maxStorageBufferBindingSize,maxBufferSize) || maxStorageBuffersPerShaderStage < 6) {
    throw new RangeError('Invalid bottle particle count or device limits exceeded');
  }
  const d = spacing / 2;
  const sections = offsetProfile(d).flatMap(({ lo, hi, y, r, k, arc }) =>
    [lo, hi, y, r, k, 1 / (1 + k*k), d, Number(arc)]);
  const profile = ctx.buffer(new Float32Array(sections), 'Inset bottle profile');
  const drift = await ctx.kernel(cavityCode,'Bottle particle drift and wall contacts');
  return (encoder, positions, velocities, body, step, contacts) => {
    const buffers = [positions, velocities, body, step, contacts, profile];
    if (positions?.size !== 16*count || velocities?.size !== 16*count || !(body?.size >= 48) ||
        !(step?.size >= 8) || !(contacts?.size >= 32*count) || new Set(buffers).size !== 6) {
      throw new RangeError('Expected distinct particle, shell, step and contact buffers of the required sizes');
    }
    drift(encoder,buffers,groups);
  };
}
