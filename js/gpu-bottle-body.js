// World axes, scalar-first unit quaternion and angular momentum about
// the empty shell's centre. Only the horizontal launch offset is removed
// from the shell position. The water uses shell-relative displacements
// and velocities. Keep the first three vectors in cavity order.
const shared = `
struct Body {
  p: vec3f, mass: f32,
  v: vec3f, invT: f32,
  q: vec4f,
  L: vec3f, diff: f32,
  w: vec3f, m: f32,
  reverse: u32, since: f32, touching: u32, hit: u32,
  impactV: vec3f, impactTime: f32,
  impactQ: vec4f,
  impactW: vec3f, spare: f32,
}
struct Step {
  dt: f32, gravity: f32, left: f32, substeps: f32,
  spacing: f32, radius: f32, refine: f32, sound: f32,
  floorOn: f32, friction: f32, bounce: f32, endTime: f32,
  originXZ: vec2f,
}
@group(0) @binding(0) var<storage,read_write> b: Body;
@group(0) @binding(1) var<storage,read_write> ctl: Step;
@group(0) @binding(2) var<storage,read_write> velocity: array<vec4f>;

fn axis() -> vec3f {
  let q = b.q;
  return vec3f(2.0*(q.y*q.z-q.x*q.w), 1.0-2.0*(q.y*q.y+q.w*q.w), 2.0*(q.z*q.w+q.x*q.y));
}
fn inverseInertia(x: vec3f) -> vec3f {
  let e = axis();
  return b.invT*x + (b.diff*dot(e,x))*e;
}
fn product(q: vec4f, r: vec4f) -> vec4f {
  return vec4f(q.x*r.x-dot(q.yzw,r.yzw), q.x*r.yzw+r.x*q.yzw+cross(q.yzw,r.yzw));
}
fn particleCount() -> u32 {
  return select(0u, arrayLength(&velocity), b.m > 0.0);
}
`;

// A single workgroup selects the next CFL substep and advances the shell.
// Returning dt=0 masks the unused tail of the last batch.
export const driftCode = shared + `
var<workgroup> peak: array<f32,64>;
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) lane: u32) {
  var speed2 = 0.0;
  for (var i = lane; i < particleCount(); i += 64u) {
    let dv = velocity[i].xyz;
    speed2 = max(speed2, dot(dv,dv));
  }
  peak[lane] = speed2;
  for (var j = 32u; j > 0u; j /= 2u) {
    workgroupBarrier();
    if (lane < j) { peak[lane] = max(peak[lane], peak[lane+j]); }
  }
  storageBarrier();
  if (lane != 0u) { return; }
  ctl.dt = 0.0;
  if (ctl.left <= 0.0) { return; }
  if (ctl.substeps == 0.0) { b.touching = 0u; }
  let speed = sqrt(peak[0]) + ctl.radius*length(b.w);
  var limit = 0.35 / (1.0+speed);
  if (ctl.sound > 0.0) { limit = 0.25 / (ctl.sound+speed); }
  if (ctl.floorOn > 0.0 && b.p.y < ctl.radius + 0.02) {
    limit = min(limit, 0.25 / (1.5+max(0.0,-b.v.y)));
  }
  let dt = min(ctl.left, ctl.spacing*limit / ctl.refine);
  if (!(dt > 0.0 && ctl.left-dt < ctl.left)) { ctl.left = -1.0; return; }
  ctl.dt = dt;
  ctl.left -= dt;
  ctl.substeps += 1.0;
  let g = vec3f(0,ctl.gravity*dt,0);
  b.p += dt*(b.v-0.5*g);
  b.v -= g;
  // Both half-angles are below 0.019 radians by the step bound.
  // Small-angle polynomials avoid accumulating device sin/cos errors,
  // with sinc(0) = 1 even at zero angular momentum.
  let precession = (0.5*dt*b.invT)*b.L;
  let spin = 0.5*dt*b.diff*dot(b.L,axis());
  let t = vec2f(dot(precession,precession),spin*spin);
  let c = vec2f(1.0)+t*(t*(1.0/24.0)-vec2f(0.5));
  let sinc = vec2f(1.0)+t*(t*(1.0/120.0)-vec2f(1.0/6.0));
  let world = vec4f(c.x,sinc.x*precession);
  let local = vec4f(c.y,0,sinc.y*spin,0);
  b.q = normalize(product(product(world,b.q),local));
  b.w = inverseInertia(b.L);
}
`;

