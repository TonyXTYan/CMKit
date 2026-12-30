// D3Q19 lattice Boltzmann in lattice units, Δx = Δt = 1. Each direction
// occupies a contiguous block of cells, x fastest. See docs/lattice3d.md.
import { finite, positive, integer, nonnegative } from './fluid-values.js';
import { obstacleLink, correctReflection } from './lattice-walls.js';

// Consecutive nonzero vectors form opposite pairs.
export const directions = [
  [0,0,0], [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1],
  [1,1,0], [-1,-1,0], [1,-1,0], [-1,1,0],
  [1,0,1], [-1,0,-1], [1,0,-1], [-1,0,1],
  [0,1,1], [0,-1,-1], [0,1,-1], [0,-1,1],
];
const cx = Int8Array.from(directions, d => d[0]);
const cy = Int8Array.from(directions, d => d[1]);
const cz = Int8Array.from(directions, d => d[2]);
export const weights = Float64Array.from(directions, (_,i) => i === 0 ? 1/3 : i < 7 ? 1/18 : 1/36);

function vector(v) {
  if (v?.length !== 3 || !(Math.hypot(finite(v[0]),finite(v[1]),finite(v[2])) < 0.3)) {
    throw new RangeError('Invalid 3D lattice vector');
  }
  return [v[0],v[1],v[2]];
}

function neighbour(i, n, wrap) {
  if (i >= 0 && i < n) return i;
  return wrap ? (i+n)%n : -1;
}

// Store full destinations on the CPU. The GPU only needs a reflection
// bit per direction and computes the wrapped offsets in the shader.
// For a fluid site every destination has exactly one writer, including
// the links reflected from solids or exterior walls.
export function prepareLattice3D({ nx, ny, nz, density = 1, velocity = () => [0,0,0],
  solid = () => false, periodic = [true,true,true], relaxationTime = 0.8,
  acceleration = [0,0,0], smagorinsky = 0, obstacleBoundary = 'halfway' }, ArrayType = Float64Array) {
  const n = integer(nx,3)*integer(ny,3)*integer(nz,3);
  if (n > 2**21 || finite(relaxationTime) <= 0.5 || nonnegative(smagorinsky) > 1 ||
      !['halfway','interpolated'].includes(obstacleBoundary) ||
      !Array.isArray(periodic) || periodic.length !== 3 || !Array.from(periodic).every(x => typeof x === 'boolean') ||
      typeof velocity !== 'function' || typeof solid !== 'function') throw new RangeError('Invalid 3D lattice');
  positive(density);
  // Store deviations from the uniform background in single precision.
  // This avoids subtracting order-one values to recover small fluxes.
  const compact = ArrayType === Float32Array;
  const background = compact ? positive(Math.fround(density)) : 0;
  const [ax,ay,az] = vector(acceleration);
  const blocked = new Uint8Array(n), links = new Uint32Array(compact ? n : 19*n);
  const f = new ArrayType(19*n);
  for (let k = 0; k < n; k++) {
    const x = k%nx+0.5, y = Math.floor(k/nx)%ny+0.5, z = Math.floor(k/(nx*ny))+0.5;
    const mask = solid(x,y,z);
    if (typeof mask !== 'boolean') throw new RangeError('Expected a Boolean 3D mask');
    if (mask) {
      blocked[k] = 1;
      links[k] = 0xffffffff;
      continue;
    }
    const [u,v,w] = vector(velocity(x,y,z));
    const base = (density-background)/density - 1.5*(u*u+v*v+w*w);
    for (let a = 0; a < 19; a++) {
      const s = cx[a]*u+cy[a]*v+cz[a]*w, force = cx[a]*ax+cy[a]*ay+cz[a]*az;
      const p = k+a*n;
      f[p] = weights[a]*density*(base+3*s+4.5*s*s-1.5*force);
      finite(f[p]);
    }
    positive(f[k]+background/3);
  }
  if (blocked.every(Boolean)) throw new RangeError('Empty fluid lattice');
  const cuts = [], destinations = new Uint32Array(19);
  for (let k = 0; k < n; k++) {
    if (blocked[k]) continue;
    const x = k%nx, y = Math.floor(k/nx)%ny, z = Math.floor(k/(nx*ny));
    if (!compact) links[k] = k;
    for (let a = 1; a < 19; a++) {
      const i = neighbour(x+cx[a],nx,periodic[0]);
      const j = neighbour(y+cy[a],ny,periodic[1]);
      const l = neighbour(z+cz[a],nz,periodic[2]);
      const site = i + nx*(j + ny*l);
      const opposite = a%2 ? a+1 : a-1;
      const reflect = i < 0 || j < 0 || l < 0 || blocked[site];
      destinations[a] = reflect ? k+opposite*n : site+a*n;
      if (!compact) links[k+a*n] = destinations[a];
      else if (reflect) links[k] |= 1 << a;
    }
    if (obstacleBoundary === 'interpolated') for (let a = 1; a < 19; a++) {
      const b = a%2 ? a+1 : a-1;
      if (destinations[a] !== k+b*n || destinations[b] === k+a*n) continue;
      // Only interpolate mask intersections, never the exterior walls.
      if (neighbour(x+cx[a],nx,periodic[0]) < 0 || neighbour(y+cy[a],ny,periodic[1]) < 0 ||
          neighbour(z+cz[a],nz,periodic[2]) < 0) continue;
      const cut = obstacleLink(solid,[x+0.5,y+0.5,z+0.5],directions[a],[nx,ny,nz],
        k,k+b*n,k+a*n,destinations[b]);
      if (cut) cuts.push(cut);
    }
  }
  return { nx, ny, nz, n, ax, ay, az, background, tau: relaxationTime, cs: smagorinsky, blocked, links, f, cuts };
}

