import assert from 'node:assert/strict';
import test from 'node:test';
import { createLatticeBoltzmann2D, channelFlow, taylorGreen2D } from '@tonyxtyan/cmkit/fluids';
import { createLatticeBoltzmann2D as fromRoot } from '@tonyxtyan/cmkit';

const near = (a,b,e = 1e-11) => assert.ok(Math.abs(a-b) <= e, `${a} differs from ${b}`);
const base = { nx: 14, ny: 8, periodic: [true,true] };

for (const collision of ['bgk','trt']) {
  test(`${collision} periodic acceleration changes total momentum by mass × acceleration per tick`, () => {
    const acceleration = [0.0002, -0.0001], initial = [0.01,0.02];
    const sim = createLatticeBoltzmann2D({ ...base, collision, density: 1.4, acceleration,
      velocity: () => initial });
    sim.step(75);
    const { u, v, pressure, mass, time, momentum } = sim.snapshot();
    near(time,75);
    near(mass,base.nx*base.ny*1.4);
    for (const [k, field] of [u,v].entries()) {
      const speed = initial[k]+time*acceleration[k];
      field.forEach(x => near(x,speed));
      near(momentum[k],mass*speed);
    }
    pressure.forEach(p => near(p,1.4/3));
  });

  test(`${collision} momentum exchange equals momentum lost to a stationary obstacle`, () => {
    const sim = fromRoot({ ...base, collision, solid: (x,y) => (x-7)**2+(y-4)**2 < 4,
      velocity: (x,y) => [0.01 + 0.001*y, -0.003*x] });
    const initial = sim.snapshot();
    const impulse = [0,0];
    for (let i = 0; i < 100; i++) {
      const { obstacleForce } = sim.step();
      obstacleForce.forEach((v,k) => impulse[k] += v);
    }
    const end = sim.snapshot();
    near(end.mass,initial.mass);
    impulse.forEach((v,k) => near(end.momentum[k] + v, initial.momentum[k]));
  });

  test(`${collision} low-Mach Taylor–Green decay approaches the viscous solution`, () => {
    let previous = Infinity;
    for (const n of [12,24]) {
      const opts = { speed: 0.012, waveNumber: 2*Math.PI/n, kinematicViscosity: 0.1 };
      const sim = createLatticeBoltzmann2D({ nx: n, ny: n, collision, periodic: [true,true],
        velocity: (x,y) => {
          const { u,v } = taylorGreen2D(x,y,0,opts);
          return [u,v];
        } });
      sim.step(n*n/12);
      const { u,v,time,mass } = sim.snapshot();
      let error = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const exact = taylorGreen2D(i+0.5,j+0.5,time,opts);
        error = Math.max(error,Math.abs(u[i+j*n]-exact.u),Math.abs(v[i+j*n]-exact.v));
      }
      near(mass,n*n,1e-9);
      assert.ok(error < 0.035/(n*n) && error < previous/3);
      previous = error;
    }
  });
}

test('TRT channel reaches the no-slip Poiseuille solution at halfway walls', () => {
  const nx = 5, ny = 12, acceleration = 0.0001;
  const sim = createLatticeBoltzmann2D({ nx, ny, acceleration: [acceleration,0] });
  sim.step(5000);
  const { u,v,kinematicViscosity: viscosity,maxMach,mass } = sim.snapshot();
  near(mass,nx*ny,1e-9);
  assert.ok(maxMach < 0.04);
  u.forEach((x,i) => {
    const ref = channelFlow(Math.floor(i/nx)+0.5, { height: ny, viscosity, gradient: -acceleration });
    near(x,ref.velocity,1e-10);
    near(v[i],0);
  });
});

test('interpolation resolves staggered channel walls on either side of the link midpoint', () => {
  const nx = 4, ny = 12, acceleration = 0.0001;
  for (const fraction of [0.25,0.75]) {
    const offset = 1.5-fraction, height = ny-2*offset;
    const solid = (x,y) => y <= offset || y >= ny-offset;
    function error(obstacleBoundary) {
      const sim = createLatticeBoltzmann2D({ nx, ny, solid, acceleration: [acceleration,0], obstacleBoundary });
      const mass = sim.snapshot().mass;
      sim.step(4000);
      const s = sim.snapshot();
      near(s.mass,mass,1e-9);
      near(s.obstacleForce[0],mass*acceleration);
      let worst = 0;
      for (let k = 0; k < s.u.length; k++) if (!s.solid[k]) {
        const y = Math.floor(k/nx)+0.5-offset;
        const exact = channelFlow(y, { height, viscosity: s.kinematicViscosity, gradient: -acceleration });
        worst = Math.max(worst,Math.abs(s.u[k]-exact.velocity));
      }
      return worst;
    }
    const curved = error('interpolated');
    assert.ok(curved < 0.00018 && curved < error('halfway')/7);
  }
});

test('curved boundaries across a periodic seam conserve mass and exchange the measured impulse', () => {
  const options = { ...base, obstacleBoundary: 'interpolated',
    velocity: (x,y) => [0.01 + 0.001*y, -0.003*x] };
  const solid = (x,y) => {
    assert.ok(x >= 0 && x < base.nx && y >= 0 && y < base.ny);
    return Math.hypot(Math.min(x,base.nx-x), y-4) < 1.85;
  };
  for (const collision of ['trt','bgk']) {
    const sim = createLatticeBoltzmann2D({ ...options, solid, collision });
    const start = sim.snapshot(), impulse = [0,0];
    for (let i = 0; i < 100; i++) sim.step().obstacleForce.forEach((v,k) => impulse[k] += v);
    const end = sim.snapshot();
    near(end.mass,start.mass);
    impulse.forEach((v,k) => near(end.momentum[k]+v,start.momentum[k]));
  }
});

test('unresolved single-cell channels retain the halfway fallback', () => {
  const options = { ...base, solid: (x,y) => x < 3 || x > 3.9, acceleration: [0,1e-5] };
  const a = createLatticeBoltzmann2D(options);
  const b = createLatticeBoltzmann2D({ ...options, obstacleBoundary: 'interpolated' });
  a.step(25);
  b.step(25);
  assert.deepEqual(a.snapshot(),b.snapshot());
});

test('open boundary preserves a uniform stream and snapshots are independent', () => {
  const sim = createLatticeBoltzmann2D({ ...base, periodic: [false,true], inletSpeed: 0.045 });
  const first = sim.snapshot();
  first.u.fill(0);
  first.solid.fill(1);
  sim.step(100);
  const { u,v,density } = sim.snapshot();
  u.forEach((x,i) => {
    near(x,0.045);
    near(v[i],0);
    near(density[i],1);
  });
});

test('reject degenerate and unsupported lattice data', () => {
  for (const options of [{ relaxationTime: 0.5 }, { density: -1 }, { solid: () => true },
    { obstacleBoundary: 'other' }, { obstacleBoundary: 'interpolated',
      solid: x => Number.isInteger(x-0.5) ? x < 2 : 0 },
    { collision: 'x' }, { velocity: () => [NaN,0] }, { velocity: () => [0.2,0.25] },
    { acceleration: [1] }, { inletSpeed: 0.1 }, { periodic: [false,true], inletSpeed: 0.1,
      solid: x => x < 1 }]) {
    assert.throws(() => createLatticeBoltzmann2D({ ...base, ...options }), RangeError);
  }
  const sim = createLatticeBoltzmann2D(base);
  assert.throws(() => sim.step(1.5), RangeError);
  assert.throws(() => sim.step(-1), RangeError);
});
