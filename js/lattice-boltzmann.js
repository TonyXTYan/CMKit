// Isothermal D2Q9 lattice Boltzmann. Δx = Δt = 1, c_s² = 1/3.
// Directions are rest, E, N, W, S, NE, NW, SW, SE. Positive y is up.
import { finite, positive, integer } from './fluid-values.js';
import { grid2D } from './fluid-grid.js';
import { obstacleLink, correctReflection } from './lattice-walls.js';

const cx = [0,1,0,-1,0,1,-1,-1,1], cy = [0,0,1,0,-1,1,1,-1,-1];
const weight = [4/9,1/9,1/9,1/9,1/9,1/36,1/36,1/36,1/36];
const opposite = [0,3,4,1,2,7,8,5,6];
export { cx, cy, opposite, weight };

function vector(x) {
  if (x?.length !== 2 || !(Math.hypot(finite(x[0]),finite(x[1])) < 0.3)) {
    throw new RangeError('Invalid lattice vector');
  }
  return [x[0],x[1]];
}

// The GPU stores f/(initial density) - weight in direction-major order.
// In this representation small changes near equilibrium retain precision.
export function prepareLattice2D({ nx, ny, periodic = [true,false], density = 1,
  velocity, solid = () => false, relaxationTime = 0.8, collision = 'trt',
  acceleration = [0,0], inletSpeed, obstacleBoundary = 'halfway' }, shifted = false) {
  const { n, cell, px, py } = grid2D({ nx, ny, periodic });
  const [ax,ay] = vector(acceleration);
  const open = inletSpeed !== undefined;
  if (open && (px || !py || ax || ay || positive(inletSpeed) >= 0.3)) {
    throw new RangeError('An inlet requires open x ends, periodic y and no body force');
  }
  if (typeof solid !== 'function' || (velocity !== undefined && typeof velocity !== 'function') ||
      !['halfway','interpolated'].includes(obstacleBoundary) ||
      (collision !== 'trt' && collision !== 'bgk') || finite(relaxationTime) <= 0.5) {
    throw new RangeError('Invalid lattice parameters');
  }
  positive(density);
  const nu = positive((relaxationTime-0.5)/3);
  const even = 1/relaxationTime;
  // Halfway bounce-back with (τ+ − 1/2)(τ− − 1/2) = 3/16.
  const odd = collision === 'trt' ? 1/(0.5 + 3/(16*(relaxationTime-0.5))) : even;
  const blocked = new Uint8Array(n), cells = new Int32Array(n);
  const to = new Int32Array(9*n);
  const f = shifted ? new Float32Array(9*n) : new Float64Array(9*n);
  const base = shifted ? 0 : 1, scale = shifted ? 1 : density;
  let count = 0;
  for (let k = 0; k < n; k++) {
    const i = k%nx, j = (k-i)/nx;
    const mask = solid(i+0.5, j+0.5);
    if (typeof mask !== 'boolean' || (open && mask && (i < 2 || i >= nx-2))) {
      throw new RangeError('Invalid solid mask or blocked inlet/outlet');
    }
    blocked[k] = +mask;
    if (mask) continue;
    cells[count++] = 9*k;
    const [u,v] = velocity ? vector(velocity(i+0.5,j+0.5)) : [inletSpeed ?? 0,0];
    for (let a = 0; a < 9; a++) {
      const s = cx[a]*u + cy[a]*v;
      // Half-force shift so the macroscopic initial velocity is (u,v).
      f[shifted ? k+a*n : 9*k+a] = finite(weight[a]*scale*(base + 3*s + 4.5*s*s - 1.5*(u*u+v*v) -
        1.5*(cx[a]*ax + cy[a]*ay)));
    }
  }
  if (!count) throw new RangeError('No lattice fluid sites');

  // Precompute push streaming. A negative link except −1 bounces off an
  // obstacle and contributes to its momentum exchange. −1 leaves the box.
  const cuts = [];
  for (let m = 0; m < count; m++) {
    const q = cells[m], i = q/9%nx, j = (q/9-i)/nx;
    for (let a = 1; a < 9; a++) {
      const k = cell(i+cx[a], j+cy[a]), bounce = q+opposite[a];
      to[q+a] = k < 0 ? (open ? -1 : bounce) : blocked[k] ? -2-bounce : 9*k+a;
    }
    if (obstacleBoundary === 'interpolated') for (let a = 1; a < 9; a++) {
      const x = cx[a], y = cy[a], b = opposite[a];
      // Fall back to halfway when there is no fluid site behind this one.
      if (to[q+a] >= -1 || to[q+b] < 0 || cell(i-x,j-y) < 0) continue;
      const cut = obstacleLink(solid,[i+0.5,j+0.5],[x,y],[nx,ny],q,q+b,q+a,to[q+b]);
      if (cut) cuts.push({ ...cut, x, y });
    }
  }

  return { nx, ny, n, ax, ay, density, open, inletSpeed, nu, even, odd, count, cells, blocked, f, to, cuts };
}