// Read a site once. The deviatoric non-equilibrium stress determines the
// strain magnitude implicitly because the local relaxation time includes
// the eddy viscosity. Solve the resulting quadratic for the positive root.
function moments(f, k, { n, ax, ay, az, background, tau, cs }, out) {
  let rho = f[k]+background, u = 0, v = 0, w = 0;
  let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
  // Opposite links contribute their sum to the even moments and their
  // difference to momentum. Handle the rest population just once above.
  for (let a = 1; a < 19; a += 2) {
    const i = k+a*n, sum = f[i]+f[i+n], diff = f[i]-f[i+n];
    const x = cx[a], y = cy[a], z = cz[a];
    rho += sum;
    u += diff*x;
    v += diff*y;
    w += diff*z;
    if (cs) {
      xx += sum*x*x; yy += sum*y*y; zz += sum*z*z;
      xy += sum*x*y; yz += sum*y*z; zx += sum*z*x;
    }
  }
  u = u/rho + ax/2;
  v = v/rho + ay/2;
  w = w/rho + az/2;
  if (!(rho > 0 && Number.isFinite(rho) && u*u+v*v+w*w < 0.09)) {
    throw new RangeError('3D lattice outside its low-speed regime');
  }
  out[0] = rho;
  out[1] = u; out[2] = v; out[3] = w;
  if (!cs) { out[4] = tau; return; }
  // The isotropic equilibrium term ρI/3 vanishes when removing the trace.
  xx += rho*u*(ax-u); yy += rho*v*(ay-v); zz += rho*w*(az-w);
  xy += rho*(0.5*(u*ay+v*ax)-u*v);
  yz += rho*(0.5*(v*az+w*ay)-v*w);
  zx += rho*(0.5*(w*ax+u*az)-w*u);
  const mean = (xx+yy+zz)/3;
  xx -= mean; yy -= mean; zz -= mean;
  const stress = Math.sqrt(2*(xx*xx+yy*yy+zz*zz+2*(xy*xy+yz*yz+zx*zx)));
  out[4] = finite(0.5*(tau + Math.sqrt(tau*tau + 18*cs*cs*stress/rho)));
}

