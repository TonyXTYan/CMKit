// Depth-averaged Saint-Venant equations on a Cartesian mesh. The two
// horizontal coordinates are x and y. Both depth and bed elevation are in m.
import { finite, positive, nonnegative } from './fluid-values.js';
import { grid2D } from './fluid-grid.js';

function fields(n) {
  return { h: new Float64Array(n), qx: new Float64Array(n), qy: new Float64Array(n) };
}

function copy(out, src) {
  out.h.set(src.h);
  out.qx.set(src.qx);
  out.qy.set(src.qy);
}

// Half the minmod slope. Suppress reconstruction at dry and reflecting
// neighbours. Limit the free-surface slope so edge depths stay non-negative.
function halfSlope(a, b) {
  return a*b <= 0 ? 0 : 0.5 * (Math.abs(a) < Math.abs(b) ? a : b);
}

function fluxes(grid, bed, g, dry, secondOrder) {
  const { nx, ny, dx, dy, n, cell } = grid;
  const u = new Float64Array(n), v = new Float64Array(n);
  const ds = new Float64Array(n), du = new Float64Array(n), dv = new Float64Array(n);
  const rhs = fields(n);

  function sweep({ h }, horizontal) {
    const a = horizontal ? u : v, b = horizontal ? v : u;
    const normal = horizontal ? rhs.qx : rhs.qy;
    const tangent = horizontal ? rhs.qy : rhs.qx;
    const inverse = horizontal ? 1/dx : 1/dy;
    const di = horizontal ? 1 : 0, dj = 1-di;
    if (secondOrder) for (let k = 0; k < n; k++) {
      const i = k % nx, j = (k-i)/nx;
      const l = cell(i-di,j-dj), r = cell(i+di,j+dj);
      if (l < 0 || r < 0 || h[l] <= dry || h[k] <= dry || h[r] <= dry) {
        ds[k] = du[k] = dv[k] = 0;
        continue;
      }
      const z = h[k]+bed[k];
      const slope = halfSlope(z-(h[l]+bed[l]), h[r]+bed[r]-z);
      ds[k] = Math.max(-h[k], Math.min(h[k], slope));
      du[k] = halfSlope(a[k]-a[l], a[r]-a[k]);
      dv[k] = halfSlope(b[k]-b[l], b[r]-b[k]);
    }

    // One oriented flux per face, assembled with opposite signs. Lift
    // both states to the higher bed before solving the Riemann problem.
    function face(left, right) {
      const l = left < 0 ? right : left, r = right < 0 ? left : right;
      const hl = h[l]+ds[l], hr = h[r]-ds[r];
      const dl = Math.max(0, hl - Math.max(0, bed[r]-bed[l]));
      const dr = Math.max(0, hr - Math.max(0, bed[l]-bed[r]));
      let al = dl > dry ? a[l]+du[l] : 0, ar = dr > dry ? a[r]-du[r] : 0;
      if (left < 0) al = -ar;
      if (right < 0) ar = -al;
      const bl = b[l]+dv[l], br = b[r]-dv[r];
      const cl = Math.sqrt(g*dl), cr = Math.sqrt(g*dr);
      // Include the leading speed u ± 2c of a rarefaction into a dry bed.
      const sl = Math.min(0, al-cl, ar-(dl <= dry ? 2*cr : cr));
      const sr = Math.max(0, ar+cr, al+(dr <= dry ? 2*cl : cl));
      const jump = sr-sl;
      const wl = jump ? sr/jump : 0, wr = jump ? -sl/jump : 0;
      const diff = sl*wl;
      const ml = dl*al, mr = dr*ar;
      const fh = wl*ml + wr*mr + diff*(dr-dl);
      const fn = wl*(ml*al + 0.5*g*dl*dl) + wr*(mr*ar + 0.5*g*dr*dr) + diff*(mr-ml);
      const ft = wl*ml*bl + wr*mr*br + diff*(dr*br-dl*bl);
      // Hydrostatic source on each side. At rest the cell sees the same
      // ½ g h² on both sides, including along a shoreline.
      if (left >= 0) {
        rhs.h[l] -= inverse*fh;
        normal[l] -= inverse*(fn + 0.5*g*(hl*hl - dl*dl));
        tangent[l] -= inverse*ft;
      }
      if (right >= 0) {
        rhs.h[r] += inverse*fh;
        normal[r] += inverse*(fn + 0.5*g*(hr*hr - dr*dr));
        tangent[r] += inverse*ft;
      }
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j*nx+i;
      const l = cell(i-di,j-dj);
      if (l < 0) face(-1,k);
      face(k, cell(i+di,j+dj));
    }
  }

  return state => {
    rhs.h.fill(0); rhs.qx.fill(0); rhs.qy.fill(0);
    for (let i = 0; i < n; i++) {
      u[i] = state.h[i] > dry ? state.qx[i]/state.h[i] : 0;
      v[i] = state.h[i] > dry ? state.qy[i]/state.h[i] : 0;
    }
    sweep(state,true);
    if (ny > 1) sweep(state,false);
    return rhs;
  };
}

