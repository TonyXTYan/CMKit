import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlow2D, taylorGreen2D, channelFlow } from '@tonyxtyan/cmkit/fluids';
import { createFlow2D as fromRoot } from '@tonyxtyan/cmkit';
import { grid2D, projection2D, field2D } from '../js/fluid-grid.js';

const near = (a, b, tolerance = 1e-11) => assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`);

test('closed tank builds the hydrostatic pressure gradient and stays still', () => {
  const sim = fromRoot({ nx: 8, ny: 12, height: 3, density: 1000, tolerance: 1e-12, acceleration: [0,-9.81] });
  sim.step(0.1);
  const { pressure, dy, nx, kineticEnergy, maxDivergence } = sim.snapshot();
  for (let k = 0; k < pressure.length; k++) {
    const y = (Math.floor(k/nx) + 0.5) * dy;
    near(pressure[k], 9810 * (1.5 - y), 1e-8);
  }
  near(kineticEnergy, 0);
  near(maxDivergence, 0);
});

test('MAC projection handles two sealed components, impermeable faces and no dye exchange', () => {
  const nx = 15, ny = 9, i = 7;
  const sim = createFlow2D({ nx, ny, width: 3, solid: x => Math.abs(x - 1.5) < 0.07,
    velocity: (x,y) => [Math.cos(x + y), Math.sin(x*y)],
    dye: (x,y) => x < 1.5 && y < 0.5 ? 1 : 0, diffusivity: 0.01,
    kinematicViscosity: 0.02, advection: 'upwind', tolerance: 1e-10 });
  const initial = sim.snapshot();
  assert.ok(initial.maxDivergence < 2e-10);
  sim.step(0.08);
  const { u, v, fluid, maxDivergence, dye, dyeMass, kineticEnergy } = sim.snapshot();
  for (let j = 0; j < ny; j++) {
    assert.equal(fluid[i+nx*j], 0);
    for (const x of [0,i,i+1,nx]) near(u[x + j*(nx+1)], 0);
    for (let x = i; x < nx; x++) near(dye[x + j*nx], 0);
    near(v[i + j*nx], 0);
  }
  assert.ok(kineticEnergy < initial.kineticEnergy);
  assert.ok(maxDivergence < 2e-10);
  near(dyeMass, initial.dyeMass);
});

test('uniform transport crosses both seams without losing dye or creating new extrema', () => {
  const sim = createFlow2D({ nx: 24, ny: 12, width: 2, periodic: [true,true],
    velocity: () => [1,0.5], dye: (x,y) => x > 1.6 && y > 0.7 ? 1 : 0 });
  const original = sim.snapshot();
  sim.step(0.4);
  const { u, v, dye, dyeMass, kineticEnergy, nx, ny, substeps } = sim.snapshot();
  assert.ok(dye[0] > 0.5);
  assert.ok(dye.every(c => c >= -1e-12 && c <= 1+1e-12));
  near(dyeMass, original.dyeMass);
  near(kineticEnergy, 1.25);
  assert.ok(substeps > 1);
  for (let j = 0; j < ny; j++) near(u[j*(nx+1)], u[j*(nx+1)+nx]);
  for (let i = 0; i < nx; i++) near(v[i], v[i+nx*ny]);
});

test('Couette flow persists with a moving lid on a stretched grid', () => {
  const nx = 6, ny = 11, height = 0.3, viscosity = 0.025;
  const walls = { bottom: -0.1, top: 0.4 };
  const exact = y => channelFlow(y, { height, viscosity, lower: walls.bottom, upper: walls.top }).velocity;
  const sim = createFlow2D({ nx, ny, height, walls, kinematicViscosity: viscosity,
    periodic: [true,false], velocity: (_, y) => [exact(y), 0] });
  sim.step(0.12);
  const { u, v, dy } = sim.snapshot();
  for (let j = 0; j < ny; j++) near(u[(nx+1)*j], exact((j+0.5)*dy));
  v.forEach(c => near(c, 0));
});

test('pressure-driven channel converges to Poiseuille flow in both orientations', () => {
  for (const vertical of [false, true]) {
    let previous = Infinity;
    for (const n of [8,16,32]) {
      const exact = y => channelFlow(y, { height: 1, viscosity: 0.2, gradient: -0.8 }).velocity;
      const sim = createFlow2D({ nx: vertical ? n : 4, ny: vertical ? 4 : n,
        density: 2, kinematicViscosity: 0.1, periodic: [!vertical, vertical],
        acceleration: vertical ? [0,0.4] : [0.4,0],
        velocity: (x,y) => vertical ? [0,exact(x)] : [exact(y),0] });
      sim.step(0.2);
      const { u, v } = sim.snapshot();
      let error = 0;
      for (let j = 0; j < n; j++) {
        error = Math.max(error, Math.abs((vertical ? v[j] : u[5*j]) - exact((j+0.5)/n)));
      }
      assert.ok(error < 0.51/(n*n) && error < previous/3);
      previous = error;
    }
  }
});

test('Taylor–Green velocity converges quadratically and kinetic energy follows viscous decay', () => {
  const options = { speed: 1, waveNumber: 2*Math.PI, kinematicViscosity: 0.02 };
  const velocity = (x,y) => {
    const { u, v } = taylorGreen2D(x,y,0, options);
    return [u,v];
  };
  let previous = Infinity;
  for (const n of [8,16,32]) {
    const sim = createFlow2D({ nx: n, ny: n, periodic: [true,true], velocity, tolerance: 1e-10,
      kinematicViscosity: options.kinematicViscosity });
    sim.step(0.08);
    const { time, u, v, kineticEnergy, maxDivergence } = sim.snapshot();
    let error = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const eu = Math.abs(u[i+(n+1)*j] - taylorGreen2D(i/n, (j+0.5)/n, time, options).u);
      const ev = Math.abs(v[i+n*j] - taylorGreen2D((i+0.5)/n, j/n, time, options).v);
      error = Math.max(error, eu, ev);
    }
    assert.ok(maxDivergence < 2e-10);
    assert.ok(error < 0.4 / (n*n) && error < previous / 3.5);
    near(kineticEnergy, 0.25*Math.exp(-4*options.kinematicViscosity*options.waveNumber**2*time), 0.17 / (n*n));
    previous = error;
  }
});

test('lid-driven cavity at Re = 100 approaches the Ghia et al. centre velocities', () => {
  // Ghia, Ghia & Shin (1982), tables I and II. A coarse grid at finite
  // time is a regression check. See validate-cavity.mjs for refinement.
  const n = 16;
  const sim = createFlow2D({ nx: n, ny: n, walls: { top: 1 }, kinematicViscosity: 0.01, tolerance: 1e-7 });
  sim.step(12);
  const { u, v } = sim.snapshot();
  const a = n/2*(n+1) + n/2, b = n/2*n + n/2;
  near((u[a] + u[a-n-1])/2, -0.20581, 0.02);
  near((v[b] + v[b-1])/2, 0.05454, 0.005);
});

test('time-dependent forcing, independent copies and atomic failure on invalid stages', () => {
  const sim = createFlow2D({ nx: 7, ny: 5, periodic: [true,true],
    acceleration: (x,y,t) => t < 0.3 ? [4*t,0] : [NaN,0] });
  sim.step(0.25);
  const before = sim.snapshot();
  before.u.forEach(v => near(v, 0.125));
  const copy = sim.snapshot();
  copy.u.fill(9);
  copy.fluid.fill(0);
  assert.throws(() => sim.step(0.2), RangeError);
  assert.deepEqual(sim.snapshot(), before);
  assert.throws(() => sim.step(0), RangeError);
});

test('invalid domains and failed pressure solves are reported', () => {
  for (const options of [{ nx: 2 }, { width: 0 }, { ny: 1.5 }, { periodic: [true] }, { walls: { top: NaN } },
    { walls: { left: 1 }, periodic: [true,false] }, { solid: () => true }, { solid: () => 1 },
    { velocity: () => [NaN,1] }, { dye: () => Infinity }, { acceleration: [0] }, { diffusivity: -1 },
    { tolerance: 0 }, { maxIterations: 1, periodic: [true,true], velocity: (x,y) => [x,y*y] }]) {
    assert.throws(() => createFlow2D({ nx: 6, ny: 7, ...options }), RangeError);
  }
});

test('separated pressure solves match conjugate gradients for wall and periodic channels', () => {
  for (const nx of [9,12]) for (const periodic of [[false,false],[true,false]]) {
    const grid = grid2D({ nx, ny: 11, width: 2.5, height: 0.9, periodic });
    const fluid = new Uint8Array(grid.n).fill(1);
    const direct = projection2D(grid, fluid, 1e-10, 512);
    const cg = projection2D(grid, fluid, 1e-10, 512, { allowDirect: false });
    const a = field2D(grid);
    for (let i = 0; i < grid.nu; i++) a.u[i] = direct.openU[i] * Math.sin(i*i);
    for (let i = 0; i < grid.nv; i++) a.v[i] = direct.openV[i] * Math.cos(i*i);
    const b = structuredClone(a);
    assert.equal(direct.project(a), 1);
    assert.ok(cg.project(b) > 1);
    for (const key of ['u','v']) a[key].forEach((x,i) => near(x, b[key][i], 2e-10));
    direct.phi.forEach((x,i) => near(x, cg.phi[i], 2e-10));
  }
});
