// Ideal-gas Euler equations. World SI coordinates, velocity components
// follow the active axes. See docs/euler-flow.md.
import { finite, positive, integer } from './fluid-values.js';

function primitive(q, dimensions) {
  if (q?.velocity?.length !== dimensions) throw new RangeError('Wrong gas velocity dimension');
  const result = [positive(q.density), 0, 0, 0, positive(q.pressure)];
  for (let i = 0; i < dimensions; i++) result[i+1] = finite(q.velocity[i]);
  return result;
}

/** Exact non-vacuum 1D Riemann solution. Sample at ξ = (x − x₀)/t. */
export function gasRiemann(left, right, gamma = 1.4) {
  const gm = positive(finite(gamma)-1), gp = gamma+1;
  const exponent = gm/(2*gamma);
  function side(state, sign) {
    const [rho,u,,,p] = primitive(state,1);
    const c = positive(Math.sqrt(gamma*p/rho));
    // Positive values give the speed change across a compressive wave.
    function curve(trial) {
      if (trial > p) return (trial-p)*Math.sqrt(2/(rho*(gp*trial + gm*p)));
      return 2*c/gm * Math.expm1(exponent*Math.log(trial/p));
    }
    function wave(star, speed) {
      const ratio = star/p;
      const shock = star > p;
      const r = shock ? rho*(gp*ratio+gm)/(gm*ratio+gp) : rho*ratio**(1/gamma);
      const head = shock ? u + sign*c*Math.sqrt((gp*ratio + gm)/(2*gamma)) : u + sign*c;
      const tail = shock ? head : speed + sign*c*ratio**exponent;
      function sample(xi) {
        if (sign*(xi-head) >= 0) return { density: rho, velocity: [u], pressure: p };
        if (sign*(xi-tail) <= 0) return { density: r, velocity: [speed], pressure: star };
        // Inside the fan, u + sign c = ξ and the other Riemann
        // invariant is constant along the simple wave.
        const v = 2/gp*(xi + gm*u/2 - sign*c);
        const a = sign*(xi-v)/c;
        return { density: positive(rho*a**(2/gm)), velocity: [finite(v)], pressure: positive(p*a**(2*gamma/gm)) };
      }
      return { type: shock ? 'shock' : star < p ? 'fan' : 'constant',
        head: finite(head), tail: finite(tail), density: positive(r), sample };
    }
    return { curve, wave, u, p };
  }
  const l = side(left,-1), r = side(right,1);
  const jump = p => finite(l.curve(p)+r.curve(p)+(r.u-l.u));
  if (jump(0) >= 0) throw new RangeError('Riemann data would form a vacuum');
  let lo = 0, hi = Math.max(l.p,r.p);
  // Retain exact contacts when the two states have equal pressure and speed.
  if (l.p === r.p && l.u === r.u) lo = hi;
  while (jump(hi) < 0) hi = positive(2*hi);
  for (let i = 0; i < 1100; i++) {
    const mid = lo+(hi-lo)/2;
    if (mid === lo || mid === hi) break;
    if (jump(mid) < 0) lo = mid;
    else hi = mid;
  }
  const pressure = positive(hi);
  const speed = finite((l.u+r.u+r.curve(pressure)-l.curve(pressure))/2);
  const a = l.wave(pressure,speed), b = r.wave(pressure,speed);
  return { pressure, speed, left: a, right: b,
    sample: xi => finite(xi) <= speed ? a.sample(xi) : b.sample(xi) };
}

