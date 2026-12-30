import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLattice2D, weight } from '../js/lattice-boltzmann.js';
import { createWebGPULattice2D } from '../js/gpu-lattice2d.js';

test('shifted D2Q9 populations recover the CPU data at nonunit density', () => {
  const options = { nx:23, ny:13, density:1.6, velocity:(x,y) => [0.005*x,-0.004*y],
    acceleration:[0.0002,0], solid:(x,y) => Math.hypot(x-7,y-5) < 2.2 };
  const { n,f,blocked } = prepareLattice2D(options);
  const shifted = prepareLattice2D(options,true);
  for (let k=0; k<n; k++) if (!blocked[k]) {
    for (let d=0; d<9; d++) {
      const recovered = options.density*(weight[d]+shifted.f[k+d*n]);
      assert.ok(Math.abs(recovered-f[9*k+d]) < 1e-8);
    }
  }
});

test('D2Q9 streaming has one writer per population and independent curved reflections', () => {
  for (const periodic of [[true,true],[true,false],[false,false],[false,true]]) {
    const open = !periodic[0] && periodic[1];
    const { n,blocked,to,cuts } = prepareLattice2D({ nx:20, ny:11, periodic,
      inletSpeed:open ? 0.04 : undefined, obstacleBoundary:'interpolated',
      solid:(x,y) => Math.hypot(open ? x-6 : Math.min(x,20-x),y-4) < 2.7 },true);
    const writes = new Uint8Array(n*9);
    for (let k=0; k<n; k++) if (!blocked[k]) {
      writes[k*9]++;
      for (let d=1; d<9; d++) {
        const p = to[9*k+d];
        if (p !== -1) writes[p < 0 ? -2-p : p]++;
      }
    }
    if (open) for (let j=0; j<11; j++) {
      for (const d of [1,5,8]) writes[9*j*20+d]++;
      for (const d of [3,6,7]) writes[9*(j*20+19)+d]++;
    }
    for (let i=0; i<writes.length; i++) assert.equal(writes[i],1-blocked[Math.floor(i/9)]);
    assert.ok(cuts.length > 0);
    const targets = new Set(cuts.map(c => c.dest));
    assert.equal(targets.size,cuts.length);
    assert.ok(cuts.every((c,i) => c.other%9 !== 0 && !targets.has(c.other) &&
      (!i || cuts[i-1].site <= c.site)));
  }
});

test('D2Q9 rejects invalid parameters and unrepresentable rates before dispatch', async () => {
  for (const options of [
    { nx:2 },{ density:0 },{ collision:'other' },{ relaxationTime:0.5+1e-10 },
    { acceleration:[1e-50,0] },{ inletSpeed:1e-50,periodic:[false,true] },
    { relaxationTime:1e12 },{ velocity:() => [0,0.3] },{ solid:() => true },
    { obstacleBoundary:'other' },{ inletSpeed:0.01 },
    { inletSpeed:0.04,periodic:[false,true],solid:x => x<1 },
    { inletSpeed:0.04,periodic:[false,true],acceleration:[1e-5,0] },
  ]) await assert.rejects(createWebGPULattice2D(null,{ nx:8,ny:6,...options }),RangeError);
  const small = { limits:{ maxBufferSize:1024,maxStorageBufferBindingSize:256 } };
  await assert.rejects(createWebGPULattice2D(small,{ nx:8,ny:6 }),/device limits/);
  await assert.rejects(createWebGPULattice2D(null,{ nx:8,ny:6 }),TypeError);
});
