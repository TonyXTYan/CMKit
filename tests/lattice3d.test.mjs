import test from 'node:test';
import assert from 'node:assert/strict';
import { createLatticeBoltzmann3D, createWebGPULattice3D, pipeFlow } from '@tonyxtyan/cmkit/fluids';
import { createLatticeBoltzmann3D as fromRoot } from '@tonyxtyan/cmkit';
import { prepareLattice3D } from '../js/lattice3d.js';

const near = (x,y,tol = 1e-11) => assert.ok(Math.abs(x-y) <= tol, `${x} differs from ${y}`);
const dims = { nx: 7, ny: 5, nz: 6 };

test('each D3Q19 streaming destination has exactly one writer at walls and seams', () => {
  for (const periodic of [[true,true,true],[true,false,false],[false,false,false]]) {
    const { blocked, n, links } = prepareLattice3D({ ...dims, periodic,
      solid: (x,y,z) => (x-4)**2+(y-3)**2+(z-4)**2 < 4 });
    const visits = new Uint8Array(links.length);
    for (let k = 0; k < links.length; k++) if (!blocked[k%n]) visits[links[k]]++;
    for (let k = 0; k < visits.length; k++) assert.equal(visits[k], 1-blocked[k%n]);
  }
});

test('one routing word per GPU site preserves reflections and curved-wall indices', () => {
  for (let mask = 0; mask < 8; mask++) {
    const options = { ...dims, periodic: [1,2,4].map(bit => Boolean(mask & bit)),
      solid: (x,y,z) => Math.hypot(Math.min(x,7-x),y-2.4,z-3) < 1.72, obstacleBoundary: 'interpolated' };
    const { links, blocked, cuts, n } = prepareLattice3D(options);
    const gpu = prepareLattice3D(options,Float32Array);
    assert.equal(gpu.links.byteLength,4*n);
    assert.equal(gpu.f.byteLength,76*n);
    assert.deepEqual(gpu.cuts,cuts);
    assert.ok(cuts.length > 0);
    for (let k = 0; k < n; k++) {
      let reflected = 0;
      for (let a = 1; a < 19; a++) {
        const opposite = a%2 ? a+1 : a-1;
        if (links[k+a*n] === k+opposite*n) reflected |= 1 << a;
      }
      assert.equal(gpu.links[k],blocked[k] ? 0xffffffff : reflected);
    }
  }
});

test('curved D3Q19 corrections group by site and never read another corrected population', () => {
  const { nx,ny,nz } = dims;
  const solid = (x,y,z) => {
    assert.ok(x >= 0 && x < nx && y >= 0 && y < ny && z >= 0 && z < nz);
    return Math.hypot(Math.min(x,nx-x),Math.min(y,ny-y),Math.min(z,nz-z)) < 1.8;
  };
  const { cuts,n } = prepareLattice3D({ ...dims, solid, obstacleBoundary: 'interpolated' });
  const destinations = new Set(cuts.map(cut => cut.dest));
  assert.ok(destinations.size === cuts.length && cuts.length > 0);
  let previous = -1;
  for (const { site,dest,other,weight } of cuts) {
    assert.ok(site >= previous && site < n && dest%n === site);
    assert.ok(other >= n && !destinations.has(other));
    assert.ok(weight > 0 && weight < 1);
    previous = site;
  }
});

test('interpolated pipe walls retain the axial profile and mass at low resolution', () => {
  const nx = 10, radius = 4, r = (x,y) => Math.hypot(x-5,y-5);
  function run(speed) {
    const viscosity = 0.1, gradient = -4*viscosity*speed/radius**2;
    const axial = (x,y) => pipeFlow(r(x,y),{ radius, viscosity, gradient }).velocity;
    const sim = createLatticeBoltzmann3D({ nx, ny: nx, nz: 3, periodic: [false,false,true],
      obstacleBoundary: 'interpolated', solid: (x,y) => r(x,y) > radius,
      velocity: (x,y) => [0,0,axial(x,y)], acceleration: [0,0,-gradient] });
    const initial = sim.snapshot();
    sim.step(3*8**2);
    const end = sim.snapshot();
    let sum = 0, reference = 0, transverse = 0;
    end.w.forEach((value,k) => {
      sum += (value-initial.w[k])**2;
      reference += initial.w[k]**2;
      transverse = Math.max(transverse,Math.hypot(end.u[k],end.v[k]));
      near(end.u[k],-end.u[k+nx-1-2*(k%nx)]);
    });
    assert.ok(Math.sqrt(sum/reference) < 0.012);
    near(initial.mass,end.mass,1e-9);
    near(end.momentum[0],0);
    near(end.momentum[1],0);
    return transverse;
  }
  // Transverse lattice artefacts are small and second order in speed.
  // The exact axisymmetric solution has no cross-flow.
  const fast = run(0.04), slow = run(0.02);
  assert.ok(fast < 2e-5 && slow <= 0.26*fast);
});