// Normalised coordinates within the state vector: 0 density, 1–3
// velocities, 4 pressure. The numerical flux uses conserved quantities.
function gasFlux(l, r, axis, gamma, hllc, out) {
  const dl = l[0], dr = r[0], pl = l[4], pr = r[4], ul = l[axis], ur = r[axis];
  const el = pl/(gamma-1) + 0.5*dl*(l[1]**2+l[2]**2+l[3]**2);
  const er = pr/(gamma-1) + 0.5*dr*(r[1]**2+r[2]**2+r[3]**2);
  const cl = Math.sqrt(gamma*pl/dl), cr = Math.sqrt(gamma*pr/dr);
  // Bound the signal speeds with both acoustic cones and the Roe state.
  const a = Math.sqrt(dl)/(Math.sqrt(dl)+Math.sqrt(dr)), b = 1-a;
  const jump2 = (l[1]-r[1])**2+(l[2]-r[2])**2+(l[3]-r[3])**2;
  const c = Math.sqrt(a*cl*cl + b*cr*cr + 0.5*(gamma-1)*a*b*jump2);
  const u = a*ul + b*ur;
  const sl = Math.min(ul-cl, ur-cr, u-c), sr = Math.max(ul+cl, ur+cr, u+c);
  if (sl >= 0 || sr <= 0) {
    const q = sl >= 0 ? l : r;
    const m = out[0] = q[0]*q[axis];
    for (let k = 1; k < 4; k++) out[k] = m*q[k];
    out[axis] += q[4];
    out[4] = ((sl >= 0 ? el : er) + q[4])*q[axis];
    return;
  }
  if (hllc) {
    const ml = dl*(sl-ul), mr = dr*(sr-ur);
    const contact = (pr-pl + ml*ul-mr*ur)/(ml-mr);
    const pressure = pl + ml*(contact-ul);
    if (pressure > 0 && contact > sl && contact < sr) {
      const q = contact >= 0 ? l : r;
      const s = contact >= 0 ? sl : sr;
      const e = contact >= 0 ? el : er;
      const ratio = (s-q[axis])/(s-contact);
      const starEnergy = ratio*e + (pressure*contact-q[4]*q[axis])/(s-contact);
      const mass = out[0] = q[0]*ratio*contact;
      for (let k = 1; k < 4; k++) out[k] = mass*q[k];
      out[axis] = mass*contact + pressure;
      out[4] = contact*(starEnergy + pressure);
      return;
    }
  }
  // HLLE also covers rarefactions for which the HLLC pressure estimate
  // is non-positive. Recover the contact only in the HLLC branch above.
  const wl = sr/(sr-sl), wr = -sl/(sr-sl), diff = sl*wl;
  const fl = (wl*ul-diff)*dl, fr = (wr*ur+diff)*dr;
  out[0] = fl+fr;
  for (let k = 1; k < 4; k++) out[k] = fl*l[k]+fr*r[k];
  out[axis] += wl*pl+wr*pr;
  out[4] = wl*ul*(el+pl) + wr*ur*(er+pr) + diff*(er-el);
}

function gasBoundary(option, dimensions) {
  if (option === undefined || option === 'outflow' || option === 'wall' || option === 'periodic') {
    return option ?? 'outflow';
  }
  return primitive(option, dimensions);
}

function ghost(out, inner, bc, axis) {
  if (bc === 'wall' || bc === 'outflow') {
    out.set(inner);
    if (bc === 'wall') out[axis] *= -1;
  } else out.set(bc);
}

// Half of a monotonised central slope in primitive variables.
function slope(l, r) {
  return l*r <= 0 ? 0 : Math.sign(l)*Math.min(Math.abs(l), Math.abs(r), Math.abs(l+r)/4);
}

