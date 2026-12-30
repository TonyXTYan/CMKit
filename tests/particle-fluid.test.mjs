import assert from 'node:assert/strict';
import test from 'node:test';
import { createParticleFluid } from '@tonyxtyan/cmkit/fluids';
import { createParticleFluid as fromRoot } from '@tonyxtyan/cmkit';

const near = (x, y, tol = 1e-11) => assert.ok(Math.abs(x-y) <= tol, `${x} differs from ${y}`);
const lattice = (n,d,h) => Array.from({ length: n**d }, (_,i) =>
  Array.from({ length: d }, (_,k) => (Math.floor(i/(n**k)) % n + 0.5)*h));
const spacing = 0.01;
const zero = () => [0,0];

for (const method of ['sph','pbf','dfsph']) {
  test(`${method} preserves a square and cubic lattice up to box faces, edges and corners`, () => {
    for (const d of [2,3]) {
      const n = 5;
      const sim = createParticleFluid({ positions: lattice(n,d,spacing), spacing, method, gravity: 0,
        bounds: [new Array(d).fill(0),new Array(d).fill(n*spacing)] });
      sim.step(0.01);
      const { mass, densities, kineticEnergy } = sim.snapshot();
      near(mass, 1000 * (n*spacing)**d);
      densities.forEach(x => near(x, 1000, 1e-9));
      near(kineticEnergy, 0, 1e-20);
    }
  });

  test(`${method} internal interactions conserve linear and angular momenta in free flight`, () => {
    const positions = lattice(4,3,spacing);
    const velocities = positions.map((_,i) => [Math.sin(i)*0.05, 0.2, Math.cos(i)*0.025]);
    const sim = createParticleFluid({ positions, velocities, spacing, gravity: 0, method,
      kinematicViscosity: 0.0001, surfaceTension: 0.072 });
    const a = sim.snapshot();
    sim.step(0.006);
    const b = sim.snapshot();
    for (let k = 0; k < 3; k++) {
      near(a.momentum[k], b.momentum[k]);
      near(a.angularMomentum[k], b.angularMomentum[k]);
      near(b.centre[k], a.centre[k] + a.momentum[k]/a.mass*b.time);
    }
  });

  test(`${method} accounts for pressure and contact impulses on the box`, () => {
    const positions = lattice(6,2,spacing);
    const sim = createParticleFluid({ positions, spacing, method, bounds: [[0,0],[0.07,0.1]] });
    sim.step(0.05);
    const s = sim.snapshot();
    near(s.momentum[0] + s.wallImpulse[0], 0);
    near(s.momentum[1] + s.wallImpulse[1], -9.81*s.time*s.mass);
    for (const [x,y] of s.positions) {
      assert.ok(x >= 0.005 && y >= 0.005 && x <= 0.065 && y <= 0.095);
    }
  });
}

test('DFSPH reduces compression and reports when its iteration cap is binding', () => {
  const positions = lattice(6,2,spacing);
  const velocities = positions.map(([x,y]) => [0.15-5*x,0.15-5*y]);
  function compress(maxIterations) {
    const sim = fromRoot({ positions, velocities, spacing, method: 'dfsph', maxIterations,
      densityTolerance: 1e-8, divergenceTolerance: 1e-6, gravity: 0, artificialViscosity: 0 });
    const start = sim.snapshot();
    assert.ok(start.maxCompressionRate > 9);
    sim.step(0.001);
    const end = sim.snapshot();
    assert.ok(end.kineticEnergy < start.kineticEnergy);
    return end;
  }
  const one = compress(1), many = compress(64);
  assert.equal(one.converged, false);
  assert.equal(many.converged, true);
  assert.ok(many.maxCompressionRate < 1e-6 && many.maxCompression < one.maxCompression / 20);
  assert.ok(many.densityResidual < 1e-8 && many.divergenceResidual < 1e-6);
});

test('the default DFSPH solve reaches both tolerances on releasing a water column', () => {
  const positions = Array.from({ length: 200 }, (_,i) =>
    [(i%20+0.5)*spacing, (Math.floor(i/20)+0.5)*spacing]);
  const sim = createParticleFluid({ positions, spacing, bounds: [[0,0],[0.4,0.3]] });
  sim.step(1/60);
  const s = sim.snapshot();
  assert.equal(s.converged,true);
  assert.ok(s.densityResidual <= 1e-4 && s.divergenceResidual <= 1e-3);
  assert.ok(s.maxCompression < 0.0002 && s.maxCompressionRate <= 1e-3);
  near(s.momentum[0]+s.wallImpulse[0],0);
  near(s.momentum[1]+s.wallImpulse[1],-9.81*s.time*s.mass);
});