const wallCode = `
@group(0) @binding(3) var<storage,read_write> position: array<vec4f>;
@group(0) @binding(4) var<storage,read> contacts: array<vec4f>;
@group(0) @binding(5) var<storage,read> rings: array<vec2f>;

fn inverseMass(arm: vec3f) -> f32 {
  return 1.0/b.mass + dot(arm,inverseInertia(arm));
}
fn impulse(r: vec3f, j: vec3f) {
  b.v += j/b.mass;
  b.L += cross(r,j);
  b.w = inverseInertia(b.L);
}
fn wall(i: u32, r: vec3f, normal: vec3f) {
  let arm = cross(r,normal);
  let closing = dot(arm,b.w) + dot(normal,b.v-velocity[i].xyz);
  if (closing > 0.0) {
    let j = normal*(closing/(1.0/b.m+inverseMass(arm)));
    velocity[i] += vec4f(j/b.m,0);
    impulse(r,-j);
  }
}

// Preserve the combined centre, momentum and spin after projecting the
// water back into the moving cavity. See the CPU derivation in bottle3d.js.
fn correct(displacement: vec3f, angular: vec3f, n: u32) {
  let total = b.mass + f32(n)*b.m;
  var c = vec3f(0);
  var v = vec3f(0);
  var squares = vec3f(0);
  var mixed = vec3f(0);
  for (var i = 0u; i < n; i++) {
    let r = position[i].xyz;
    c += r;
    v += velocity[i].xyz;
    squares += r*r;
    mixed += r*r.yzx;
  }
  c *= b.m/total;
  v = (b.m*v+b.mass*b.v)/total;
  let e = axis();
  let T = 1.0/b.invT;
  let diff = 1.0/(b.invT+b.diff)-T;
  let s = b.m*squares - total*c*c;
  let diag = vec3f(T) + diff*e*e + s.yzx + s.zxy;
  let off = diff*e*e.yzx - b.m*mixed + total*c*c.yzx;
  let a = vec3f(diag.x,off.x,off.z);
  let d = vec3f(off.x,diag.y,off.y);
  let f = vec3f(off.z,off.y,diag.z);
  let rhs = -b.m*(angular-cross(displacement,v));
  let omega = vec3f(dot(rhs,cross(d,f)),dot(rhs,cross(f,a)),dot(rhs,cross(a,d))) / dot(a,cross(d,f));
  let shift = displacement*(b.m/total);
  b.L += T*omega + (diff*dot(e,omega))*e;
  b.w = inverseInertia(b.L);
  // Subtract the shell's change in velocity. A common translation
  // cancels, and the two spin corrections differ by omega cross r.
  for (var i = 0u; i < n; i++) {
    velocity[i] += vec4f(cross(omega,position[i].xyz)-b.v,0);
  }
  b.v -= cross(omega,c);
  b.p -= shift;
}
`;

// A sequential projected impulse solve is appropriate for the few points
// supporting this one rigid shell. Each update sees the previous impulse.
const floorCode = `
struct Point { r: vec3f, goal: f32, j: vec3f }
fn point(r: vec3f, bounce: f32) -> Point {
  let speed = b.v.y+cross(b.w,r).y;
  return Point(r,select(0.0,-bounce*speed,speed < -0.025),vec3f(0));
}
fn solveFloor(height: f32, bounce: f32) {
  let e = axis();
  let tilt = length(e.xz);
  var points: array<Point,56>;
  var count = 0u;
  for (var i = 0u; i < arrayLength(&rings); i++) {
    let ring = rings[i];
    if (height + e.y*ring.x - tilt*ring.y > 5e-5) { continue; }
    if (2.0*tilt*ring.y < 5e-5) {
      for (var k = 0u; k < 2u; k++) {
        let d = select(vec3f(1,0,0),vec3f(0,0,1),k == 1u);
        let a = b.q.yzw;
        let radius = ring.y*(d+2.0*cross(a,b.q.x*d+cross(a,d)));
        for (var sign = 1; sign >= -1; sign -= 2) {
          var r = ring.x*e + f32(sign)*radius;
          r.y = -height;
          points[count] = point(r,bounce);
          count++;
        }
      }
    } else {
      var r = (ring.x+ring.y*e.y/tilt)*e;
      r.y = -height;
      points[count] = point(r,bounce);
      count++;
    }
  }
  let v0 = b.v;
  let w0 = b.w;
  let l0 = b.L;
  if (count == 4u && tilt <= 0x1p-46f && v0.y < 0.0) {
    b.v.y = select(0.0,-bounce*v0.y,v0.y < -0.025);
    for (var i = 0u; i < count; i++) { points[i].j.y = b.mass*(b.v.y-v0.y)/4.0; }
  }
  let up = vec3f(0,1,0);
  let passes = select(5u,10u,count > 1u);
  for (var k = 0u; k < passes; k++) {
    for (var i = 0u; i < count; i++) {
      let p = points[i];
      let speed = (b.v+cross(b.w,p.r)).y;
      let j = max(0.0,p.j.y+(p.goal-speed)/inverseMass(cross(p.r,up)));
      impulse(p.r,(j-p.j.y)*up);
      let u = b.v + cross(b.w,p.r);
      var tangent = vec3f(p.j.x,0,p.j.z);
      let slip = vec3f(u.x,0,u.z);
      if (length(slip) > 0.0) { tangent -= slip/inverseMass(cross(p.r,normalize(slip))); }
      if (length(tangent) > ctl.friction*j) { tangent = normalize(tangent)*(ctl.friction*j); }
      impulse(p.r,tangent-vec3f(p.j.x,0,p.j.z));
      points[i].j = tangent+j*up;
    }
  }
  // Limit the total impulse if restitution and friction would add energy.
  let dv = b.v-v0;
  let dl = b.L-l0;
  let linear = 2.0*(b.mass*dot(v0,dv)+dot(w0,dl));
  let quadratic = b.mass*dot(dv,dv)+dot(dl,b.w-w0);
  if (quadratic > 0.0 && linear + quadratic > 0.0) {
    let fraction = max(0.0,-linear/quadratic);
    b.v = v0+fraction*dv;
    b.L = l0+fraction*dl;
    b.w = inverseInertia(b.L);
  }
  for (var k = 0u; k < 4u; k++) {
    var changed = false;
    for (var i = 0u; i < count; i++) {
      let r = points[i].r;
      let speed = b.v.y + cross(b.w,r).y;
      if (speed < -1e-7) {
        impulse(r,(-speed/inverseMass(cross(r,up)))*up);
        changed = true;
      }
    }
    if (!changed || count == 1u) { break; }
  }
}
`;

