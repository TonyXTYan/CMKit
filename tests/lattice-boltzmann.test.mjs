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
    { collision: 'x' }, { velocity: () => [NaN,0] }, { velocity: () => [0.2,0.25] },
    { acceleration: [1] }, { inletSpeed: 0.1 }, { periodic: [false,true], inletSpeed: 0.1,
      solid: x => x < 1 }]) {
    assert.throws(() => createLatticeBoltzmann2D({ ...base, ...options }), RangeError);
  }
  const sim = createLatticeBoltzmann2D(base);
  assert.throws(() => sim.step(1.5), RangeError);
  assert.throws(() => sim.step(-1), RangeError);
});