/** Conservative finite volumes for one-, two- or three-dimensional ideal gases. */
export function createEulerFlow({ nx, ny = 1, nz = 1, width = 1, height = 1, depth = 1,
  initial, solid = () => false, boundaries = {}, gamma = 1.4, method = 'hllc',
  order = 2, cfl = 0.4, maxStep }) {
  const n = integer(nx,3)*integer(ny)*integer(nz);
  if (n > 2**21 || ny === 2 || nz === 2 || (nz > 1 && ny === 1) ||
      finite(gamma) <= 1 || !['hllc','hlle'].includes(method) || (order !== 1 && order !== 2) ||
      positive(cfl) > 0.5 || typeof initial !== 'function' || typeof solid !== 'function') {
    throw new RangeError('Invalid Euler flow options');
  }
  const dimensions = nz > 1 ? 3 : ny > 1 ? 2 : 1;
  const dx = positive(positive(width)/nx), dy = positive(positive(height)/ny), dz = positive(positive(depth)/nz);
  const volume = positive(dx*dy*dz);
  const cap = maxStep === undefined ? Infinity : positive(maxStep);
  const faces = ['left','right','bottom','top','back','front'];
  if (!boundaries || Object.keys(boundaries).some(name => !faces.slice(0,2*dimensions).includes(name))) {
    throw new RangeError('Unknown gas boundary');
  }
  const axes = [];
  for (let a = 0; a < dimensions; a++) {
    const lo = gasBoundary(boundaries[faces[2*a]],dimensions);
    const hi = gasBoundary(boundaries[faces[2*a+1]],dimensions);
    if ((lo === 'periodic') !== (hi === 'periodic')) throw new RangeError('Unpaired periodic boundary');
    axes.push({ axis: a+1, stride: [1,nx,nx*ny][a], size: [nx,ny,nz][a],
      inverse: positive(1/[dx,dy,dz][a]), lo, hi, periodic: lo === 'periodic' });
  }
  const blocked = new Uint8Array(n);
  const field = () => new Float64Array(5*n);
  let state = field(), work = field(), next = field();
  const stage = field(), q = field(), rhs = field(), slopes = field();
  const l = new Float64Array(5), r = l.slice(), flux = l.slice();
  let time = 0, substeps = 0, fallbackSteps = 0, retries = 0;
  for (let k = 0; k < n; k++) {
    const x = (k%nx+0.5)*dx, y = (Math.floor(k/nx)%ny+0.5)*dy, z = (Math.floor(k/(nx*ny))+0.5)*dz;
    const obstacle = solid(x,y,z);
    if (typeof obstacle !== 'boolean') throw new RangeError('Expected a Boolean gas mask');
    if (obstacle) { blocked[k] = 1; continue; }
    const [rho,u,v,w,p] = primitive(initial(x,y,z), dimensions);
    state[5*k] = rho;
    state[5*k+1] = finite(rho*u);
    state[5*k+2] = finite(rho*v);
    state[5*k+3] = finite(rho*w);
    state[5*k+4] = positive(p/(gamma-1) + 0.5*rho*(u*u+v*v+w*w));
  }
  if (blocked.every(Boolean)) throw new RangeError('No gas cells');

  // Reconstruct primitive fields, check positivity and estimate the
  // largest sum of acoustic and advective Courant rates over all cells.
  function primitiveFields(src) {
    let maxRate = 0;
    for (let i = 0; i < n; i++) {
      if (blocked[i]) continue;
      const k = 5*i;
      const rho = q[k] = src[k];
      const u = q[k+1] = src[k+1]/rho;
      const v = q[k+2] = src[k+2]/rho;
      const w = q[k+3] = src[k+3]/rho;
      const p = q[k+4] = (gamma-1)*(src[k+4] - 0.5*rho*(u*u+v*v+w*w));
      if (!(rho > 0 && p > 0 && Number.isFinite(p))) return Infinity;
      const c = Math.sqrt(gamma*p/rho);
      const rate = (Math.abs(u)+c)/dx + (ny > 1 ? (Math.abs(v)+c)/dy : 0) +
                   (nz > 1 ? (Math.abs(w)+c)/dz : 0);
      maxRate = Math.max(maxRate,rate);
    }
    return maxRate;
  }
  positive(primitiveFields(state));

  function sweep({ axis, stride, size, inverse, lo, hi, periodic }, linear, hllc) {
    if (linear) {
      for (let i = 0; i < n; i++) {
        if (blocked[i]) continue;
        const coord = Math.floor(i/stride)%size;
        const a = coord ? i-stride : periodic ? i+(size-1)*stride : -1;
        const b = coord+1 < size ? i+stride : periodic ? i-(size-1)*stride : -1;
        const interior = a >= 0 && b >= 0 && !blocked[a] && !blocked[b];
        for (let j = 0; j < 5; j++) {
          const k = 5*i+j;
          slopes[k] = interior ? slope(q[k]-q[5*a+j], q[5*b+j]-q[k]) : 0;
        }
      }
    }
    function face(a,b,bc) {
      for (let j = 0; j < 5; j++) {
        if (a >= 0) l[j] = q[5*a+j] + (linear ? slopes[5*a+j] : 0);
        if (b >= 0) r[j] = q[5*b+j] - (linear ? slopes[5*b+j] : 0);
      }
      if (a < 0) ghost(l,r,bc,axis);
      if (b < 0) ghost(r,l,bc,axis);
      gasFlux(l,r,axis,gamma,hllc,flux);
      for (let j = 0; j < 5; j++) {
        const change = inverse*flux[j];
        if (a >= 0) rhs[5*a+j] -= change;
        if (b >= 0) rhs[5*b+j] += change;
      }
    }
    for (let i = 0; i < n; i++) {
      if (blocked[i]) continue;
      const coord = Math.floor(i/stride)%size;
      const a = coord ? i-stride : periodic ? i+(size-1)*stride : -1;
      const b = coord+1 < size ? i+stride : periodic ? i-(size-1)*stride : -1;
      if (a < 0 || blocked[a]) face(-1,i,a < 0 ? lo : 'wall');
      if (b < 0 || blocked[b]) face(i,-1,b < 0 ? hi : 'wall');
      else face(i,b);
    }
  }

  // Two-stage strong stability preserving Runge–Kutta. Never floor a
  // conserved state. Retry the whole update with first-order HLLE instead.
  function advance(dt, fallback) {
    for (let pass = 0; pass < 2; pass++) {
      rhs.fill(0);
      for (const axis of axes) sweep(axis, order === 2 && !fallback, method === 'hllc' && !fallback);
      const dest = pass ? next : stage;
      for (let k = 0; k < dest.length; k++) {
        dest[k] = pass ? 0.5*(work[k]+stage[k]+dt*rhs[k]) : work[k]+dt*rhs[k];
      }
      const rate = primitiveFields(dest);
      if (!(dt*rate <= 0.6)) return false;
    }
    return true;
  }

  function step(seconds) {
    const end = finite(time+positive(seconds));
    if (end === time) throw new RangeError('Unresolvable Euler time');
    work.set(state);
    let t = time, count = 0, limited = 0, rejected = 0;
    while (t < end) {
      let dt = Math.min(end-t, cap, cfl/positive(primitiveFields(work)));
      let fallback = false;
      for (;;) {
        if (!(t+dt > t) || count+rejected >= 100000) throw new RangeError('Unresolvable Euler step');
        if (advance(dt, fallback)) break;
        rejected++;
        if (fallback) dt /= 2;
        fallback = true;
        positive(primitiveFields(work));
      }
      if (fallback) limited++;
      [work,next] = [next,work];
      t += dt;
      count++;
    }
    [state,work] = [work,state];
    time = end;
    substeps = count;
    fallbackSteps = limited;
    retries = rejected;
  }

  function snapshot() {
    positive(primitiveFields(state));
    const col = j => Float64Array.from({ length: n }, (_,i) => q[5*i+j]);
    const momentum = new Array(dimensions).fill(0), energy = new Float64Array(n);
    let mass = 0, totalEnergy = 0, maxMach = 0;
    for (let i = 0; i < n; i++) {
      if (blocked[i]) continue;
      const k = 5*i;
      mass += state[k]*volume;
      energy[i] = state[k+4];
      totalEnergy += energy[i]*volume;
      for (let a = 0; a < dimensions; a++) momentum[a] += state[k+a+1]*volume;
      const speed = Math.hypot(q[k+1],q[k+2],q[k+3]);
      maxMach = Math.max(maxMach,speed/Math.sqrt(gamma*q[k+4]/q[k]));
    }
    return { nx, ny, nz, dx, dy, dz, time, substeps, fallbackSteps, retries, solid: blocked.slice(),
      density: col(0), u: col(1), v: col(2), w: col(3), pressure: col(4), energy,
      mass: finite(mass), momentum: momentum.map(finite), totalEnergy: finite(totalEnergy), maxMach: finite(maxMach) };
  }
  return { step, snapshot };
}