export const coupleCode = shared + wallCode + floorCode + `
@compute @workgroup_size(1)
fn main() {
  if (ctl.dt == 0.0) { return; }
  let n = particleCount();
  var shift = vec3f(0);
  var spin = vec3f(0);
  var touched = false;
  // Solve internal impulses in the frame translating at the shell's
  // post-drift speed. Gravity acts equally on shell and water.
  let oldV = b.v;
  b.v = vec3f(0);
  for (var k = 0u; k < n; k++) {
    let i = select(k,n-1u-k,b.reverse != 0u);
    let normal = contacts[2u*i+1u].xyz;
    if (dot(normal,normal) < 0.5) { continue; }
    wall(i,position[i].xyz,normal);
    let delta = contacts[2u*i].xyz;
    position[i] += vec4f(delta,0);
    shift += delta;
    spin += cross(delta,velocity[i].xyz);
    touched = true;
  }
  if (touched) { correct(shift,spin,n); }
  b.v += oldV;
  b.reverse ^= 1u;
  if (ctl.floorOn > 0.0) {
    b.since += ctl.dt;
    let e = axis();
    let direction = vec2f(-e.y,length(e.xz));
    var height = -1e6;
    for (var k = 0u; k < arrayLength(&rings); k++) {
      height = max(height,dot(direction,rings[k]));
    }
    // A rounded pose can straddle exact support by a few float32 ulps.
    if (b.p.y <= height + 1e-7) {
      if (b.hit == 0u) {
        b.hit = 1u;
        b.impactTime = ctl.endTime - ctl.left;
        b.impactQ = b.q;
        b.impactV = b.v;
        b.impactW = b.w;
      }
      b.p.y = max(height,b.p.y);
      // The floor uses absolute velocities. Return to the common
      // pre-impact frame for the second water contact pass, then
      // express the water velocities relative to the final shell.
      let before = b.v;
      solveFloor(height,select(0.0,ctl.bounce,b.since > 0.01));
      if (touched) {
        b.v -= before;
        for (var k = 0u; k < n; k++) {
          let i = select(k,n-1u-k,b.reverse != 0u);
          let normal = contacts[2u*i+1u].xyz;
          if (dot(normal,normal) > 0.5) { wall(i,position[i].xyz,normal); }
        }
        b.v += before;
        solveFloor(height,0.0);
      }
      for (var i = 0u; i < n; i++) { velocity[i] += vec4f(before-b.v,0); }
      b.touching = 1u;
      b.since = 0.0;
    }
  }
  let centre = b.p + vec3f(ctl.originXZ.x,0,ctl.originXZ.y);
  if (!(length(centre) < 1000.0 && length(b.v) < 1000.0 && length(b.w) < 1e5)) {
    ctl.left = -1.0;
  }
}
`;
