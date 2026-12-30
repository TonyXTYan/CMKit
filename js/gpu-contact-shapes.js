// Swept balls in a common inertial frame. A negative time represents a
// miss. The caller supplies dt, dim and the GPU storage declarations.
export const contactShapes = `
struct Hit { normal: vec3f, time: f32, point: vec3f, depth: f32 }
const miss = Hit(vec3f(0),-1.0,vec3f(0),0.0);
const xAxis = vec3f(1,0,0);
const tolerance = 0x1p-19f; // 16 binary32 spacings at one

fn earlier(a: Hit, b: Hit) -> bool {
  return a.time >= 0.0 && (b.time < 0.0 || a.time < b.time);
}

fn snap(x: f32, reference: f32) -> f32 {
  return select(x,reference,abs(x-reference) <= tolerance*reference);
}

fn inStep(t: f32) -> bool {
  return t >= 0.0 && t <= (1.0+tolerance)*dt;
}

fn transverse(v: vec3f, axis: vec3f) -> vec3f {
  return cross(axis,cross(v,axis));
}

// Entry from outside a sphere in relative coordinates. Work in the plane
// of closest approach to retain the perpendicular offset on long sweeps.
fn enter(x: vec3f, v: vec3f, radius: f32) -> Hit {
  let distance = length(x);
  let speed = length(v);
  if (distance <= radius || speed == 0.0) { return miss; }
  let direction = v/speed;
  let along = -dot(x,direction);
  if (along <= 0.0) { return miss; }
  let closest = transverse(x,direction);
  let h = snap(length(closest),radius);
  if (h > radius) { return miss; }
  let halfChord = sqrt((radius-h)*(radius+h));
  var travel = along-halfChord;
  if (halfChord > 0.5*along) {
    travel = (distance-radius)*((distance+radius)/(along+halfChord));
  }
  let t = travel/speed;
  if (!inStep(t)) { return miss; }
  return Hit(normalize(closest-direction*halfChord), min(t,dt), vec3f(0), 0.0);
}

fn balls(a: vec4f, v: vec3f, b: vec4f, w: vec3f) -> Hit {
  let x = a.xyz-b.xyz;
  let radius = a.w+b.w;
  let distance = snap(length(x),radius);
  if (distance <= radius) {
    var normal = xAxis;
    if (distance > 0.0) { normal = normalize(x); }
    return Hit(normal,0.0,b.xyz+b.w*normal,radius-distance);
  }
  var hit = enter(x,v-w,radius);
  hit.point = b.xyz+hit.time*w+b.w*hit.normal;
  return hit;
}

fn plane(a: vec4f, v: vec3f, point: vec3f, n: vec3f) -> Hit {
  let distance = dot(a.xyz-point,n);
  let gap = snap(distance,a.w)-a.w;
  if (gap <= 0.0) { return Hit(n,0.0,a.xyz-distance*n,abs(gap)); }
  let speed = -dot(v,n);
  if (speed <= 0.0) { return miss; }
  let t = gap/speed;
  if (!inStep(t)) { return miss; }
  return Hit(n,min(t,dt),a.xyz+min(t,dt)*v-a.w*n,0.0);
}

fn perpendicular(axis: vec3f) -> vec3f {
  if (dim == 2u) { return vec3f(-axis.y,axis.x,0.0); }
  if (abs(axis.x)>abs(axis.z)) { return normalize(vec3f(-axis.y,axis.x,0)); }
  return normalize(vec3f(0,-axis.z,axis.y));
}

// Intersect the capsule's side and the two spherical caps separately.
// A segment of length zero reduces to a point.
fn segment(a: vec4f, v: vec3f, start: vec3f, end: vec3f) -> Hit {
  let edge = end-start;
  let extent = length(edge);
  let x = a.xyz-start;
  var axis = xAxis;
  if (extent > 0.0) { axis = edge/extent; }
  let along = dot(x,axis);
  let interior = along > 0.0 && along < extent;
  var point = select(start,end,along > 0.0);
  var delta = a.xyz-point;
  if (interior) {
    point = start+along*axis;
    delta = transverse(x,axis);
  }
  let distance = snap(length(delta),a.w);
  if (distance <= a.w) {
    var normal = xAxis;
    if (distance > 0.0) { normal = normalize(delta); }
    else if (extent > 0.0) { normal = perpendicular(axis); }
    return Hit(normal,0.0,point,a.w-distance);
  }
  var best = enter(x,v,a.w);
  best.point = start;
  if (extent == 0.0) { return best; }
  let tip = enter(a.xyz-end,v,a.w);
  if (earlier(tip,best)) { best = tip; best.point = end; }
  let side = enter(transverse(x,axis),transverse(v,axis),a.w);
  if (earlier(side,best)) {
    let s = along+side.time*dot(v,axis);
    if (s >= 0.0 && s <= extent) { best = side; best.point = start+s*axis; }
  }
  return best;
}

fn box(a: vec4f, v: vec3f, lo: vec3f, hi: vec3f) -> Hit {
  let x = a.xyz;
  let travel = v*dt;
  let end = x+travel;
  // Match both inStep's time tolerance and snap's radius tolerance.
  // Rounding a long sweep can shift the endpoint by more than the latter.
  let pad = vec3f(a.w*(1.0+tolerance)) + tolerance*abs(travel);
  if (any(min(x,end) > hi+pad) || any(max(x,end) < lo-pad)) { return miss; }
  let point = clamp(x,lo,hi);
  let delta = x-point;
  let distance = snap(length(delta),a.w);
  if (distance <= a.w) {
    if (distance > 0.0) { return Hit(normalize(delta),0.0,point,a.w-distance); }
    var offset = 1e30;
    var n = xAxis;
    for (var j = 0u; j < dim; j++) {
      let low = x[j]-lo[j];
      let high = hi[j]-x[j];
      if (min(low,high) < offset) {
        offset = min(low,high);
        n = vec3f(0);
        n[j] = select(1.0,-1.0,low<=high);
      }
    }
    return Hit(n,0.0,x+offset*n,a.w+offset);
  }
  // A face hit in the rectangle is necessarily first.
  for (var j = 0u; j < dim; j++) {
    let speed = abs(v[j]);
    if (speed == 0.0) { continue; }
    let signOut = -sign(v[j]);
    let face = select(lo[j],hi[j],signOut>0.0);
    let t = (signOut*(x[j]-face)-a.w)/speed;
    if (!inStep(t)) { continue; }
    var p = x+min(t,dt)*v;
    p[j] = face;
    if (all(lo<=p) && all(p<=hi)) {
      var n = vec3f(0);
      n[j] = signOut;
      return Hit(n,min(t,dt),p,0.0);
    }
  }
  // A swept centre can also hit the rounded corners or, in 3D, one of
  // twelve edge cylinders. Visit each edge from its lower endpoint.
  var best = miss;
  for (var bits = 0u; bits < (1u<<dim); bits++) {
    let corner = select(lo,hi,(vec3u(bits)&vec3u(1,2,4))!=vec3u(0));
    let vertex = enter(x-corner,v,a.w);
    if (earlier(vertex,best)) { best = vertex; best.point = corner; }
    if (dim == 3u) {
      for (var j = 0u; j < 3u; j++) {
        if ((bits & (1u<<j)) != 0u) { continue; }
        var p = x-corner;
        var speed = v;
        p[j] = 0.0;
        speed[j] = 0.0;
        let edge = enter(p,speed,a.w);
        if (earlier(edge,best)) {
          let s = x[j]+edge.time*v[j];
          if (s >= lo[j] && s <= hi[j]) {
            best = edge;
            best.point = corner;
            best.point[j] = s;
          }
        }
      }
    }
  }
  return best;
}`;
