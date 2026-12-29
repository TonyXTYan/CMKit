import assert from 'node:assert/strict';
import test from 'node:test';
import { createShallowWater } from '@tonyxtyan/cmkit/fluids';
import { createShallowWater as fromRoot } from '@tonyxtyan/cmkit';

const near = (a,b,e = 1e-11) => assert.ok(Math.abs(a-b) < e, `${a} differs from ${b}`);
const gravity = 9.81;

test('partly dry lake at rest is well balanced over steep and discontinuous bathymetry', () => {
  const bed = (x,y) => Math.sin(6*x)*Math.cos(8*y) + (x > 0.6 ? 0.1 : 0);
  const sim = fromRoot({ nx: 31, ny: 16, bed, depth: (x,y) => Math.max(0,0.37-bed(x,y)) });
  const a = sim.snapshot();
  sim.step(0.2);
  const b = sim.snapshot();
  near(b.volume, a.volume);
  near(b.energy, a.energy);
  b.depth.forEach((h,k) => {
    near(h,a.depth[k]);
    near(b.u[k],0);
    near(b.v[k],0);
  });
});

test('a linear gravity wave returns after L/√(gH) with decreasing error', () => {
  let last = Infinity;
  for (const nx of [32,64,128]) {
    const c = Math.sqrt(gravity), wave = x => 1e-4*Math.sin(2*Math.PI*x);
    const sim = createShallowWater({ nx, periodic: [true,true], depth: x => 1+wave(x),
      velocity: x => [c*wave(x),0] });
    sim.step(1/c);
    const { depth,volume,dx } = sim.snapshot();
    const error = depth.reduce((s,h,i) => s + Math.abs(h-1-wave((i+0.5)*dx)),0)/nx;
    near(volume,1);
    assert.ok(error < 7e-6 && error < last / 2.8);
    last = error;
  }
});

// Stoker solution. Match the left rarefaction and the right Rankine–Hugoniot
// shock through the constant intermediate depth. Use Ritter's dry limit.
function damReference(right) {
  const c = Math.sqrt(gravity);
  if (!right) return xi => xi < -c ? 1 : xi > 2*c ? 0 : (2*c-xi)**2/(9*gravity);
  let lo = right, hi = 1;
  for (let i = 0; i < 60; i++) {
    const h = (lo+hi)/2;
    if (2*(c-Math.sqrt(gravity*h)) > (h-right)*Math.sqrt(gravity/2*(1/h+1/right))) lo = h;
    else hi = h;
  }
  const h = (lo+hi)/2, u = 2*(c-Math.sqrt(gravity*h)), shock = h*u/(h-right);
  return xi => xi < -c ? 1 : xi < u-Math.sqrt(gravity*h) ? (2*c-xi)**2/(9*gravity) :
    xi < shock ? h : right;
}

for (const right of [0,0.15]) {
  test(`dam break into ${right} m water conserves volume and approaches the Riemann solution`, () => {
    const exact = damReference(right);
    let last = Infinity;
    for (const nx of [80,160,320]) {
      const sim = createShallowWater({ nx, width: 10, depth: x => x < 5 ? 1 : right });
      sim.step(0.5);
      const { time, depth, dx, volume } = sim.snapshot();
      near(volume, 5*(1+right));
      assert.ok(depth.every(h => h >= 0 && Number.isFinite(h)));
      const error = depth.reduce((s,h,i) => s + Math.abs(h-exact(((i+0.5)*dx-5)/time)),0)/nx;
      assert.ok(error < 0.009 && error < last/1.7);
      last = error;
    }
  });
}

test('an oblique wave in a periodic basin conserves mass and both momentum components', () => {
  const sim = createShallowWater({ nx: 21, ny: 13, width: 2, periodic: [true,true],
    depth: (x,y) => 1+0.1*Math.cos(Math.PI*(x+2*y)), velocity: (x,y) => [0.1*y,x/4] });
  const a = sim.snapshot();
  sim.step(0.1);
  const b = sim.snapshot();
  near(b.momentum[0], a.momentum[0]);
  near(b.momentum[1], a.momentum[1]);
  near(b.volume, a.volume);
  assert.ok(b.energy < a.energy);
});

test('first-order shock fluxes respect x–y symmetry and positivity at a wetting front', () => {
  const sim = createShallowWater({ nx: 18, ny: 18, order: 1, depth: (x,y) => x+y < 0.5 ? 1 : 0 });
  const a = sim.snapshot();
  sim.step(0.06);
  const { nx,ny,depth,u,v,volume } = sim.snapshot();
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const k = j*nx+i;
    assert.ok(depth[k] >= 0);
    near(depth[k],depth[i*nx+j]);
    near(u[k],v[i*nx+j]);
  }
  near(volume,a.volume);
});

test('uniform Manning drag follows the exact local quadratic decay', () => {
  const manning = 0.04, depth = 1.25;
  const sim = createShallowWater({ nx: 8, ny: 4, periodic: [true,true], manning,
    depth: () => depth, velocity: () => [1.5,2] });
  sim.step(0.2);
  const b = sim.snapshot();
  const ratio = 1/(1+0.2*gravity*manning**2*2.5/depth**(4/3));
  b.u.forEach(x => near(x,1.5*ratio));
  b.v.forEach(y => near(y,2*ratio));
});

test('dry bed remains dry, snapshots are isolated and unsupported input fails', () => {
  const opt = { nx: 10, depth: () => 0 };
  const sim = createShallowWater(opt);
  sim.snapshot().depth.fill(1);
  sim.step(1);
  near(sim.snapshot().volume,0);
  assert.throws(() => sim.step(-1),RangeError);
  for (const options of [{ depth: () => -1 }, { velocity: () => [1,0] }, { gravity: 0 },
    { bed: () => Infinity }, { maxStep: -1 }, { order: 3 }, { manning: -1 }, { dryTolerance: 0 }]) {
    assert.throws(() => createShallowWater({ ...opt, ...options }),RangeError);
  }
});
