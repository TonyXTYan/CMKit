import assert from 'node:assert/strict';
import test from 'node:test';
import { createHybridFluid2D } from '@tonyxtyan/cmkit/fluids';
import { createHybridFluid2D as fromRoot } from '@tonyxtyan/cmkit';

const near = (a,b,e = 1e-10) => assert.ok(Math.abs(a-b) < e, `${a} differs from ${b}`);
const markers = (w,h,x,y) => Array.from({ length: w*h }, (_,i) =>
  [(x+i%w+0.5)/20, (y+Math.floor(i/w)+0.5)/20]);
const nx = 10, ny = 10;
const common = { nx, ny, positions: markers(10,8,5,5), acceleration: [0,0] };

test('APIC reproduces a trace-free affine field on a rectangular grid', () => {
  const positions = markers(8,7,5,6);
  const affine = positions.map(() => [0.7,-0.2,0.4,-0.7]);
  const velocities = positions.map(([x,y]) => [0.4+0.7*x-0.2*y, -0.5+0.4*x-0.7*y]);
  const sim = fromRoot({ ...common, ny: 12, positions, velocities, affine });
  const a = sim.snapshot();
  sim.step(0.001);
  const b = sim.snapshot();
  assert.ok(b.grid.maxDivergence < 1e-10);
  for (let i = 0; i < positions.length; i++) {
    b.velocities[i].forEach((v,k) => near(v, velocities[i][k]));
    b.affine[i].forEach((c,k) => near(c, affine[i][k]));
  }
  near(b.angularMomentum, a.angularMomentum);
  near(b.kineticEnergy, a.kineticEnergy);
});

test('PIC damps subgrid motion, FLIP carries it and a blend interpolates the two', () => {
  const velocities = common.positions.map(([x,y]) => [0.5-y,x-0.5]);
  const solve = options => {
    const sim = createHybridFluid2D({ ...common, velocities, ...options });
    sim.step(0.001);
    return sim.snapshot();
  };
  const pic = solve({ method: 'pic' }), flip = solve({ method: 'flip' });
  const mix = solve({ method: 'flip', flipRatio: 0.75 });
  assert.ok(pic.kineticEnergy < 0.9 * flip.kineticEnergy);
  for (let i = 0; i < velocities.length; i++) for (let k = 0; k < 2; k++) {
    near(flip.velocities[i][k], velocities[i][k]);
    near(mix.velocities[i][k], 0.75*velocities[i][k]+0.25*pic.velocities[i][k]);
  }
});

for (const method of ['pic','flip','apic']) {
  test(`${method} holds a flat free surface at rest under gravity`, () => {
    const sim = createHybridFluid2D({ nx,ny,method,positions: markers(20,10,0,0), tolerance: 1e-10 });
    sim.step(0.02);
    const { grid, mass, kineticEnergy } = sim.snapshot();
    near(mass, 500);
    near(kineticEnergy, 0, 1e-16);
    for (let k = 0; k < nx*ny; k++) {
      const j = Math.floor(k/nx);
      // Air has zero pressure at the first unoccupied cell centre.
      near(grid.pressure[k], 9810*Math.max(0, 5-j)/ny, 1e-6);
    }
  });

  test(`${method} transports across both periodic seams and preserves total momentum`, () => {
    const positions = markers(4,4,16,16);
    const sim = createHybridFluid2D({ nx,ny,method,positions,periodic: [true,true],
      velocities: positions.map(() => [0.5,0.25]), acceleration: [0,0] });
    sim.step(0.25);
    const { positions: out, momentum, mass, grid } = sim.snapshot();
    near(momentum[0], mass/2);
    near(momentum[1], mass/4);
    out.forEach(([x,y],i) => {
      near(x, (positions[i][0]+0.125) % 1);
      near(y, (positions[i][1]+0.0625) % 1);
    });
    assert.ok(grid.maxDivergence < 1e-10);
  });

  test(`${method} releases a water column and satisfies no penetration and continuity`, () => {
    const sim = createHybridFluid2D({ nx, ny, method, positions: markers(8,12,0,0) });
    const a = sim.snapshot();
    sim.step(0.25);
    const b = sim.snapshot();
    near(b.mass, a.mass);
    assert.ok(b.positions.every(q => q.every(x => x >= 0.025 && x <= 0.975)));
    assert.ok(b.positions.some(([x]) => x > 0.5));
    assert.ok(b.grid.maxDivergence < 2e-8);
    for (let i = 0; i < nx; i++) {
      near(b.grid.v[i], 0);
      near(b.grid.v[i+nx*ny], 0);
    }
  });
}

test('free-surface projection corrects a gradient on both sides of a periodic seam', () => {
  const positions = [[0.02,0.03],[0.08,0.07],[0.05,0.06]];
  const sim = createHybridFluid2D({ nx, ny, periodic: [true,true], positions,
    velocities: positions.map(([x,y]) => [x,y]), acceleration: [0,0] });
  sim.step(0.01);
  const { u,v,pressure,maxDivergence } = sim.snapshot().grid;
  assert.ok(pressure[0] < 0);
  near(u[0],u[nx]);
  near(v[0],v[nx*ny]);
  near(maxDivergence,0);
});

test('hybrid solver rejects invalid markers and isolates snapshots and failed steps', () => {
  for (const options of [{ positions: [] }, { positions: [[0,0]] }, { method: 'x' }, { spacing: 0.2 },
    { velocities: [[0,1]] }, { method: 'pic', affine: [[0,0,0,0]] }, { acceleration: [NaN,2] },
    { method: 'flip', flipRatio: 1.2 }, { maxStep: 0 }]) {
    assert.throws(() => createHybridFluid2D({ ...common, ...options }), RangeError);
  }
  const sim = createHybridFluid2D({ nx,ny,positions: markers(16,8,0,0), maxIterations: 1 });
  const before = sim.snapshot();
  const copy = sim.snapshot();
  copy.positions[0][0] = NaN;
  assert.throws(() => sim.step(0.05), RangeError);
  assert.deepEqual(sim.snapshot(), before);
});
