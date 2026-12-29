import assert from 'node:assert/strict';
import test from 'node:test';
import { createEulerFlow, gasRiemann } from '@tonyxtyan/cmkit/fluids';
import { createEulerFlow as fromRoot } from '@tonyxtyan/cmkit';

const near = (a,b,tol = 1e-11) => assert.ok(Math.abs(a-b) <= tol, `${a} differs from ${b}`);
const gas = (density,pressure,...velocity) => ({ density, pressure, velocity });
const l = gas(1,1,0), r = gas(0.125,0.1,0);

test('exact Sod fan, contact and shock satisfy invariants and Rankine–Hugoniot conditions', () => {
  const exact = gasRiemann(l,r);
  const { pressure:p, speed:u, left, right } = exact;
  near(p,0.30313017805);
  near(u,0.92745262005);
  assert.equal(left.type,'fan');
  assert.equal(right.type,'shock');
  const shock = right.head;
  near(shock,1.75215573203);
  near(left.tail,u - Math.sqrt(1.4*p/left.density));
  for (const xi of [-1,-0.5,-0.1]) {
    const sample = exact.sample(xi);
    const c = Math.sqrt(1.4*sample.pressure/sample.density);
    near(sample.velocity[0]-c,xi);
    near(sample.velocity[0]+5*c,5*Math.sqrt(1.4));
    near(sample.pressure/sample.density**1.4,1);
  }
  const a = exact.sample(u-1e-5), b = exact.sample(u+1e-5);
  near(a.velocity[0],b.velocity[0]);
  near(a.pressure,b.pressure);
  assert.ok(a.density > b.density);
  const massFlux = b.density*(u-shock);
  near(massFlux,-r.density*shock);
  near(massFlux*u+p,r.pressure);
  near(3.5*p/b.density + 0.5*(u-shock)**2, 3.5*r.pressure/r.density + 0.5*shock**2);
});

test('Riemann reflection, contacts, two shocks, two fans and vacuum rejection', () => {
  const a = gasRiemann(l,r), b = gasRiemann(r,l);
  for (const xi of [-2,-0.7,0.2,1,3]) {
    const left = a.sample(xi), right = b.sample(-xi);
    near(left.pressure,right.pressure);
    near(left.density,right.density);
    near(left.velocity[0],-right.velocity[0]);
  }
  assert.equal(gasRiemann(gas(2,1,3),gas(1,1,3)).left.type,'constant');
  const collide = gasRiemann(gas(1,1,1),gas(1,1,-1));
  assert.ok(collide.pressure > 1 && collide.left.type === 'shock' && collide.right.type === 'shock');
  const expand = gasRiemann(gas(1,1,-1),gas(1,1,1));
  assert.ok(expand.pressure < 1 && expand.left.type === 'fan' && expand.right.type === 'fan');
  near(expand.speed,0);
  assert.throws(() => gasRiemann(gas(1,1,-8),gas(1,1,8)),RangeError);
});

for (const method of ['hlle','hllc']) {
  test(`${method} converges on the Sod tube and balances the end pressures`, () => {
    const exact = gasRiemann(l,r);
    let last = Infinity;
    for (const nx of [100,200,400]) {
      const sim = createEulerFlow({ nx,method,initial: x => x < 0.5 ? l : r });
      sim.step(0.2);
      const { dx, time, density, pressure, u, mass, momentum, totalEnergy } = sim.snapshot();
      let dr = 0, dp = 0, du = 0, shock = 0, jump = 0;
      for (let i = 0; i < nx; i++) {
        const q = exact.sample(((i+0.5)*dx-0.5)/time);
        dr += Math.abs(density[i]-q.density)/nx;
        dp += Math.abs(pressure[i]-q.pressure)/nx;
        du += Math.abs(u[i]-q.velocity[0])/nx;
        if (i*dx > 0.75 && pressure[i-1]-pressure[i] > jump) {
          shock = i*dx;
          jump = pressure[i-1]-pressure[i];
        }
      }
      near(shock,0.5+time*exact.right.head,2*dx);
      assert.ok(dr < last/1.6 && dr < 0.65*dx && dp < 0.4*dx && du < 1.1*dx);
      last = dr;
      near(mass,0.5625);
      near(totalEnergy,1.375);
      near(momentum[0],time*(l.pressure-r.pressure));
    }
  });
}