/** Low-Mach 2D flow in lattice units. See docs/lattice-boltzmann.md. */
export function createLatticeBoltzmann2D(options) {
  const { nx, ny, n, ax, ay, open, inletSpeed, nu, even, odd, count, cells,
    blocked, f: initial, to, cuts } = prepareLattice2D(options);
  let f = initial, next = new Float64Array(9*n), time = 0, fx = 0, fy = 0;

  function ends() {
    for (let j = 0; j < ny; j++) {
      const q = j*nx*9, r = q+(nx-1)*9;
      // Zou–He reconstruction on the left. Prescribe (inletSpeed,0).
      const rho = (next[q]+next[q+2]+next[q+4]+2*(next[q+3]+next[q+6]+next[q+7]))/(1-inletSpeed);
      const p = rho*inletSpeed, shear = (next[q+4]-next[q+2])/2;
      next[q+1] = next[q+3] + 2*p/3;
      next[q+5] = next[q+7] + p/6 + shear;
      next[q+8] = next[q+6] + p/6 - shear;
      // Zero streamwise difference on the three incoming populations.
      next[r+3] = next[r-9+3];
      next[r+6] = next[r-9+6];
      next[r+7] = next[r-9+7];
    }
  }

  // Pair each link with its opposite. Relax their symmetric and antisymmetric
  // parts separately and split the Guo forcing term in the same way.
  function tick() {
    let forceX = 0, forceY = 0;
    for (let m = 0; m < count; m++) {
      const q = cells[m];
      const rho = f[q]+f[q+1]+f[q+2]+f[q+3]+f[q+4]+f[q+5]+f[q+6]+f[q+7]+f[q+8];
      const u = (f[q+1]-f[q+3]+f[q+5]-f[q+6]-f[q+7]+f[q+8])/rho + ax/2;
      const v = (f[q+2]-f[q+4]+f[q+5]+f[q+6]-f[q+7]-f[q+8])/rho + ay/2;
      const speed2 = u*u+v*v;
      if (!(rho > 0 && speed2 < 0.09)) throw new RangeError('Lattice outside its low-speed regime');
      const base = 1-1.5*speed2, work = 3*(u*ax+v*ay);
      next[q] = f[q] + (4/9*rho*base - f[q])*even - (1-even/2)*4/9*rho*work;
      for (let pair = 0; pair < 4; pair++) {
        const a = pair < 2 ? pair+1 : pair+3, b = a+2;
        const x = cx[a], y = cy[a], s = x*u+y*v, g = x*ax+y*ay;
        const w = rho*weight[a];
        const plus = (f[q+a]+f[q+b])/2, minus = (f[q+a]-f[q+b])/2;
        const e = plus + even*(w*(base+4.5*s*s)-plus) + (1-even/2)*w*(9*s*g-work);
        const o = minus + odd*(w*3*s-minus) + (1-odd/2)*w*3*g;
        const right = to[q+a], left = to[q+b];
        if (right >= 0) next[right] = e+o;
        else if (right < -1) {
          next[-2-right] = e+o;
          forceX += 2*(e+o)*x;
          forceY += 2*(e+o)*y;
        }
        if (left >= 0) next[left] = e-o;
        else if (left < -1) {
          next[-2-left] = e-o;
          forceX -= 2*(e-o)*x;
          forceY -= 2*(e-o)*y;
        }
      }
    }
    for (const cut of cuts) {
      const change = correctReflection(next,cut);
      forceX += change*cut.x;
      forceY += change*cut.y;
    }
    if (open) ends();
    fx = finite(forceX);
    fy = finite(forceY);
    [f,next] = [next,f];
    time++;
  }

  function step(ticks = 1) {
    integer(ticks,0);
    for (let i = 0; i < ticks; i++) tick();
    return { time, obstacleForce: [fx,fy] };
  }

  function snapshot() {
    const density = new Float64Array(n), pressure = density.slice(), u = density.slice(), v = density.slice();
    let mass = 0, x = 0, y = 0, max2 = 0;
    for (let m = 0; m < count; m++) {
      const q = cells[m], k = q/9;
      for (let i = 0; i < 9; i++) {
        density[k] += f[q+i];
        u[k] += f[q+i]*cx[i];
        v[k] += f[q+i]*cy[i];
      }
      pressure[k] = positive(density[k])/3;
      u[k] = finite(u[k]/density[k] + ax/2);
      v[k] = finite(v[k]/density[k] + ay/2);
      mass += density[k];
      x += density[k]*u[k];
      y += density[k]*v[k];
      max2 = Math.max(max2, u[k]**2 + v[k]**2);
    }
    return { time, nx, ny, density, pressure, u, v, solid: blocked.slice(), mass,
      kinematicViscosity: nu, maxMach: Math.sqrt(3*max2), momentum: [x,y], obstacleForce: [fx,fy] };
  }
  return { step, snapshot };
}