/** 1D or 2D shallow water with hydrostatic reconstruction, HLL fluxes
 * and optional Manning friction. See docs/shallow-water.md. */
export function createShallowWater(options) {
  const grid = grid2D({ ny: 1, ...options }, 1);
  const { nx, ny, n, dx, dy } = grid;
  const { gravity: g = 9.81, depth, velocity = () => [0,0], bed = () => 0,
    manning = 0, dryTolerance: dry = 1e-9, order = 2, maxStep } = options;
  if (typeof depth !== 'function' || typeof velocity !== 'function' ||
      typeof bed !== 'function' || (order !== 1 && order !== 2)) {
    throw new RangeError('Invalid shallow-water input');
  }
  positive(g);
  positive(dry);
  nonnegative(manning);
  const cap = maxStep === undefined ? Infinity : positive(maxStep);
  const elevation = new Float64Array(n);
  let state = fields(n), work = fields(n), time = 0, substeps = 0;
  const trial = fields(n), stage = fields(n);
  for (let k = 0; k < n; k++) {
    const x = (k%nx+0.5)*dx, y = (Math.floor(k/nx)+0.5)*dy;
    const h = state.h[k] = nonnegative(depth(x,y));
    elevation[k] = finite(bed(x,y));
    finite(elevation[k]+h);
    const speed = velocity(x,y);
    if (speed?.length !== 2 || !Number.isFinite(speed[0]) || !Number.isFinite(speed[1]) ||
        (h <= dry && (speed[0] || speed[1]))) throw new RangeError('Invalid shallow-water velocity');
    state.qx[k] = finite(h*speed[0]);
    state.qy[k] = finite(h*speed[1]);
  }
  const derivative = fluxes(grid,elevation,g,dry,order === 2);

  function rate({ h, qx, qy }) {
    let x = 0, y = 0;
    for (let k = 0; k < n; k++) {
      const c = 2*Math.sqrt(g*h[k]), inv = h[k] > dry ? 1/h[k] : 0;
      x = Math.max(x, Math.abs(qx[k])*inv + c);
      y = Math.max(y, Math.abs(qy[k])*inv + c);
    }
    return finite(x/dx + (ny === 1 ? 0 : y/dy));
  }

  function friction({ h, qx, qy }, dt) {
    if (!manning) return;
    for (let i = 0; i < n; i++) if (h[i] > dry) {
      const f = 1 + dt*g*manning*manning*Math.hypot(qx[i],qy[i]) / h[i] ** (7/3);
      qx[i] /= f;
      qy[i] /= f;
    }
  }

  function euler(out, src, dt, average) {
    const f = derivative(src);
    for (let k = 0; k < n; k++) {
      const h = finite(src.h[k] + dt*f.h[k]);
      if (h < 0) return false;
      const a = src.qx[k] + dt*f.qx[k], b = src.qy[k] + dt*f.qy[k];
      out.h[k] = average ? (trial.h[k]+h)/2 : h;
      out.qx[k] = out.h[k] <= dry ? 0 : finite(average ? (trial.qx[k]+a)/2 : a);
      out.qy[k] = out.h[k] <= dry ? 0 : finite(average ? (trial.qy[k]+b)/2 : b);
    }
    return true;
  }

  function step(seconds) {
    const end = finite(time + positive(seconds));
    if (end === time) throw new RangeError('Unresolvable shallow-water time');
    let t = time, count = 0, attempts = 0;
    copy(work,state);
    while (t < end) {
      let dt = Math.min(end-t, cap, 0.4/rate(work));
      for (;;) {
        if (!(t+dt > t) || ++attempts > 100000) throw new RangeError('Unresolvable shallow-water step');
        copy(trial,work);
        friction(trial,dt/2);
        if (euler(stage,trial,dt,false) && dt*rate(stage) <= 0.5 &&
            euler(stage,stage,dt,true)) break;
        dt /= 2;
      }
      friction(stage,dt/2);
      copy(work,stage);
      t += dt;
      count++;
    }
    [state,work] = [work,state];
    time = end;
    substeps = count;
  }

  function snapshot() {
    const { h, qx, qy } = state;
    const u = new Float64Array(n), v = new Float64Array(n);
    let volume = 0, energy = 0, maxFroude = 0, x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      volume += h[i];
      x += qx[i]; y += qy[i];
      if (h[i] > dry) {
        u[i] = qx[i]/h[i]; v[i] = qy[i]/h[i];
        maxFroude = Math.max(maxFroude, Math.hypot(u[i],v[i])/Math.sqrt(g*h[i]));
      }
      energy += (qx[i]*u[i] + qy[i]*v[i])/2 + g*h[i]*(elevation[i]+h[i]/2);
    }
    return { nx, ny, dx, dy, time, substeps, depth: h.slice(), bed: elevation.slice(), u, v,
      volume: finite(volume*dx*dy), momentum: [finite(x*dx*dy),finite(y*dx*dy)],
      energy: finite(energy*dx*dy), maxFroude: finite(maxFroude) };
  }
  return { step, snapshot };
}