// Device readback contains shifted density, three momentum components
// and, only for the Smagorinsky model, the stress norm divided by density.
// Restore the background and evaluate the viscosity in double precision.
function unpack(f, k, { n, ax, ay, az, background, tau, cs }, out) {
  const rho = positive(f[k]+background);
  out[0] = rho;
  out[1] = f[k+n]/rho + ax/2;
  out[2] = f[k+2*n]/rho + ay/2;
  out[3] = f[k+3*n]/rho + az/2;
  if (!(out[1]**2 + out[2]**2 + out[3]**2 < 0.09)) {
    throw new RangeError('3D lattice outside its low-speed regime');
  }
  out[4] = cs ? finite(0.5*(tau+Math.sqrt(tau*tau+18*cs*cs*f[k+4*n]))) : tau;
}

export function latticeSnapshot(grid, f, time, compact = false) {
  const { nx, ny, nz, n, tau, blocked } = grid;
  const field = () => new Float64Array(n);
  const density = field(), u = field(), v = field(), w = field(), pressure = field(), eddyViscosity = field();
  const m = new Float64Array(5), momentum = [0,0,0];
  let mass = 0, kineticEnergy = 0, max2 = 0;
  for (let k = 0; k < n; k++) {
    if (blocked[k]) continue;
    if (compact) unpack(f,k,grid,m);
    else moments(f,k,grid,m);
    density[k] = m[0];
    pressure[k] = m[0]/3;
    u[k] = m[1]; v[k] = m[2]; w[k] = m[3];
    eddyViscosity[k] = (m[4]-tau)/3;
    const speed2 = m[1]*m[1]+m[2]*m[2]+m[3]*m[3];
    max2 = Math.max(max2,speed2);
    mass += m[0];
    kineticEnergy += 0.5*m[0]*speed2;
    for (let i = 0; i < 3; i++) momentum[i] += m[0]*m[i+1];
  }
  return { time, nx, ny, nz, density, u, v, w, pressure, solid: blocked.slice(),
    mass: positive(mass), momentum: momentum.map(finite), kineticEnergy: finite(kineticEnergy),
    kinematicViscosity: (tau-0.5)/3, eddyViscosity, maxMach: Math.sqrt(3*max2) };
}

/** Synchronous D3Q19 reference. No GPU or browser required. */
export function createLatticeBoltzmann3D(options) {
  const grid = prepareLattice3D(options);
  const { n, links, ax, ay, az, blocked } = grid;
  let f = grid.f, next = new Float64Array(f.length), time = 0;
  const m = new Float64Array(5);

  function step(ticks = 1) {
    integer(ticks,0);
    for (let t = 0; t < ticks; t++) {
      for (let k = 0; k < n; k++) {
        if (blocked[k]) continue;
        moments(f,k,grid,m);
        const rho = m[0], u = m[1], v = m[2], w = m[3], omega = 1/m[4];
        const base = 1-1.5*(u*u+v*v+w*w), work = 3*(u*ax+v*ay+w*az);
        const even = omega*base-(1-omega/2)*work;
        next[k] = (1-omega)*f[k]+rho*weights[0]*even;
        for (let a = 1; a < 19; a += 2) {
          const s = cx[a]*u+cy[a]*v+cz[a]*w;
          const force = cx[a]*ax+cy[a]*ay+cz[a]*az;
          const plus = even + 4.5*omega*s*s + 9*(1-omega/2)*s*force;
          const minus = 3*(omega*s + (1-omega/2)*force);
          const i = k+a*n, weight = rho*weights[a];
          next[links[i]] = (1-omega)*f[i]+weight*(plus+minus);
          next[links[i+n]] = (1-omega)*f[i+n]+weight*(plus-minus);
        }
      }
      for (const cut of grid.cuts) correctReflection(next,cut);
      [f,next] = [next,f];
      time++;
    }
  }

  return { step, snapshot: () => latticeSnapshot(grid,f,time) };
}