test('Wendland derivative matches density change near the corner of a tank', () => {
  const positions = lattice(4,3,spacing).map(x => x.map(q => q+0.003));
  const velocities = positions.map((_,i) => [Math.cos(i), Math.sin(i), Math.sin(3*i)]);
  const at = t => createParticleFluid({ bounds: [[0,0,0],[0.06,0.06,0.06]], spacing,
    positions: positions.map((x,i) => x.map((q,k) => q + velocities[i][k]*t)), velocities }).snapshot();
  const dt = 1e-7, plus = at(dt), minus = at(-dt), centre = at(0);
  centre.compressionRate.forEach((v,i) => near(v, (plus.densities[i] - minus.densities[i]) / (2000*dt), 2e-7));
});

test('prescribed moving wall transfers the expected impulse and preserves tangential speed', () => {
  const sim = createParticleFluid({ positions: [[0.1,0.1]], velocities: [[-1,0.2]], spacing,
    boundaries: [(x,t) => ({ distance: x[0]-0.5*t, normal: [1,0], velocity: [0.5,0] })],
    maxWallSpeed: 0.5, gravity: 0 });
  sim.step(0.1);
  const { positions, velocities, wallImpulse, particleMass } = sim.snapshot();
  near(positions[0][0], 0.055);
  near(positions[0][1], 0.12);
  near(velocities[0][0], 0.5);
  near(velocities[0][1], 0.2);
  near(wallImpulse[0], -1.5*particleMass);
  near(wallImpulse[1], 0);
});

test('a spherical obstacle deflects a three-dimensional stream along its normal', () => {
  const sim = createParticleFluid({ positions: [[0,0.08,0]], velocities: [[0,-1,0]], spacing, gravity: 0,
    boundaries: [x => {
      const r = Math.hypot(...x);
      return { distance: r - 0.04, normal: x.map(t => t/r) };
    }] });
  sim.step(0.06);
  const s = sim.snapshot();
  near(s.positions[0][1], 0.045);
  near(s.velocities[0][1], 0);
});

test('simultaneous contacts in a moving wedge are independent of wall order', () => {
  const r = spacing/2, c = Math.sqrt(3)/2, dt = 0.0001;
  const velocity = [0.1,0,0];
  // The normals enclose 120 degrees. In the moving frame both contacts
  // are active, so only the velocity along their common edge can remain.
  const faces = [
    ([x],t) => ({ distance: x-0.1*t, normal: [1,0,0], velocity }),
    ([x,y],t) => ({ distance: c*y-(x-0.1*t)/2, normal: [-0.5,c,0], velocity }),
  ];
  for (const method of ['sph','pbf','dfsph']) for (const boundaries of [faces,faces.toReversed()]) {
    const sim = createParticleFluid({ positions: [[r,2*c*r,0]], velocities: [[-0.9,-1,0.25]],
      method, spacing, boundaries, gravity: 0, maxWallSpeed: 0.1 });
    sim.step(dt);
    const { positions, velocities, particleMass, wallImpulse } = sim.snapshot();
    [r+dt*0.1,2*c*r,dt*0.25].forEach((x,i) => near(positions[0][i],x));
    [0.1,0,0.25].forEach((v,i) => near(velocities[0][i],v));
    [-particleMass,-particleMass,0].forEach((p,i) => near(wallImpulse[i],p));
  }
});

test('a contact made redundant by another wall releases its impulse', () => {
  const r = spacing/2, c = Math.sqrt(3)/2;
  const sim = createParticleFluid({ positions: [[0,0]], velocities: [[-1,0]], spacing, gravity: 0,
    boundaries: [
      ([x,y]) => ({ distance: r+x/2+c*y, normal: [0.5,c] }),
      ([x]) => ({ distance: r+x, normal: [1,0] }),
    ] });
  sim.step(0.0001);
  const s = sim.snapshot();
  near(s.velocities[0][0],0);
  near(s.velocities[0][1],0);
  near(s.wallImpulse[1],0);
});