test('3D lattice recovers the uniform acceleration and the isothermal pressure', () => {
  const acceleration = [1e-5,-5e-5,2e-5], velocity = [0.02,0.01,-0.01];
  const sim = fromRoot({ ...dims, density: 1.4, velocity: () => velocity, acceleration });
  sim.step(40);
  const { mass,momentum,pressure,time,kinematicViscosity } = sim.snapshot();
  near(mass,1.4*dims.nx*dims.ny*dims.nz,1e-10);
  near(kinematicViscosity,0.1);
  pressure.forEach(p => near(p,1.4/3));
  momentum.forEach((p,i) => near(p/mass,velocity[i]+time*acceleration[i]));
});

test('a divergence-free diagonal shear wave decays at ν times squared wavenumber', () => {
  let previous = Infinity;
  for (const n of [8,12,16,24]) {
    const k = 2*Math.PI/n;
    const sim = createLatticeBoltzmann3D({ nx: n, ny: n, nz: n,
      velocity: (x,y,z) => {
        const u = 0.02*Math.sin(k*(x+y+z));
        return [u,-u,0];
      } });
    const start = sim.snapshot();
    sim.step(n*n/16);
    const s = sim.snapshot();
    const amplitude = Math.exp(-3*k*k*s.kinematicViscosity*s.time);
    let error = 0;
    for (let i = 0; i < s.u.length; i++) {
      error = Math.max(error,Math.abs(s.u[i]-amplitude*start.u[i]),
        Math.abs(s.v[i]-amplitude*start.v[i]),Math.abs(s.w[i]));
    }
    assert.ok(error < 0.11/n**2 && error < 0.65*previous);
    previous = error;
    near(s.mass/n**3,1,1e-12);
  }
});

test('local Smagorinsky viscosity satisfies the constitutive relation for streamed shear', () => {
  const cs = 0.17, tau = 0.7, a = 0.04;
  const sim = createLatticeBoltzmann3D({ ...dims, smagorinsky: cs, relaxationTime: tau,
    velocity: (x,y) => [a*(y-2.5),0,0] });
  sim.snapshot().eddyViscosity.forEach(q => near(q,0));
  sim.step();
  const state = sim.snapshot();
  const i = 2*dims.nx+3;
  // At the centre row all incident distributions streamed from equilibria
  // with speed 0 or ±a. Summing the four xy diagonals gives Πxy = −a/3.
  // The changes in Πxx, Πyy, Πzz before removing trace are a²(1/3,0,−1/6).
  const stress = Math.sqrt(2*(42*(a*a/18)**2+2*(a/3)**2));
  const eddy = state.eddyViscosity[i];
  near(state.density[i],1);
  near(state.u[i],0);
  near(eddy,cs*cs*3*stress/(2*(tau+3*eddy)));
  assert.ok(eddy > 0);
});

test('eddy viscosity increases dissipation in a three-dimensional Taylor–Green vortex', () => {
  const n = 12, k = 2*Math.PI/n;
  function run(smagorinsky) {
    const sim = createLatticeBoltzmann3D({ nx:n,ny:n,nz:n,smagorinsky,relaxationTime:0.56,
      velocity: (x,y,z) => [0.05*Math.sin(k*x)*Math.cos(k*y)*Math.cos(k*z),
        -0.05*Math.cos(k*x)*Math.sin(k*y)*Math.cos(k*z),0] });
    near(sim.snapshot().kineticEnergy,n**3*0.05**2/8);
    sim.step(50);
    const s = sim.snapshot();
    near(s.mass,n**3,1e-9);
    s.momentum.forEach(v => near(v,0,1e-10));
    assert.ok(s.eddyViscosity.every(x => x >= 0));
    return s.kineticEnergy;
  }
  const base = run(0), model = run(0.18);
  assert.ok(model > 0 && model < base && base < n**3*0.05**2/8);
});

test('a masked obstacle and closed walls preserve mass and do not create spontaneous flow', () => {
  const sim = createLatticeBoltzmann3D({ ...dims, periodic: [false,false,false],
    solid: (x,y,z) => x+y+z < 5 });
  const start = sim.snapshot();
  sim.snapshot().solid.fill(1);
  sim.step(25);
  const end = sim.snapshot();
  assert.deepEqual(end.solid,start.solid);
  near(end.mass,start.mass);
  near(end.maxMach,0);
});

test('invalid 3D options, timesteps, speed limits and missing WebGPU are explicit errors', async () => {
  for (const opt of [{ nx: 1 }, { velocity: () => [0,1] }, { velocity: () => [0,0,NaN] },
    { relaxationTime: 0.5 }, { density: 0 }, { smagorinsky: -1 }, { periodic: [false,true] },
    { solid: () => true }, { solid: () => 1 }, { obstacleBoundary: 'other' }]) {
    assert.throws(() => createLatticeBoltzmann3D({ ...dims, ...opt }),RangeError);
  }
  const sim = createLatticeBoltzmann3D({ ...dims, acceleration: [0,0.11,0] });
  assert.throws(() => sim.step(0.5),RangeError);
  assert.throws(() => sim.step(6),RangeError);
  await assert.rejects(createWebGPULattice3D(null,dims),TypeError);
});