test('HLLC preserves a stationary shear contact, including transverse momentum', () => {
  const sim = fromRoot({ nx: 12, ny: 8, initial: x => x < 0.5 ? gas(1,2,0,1) : gas(4,2,0,-1) });
  const initial = sim.snapshot();
  sim.step(0.2);
  const end = sim.snapshot();
  for (const key of ['density','u','v','pressure','energy']) {
    end[key].forEach((x,i) => near(x,initial[key][i]));
  }
});

test('periodic three-dimensional pulse conserves mass, energy and all momenta', () => {
  const boundaries = Object.fromEntries(['left','right','bottom','top','back','front'].map(k => [k,'periodic']));
  const sim = createEulerFlow({ nx: 9, ny: 6, nz: 5, width: 1.4, height: 1.2, depth: 0.6, boundaries,
    initial: (x,y,z) => gas(1+x/4,1+z,0.2*y,-0.1+x/4,0.4*y-z) });
  const a = sim.snapshot();
  sim.step(0.15);
  const b = sim.snapshot();
  assert.notDeepEqual(b.w,a.w);
  near(b.mass,a.mass);
  near(b.totalEnergy,a.totalEnergy);
  b.momentum.forEach((p,i) => near(p,a.momentum[i]));
  assert.ok(b.pressure.every(x => x > 0));
});

test('reflecting slip boundaries conserve mass and total energy around a fixed obstacle', () => {
  const sim = createEulerFlow({ nx: 20, ny: 12, boundaries: { top: 'wall', bottom: 'wall', left: 'wall', right: 'wall' },
    solid: (x,y) => x > 0.45 && x < 0.55 && y < 0.75, initial: () => gas(1,1,0.5,0) });
  const a = sim.snapshot();
  sim.step(0.1);
  const b = sim.snapshot();
  near(b.mass,a.mass);
  near(b.totalEnergy,a.totalEnergy);
  assert.ok(Math.max(...b.pressure) > 1.4);
  b.solid.forEach((solid,i) => { if (solid) near(b.density[i],0); });
});

test('a sudden supersonic inflow triggers a conservative retry at smaller steps', () => {
  const sim = createEulerFlow({ nx: 12, boundaries: { left: gas(1,1,10) }, initial: () => l });
  sim.step(0.035);
  const { pressure,density,maxMach,retries,fallbackSteps } = sim.snapshot();
  assert.ok(maxMach > 1 && retries > 0 && fallbackSteps > 0);
  assert.ok(pressure.every(x => x > 0) && density.every(x => x > 0));
});

test('near-vacuum expansion and a strong blast retain positive density and pressure', () => {
  for (const [a,b] of [[gas(1,0.4,-2),gas(1,0.4,2)],[gas(1,1000,0),gas(1,0.01,0)]]) {
    const sim = createEulerFlow({ nx: 100, initial: x => x < 0.5 ? a : b });
    sim.step(a.pressure > 1 ? 0.006 : 0.07);
    const s = sim.snapshot();
    assert.ok(s.pressure.every(x => x > 0) && s.density.every(x => x > 0));
  }
});

test('invalid gas input, time steps and unmatched boundaries fail without changing the state', () => {
  const options = { nx: 8, initial: () => l };
  for (const invalid of [{ gamma: 1 }, { order: 0 }, { cfl: 2 }, { boundaries: { top: 'wall' } },
    { initial: () => gas(-1,1,0) }, { boundaries: { left: 'periodic' } }, { method: 'unknown' },
    { ny: 5 }, { solid: () => true }, { width: 0 }, { initial: () => gas(1,0,0) }]) {
    assert.throws(() => createEulerFlow({ ...options,...invalid }),RangeError);
  }
  const sim = createEulerFlow(options);
  const copy = sim.snapshot();
  sim.snapshot().u[0] = NaN;
  assert.throws(() => sim.step(0),RangeError);
  assert.deepEqual(sim.snapshot(),copy);
});