test('incompatible wall speeds reject a particle step without advancing it', () => {
  const sim = createParticleFluid({ positions: [[0,0]], spacing, maxWallSpeed: 1,
    boundaries: [-1,1].map(sign => ([x],t) => ({
      distance: spacing/2 + sign*x - t, normal: [sign,0], velocity: [sign,0],
    })) });
  const start = sim.snapshot();
  assert.throws(() => sim.step(0.0001), /Unresolved wall velocities/);
  assert.deepEqual(sim.snapshot(),start);
});

test('surface force is the negative gradient of the calibrated pair energy', () => {
  const h = spacing, sigma = 0.072, dt = 1e-5, r = 1.1*h;
  const weight = r => (1-r/(2*h))**4 * (1+2*r/h);
  const energy = r => -2*sigma*h*weight(r)/(weight(h)+2*weight(Math.SQRT2*h));
  const eps = 1e-6*h;
  const force = -(energy(r+eps) - energy(r-eps))/(2*eps);
  const sim = createParticleFluid({ positions: [[0,0],[r,0]], spacing: h, surfaceTension: sigma,
    method: 'sph', artificialViscosity: 0, gravity: 0 });
  sim.step(dt);
  const s = sim.snapshot();
  near(s.velocities[1][0]*s.particleMass/dt, force, 5e-10);
  assert.ok(s.velocities[1][0] < 0);
});

test('radial physical viscosity diffuses a quadratic shear profile at 2ν', () => {
  for (const d of [2,3]) {
    const positions = lattice(5,d,spacing);
    const velocities = positions.map(x => [x[1]**2,0,0].slice(0,d));
    const nu = 0.001, dt = 1e-5;
    const sim = createParticleFluid({ positions, velocities, spacing, method: 'sph', gravity: 0,
      kinematicViscosity: nu, artificialViscosity: 0 });
    sim.step(dt);
    const i = (positions.length-1)/2;
    near((sim.snapshot().velocities[i][0] - velocities[i][0])/dt, 2*nu, 1e-9);
  }
});

test('a signed zero disables only its own particle step limit', () => {
  const dt = 1/1024;
  const options = { positions: [[0,0]], velocities: [[0.25,-0.125]], spacing, method: 'pbf',
    gravity: 0, artificialViscosity: 0, surfaceTension: 0, kinematicViscosity: 0 };
  // The travel limit exceeds 4dt. Use either an explicit cap or the
  // physical viscosity limit 0.01 h²/ν to require four equal substeps.
  for (const key of ['gravity','surfaceTension','artificialViscosity','kinematicViscosity']) {
    const cap = key === 'kinematicViscosity' ? { maxStep: dt } :
      { kinematicViscosity: 0.01*spacing*spacing/dt };
    const sim = createParticleFluid({ ...options, ...cap, [key]: -0 });
    sim.step(4*dt);
    const s = sim.snapshot();
    assert.equal(s.substeps,4,key);
    assert.deepEqual(s.positions,[[dt,-dt/2]]);
  }
});

test('snapshot isolation, ballistic motion, failure atomicity and input checks', () => {
  const options = { positions: [[0,0.1]], spacing };
  const sim = createParticleFluid({ ...options,
    boundaries: [(x,t) => ({ distance: t > 0.02 ? NaN : x[1], normal: [0,1] })] });
  sim.step(0.01);
  near(sim.snapshot().positions[0][1], 0.1-9.81*0.01**2/2);
  const state = sim.snapshot();
  const copy = sim.snapshot();
  copy.positions[0][1] = 9;
  copy.densities.fill(0);
  assert.throws(() => sim.step(0.2), RangeError);
  assert.deepEqual(sim.snapshot(), state);
  for (const fields of [{ spacing: 0 }, { density: 0 }, { method: 'unknown' }, { gravity: -1 },
    { positions: [zero(),zero()] }, { positions: [[0,1,2],zero()] }, { velocities: [[0,NaN]] },
    { bounds: [[0,0],[1,1]] }, { maxIterations: 0 }, { surfaceTension: -1 }, { kinematicViscosity: -0.1 },
    { boundaries: [() => ({ distance: 0, normal: [0,2] })] },
    { boundaries: [() => ({ distance: 0, normal: [0,1], velocity: [0,1] })] }]) {
    assert.throws(() => createParticleFluid({ ...options, ...fields }), RangeError);
  }
});
