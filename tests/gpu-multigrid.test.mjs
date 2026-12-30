import test from 'node:test';
import assert from 'node:assert/strict';
import { grid2D } from '../js/fluid-grid.js';
import { supportsMultigrid, createGPUMultigrid } from '../js/gpu-multigrid.js';

test('Pressure hierarchies cover odd rectangles and all periodicities', () => {
  for (const nx of [3,16,63,128,255,2048]) for (const px of [false,true]) for (const py of [false,true]) {
    const ny = Math.max(3,nx-1);
    const grid = grid2D({ nx,ny,periodic:[px,py] });
    assert.equal(supportsMultigrid(grid),true);
  }
  for (const ratio of [0.5,1.5,2]) {
    assert.equal(supportsMultigrid(grid2D({ nx:64,ny:64,width:ratio })),true);
  }
});

test('Reject malformed or excessively stretched pressure grids before allocation', async () => {
  const grid = grid2D({ nx:32,ny:32 });
  for (const invalid of [
    {},undefined,{ ...grid,px:1 },{ ...grid,dy:0 },{ ...grid,dx:Infinity },
    { ...grid,n:127 },{ ...grid,nx:2,n:64 },{ ...grid,dy:grid.dx*3 },
    grid2D({ nx:3,ny:1024,width:3,height:1024 }),
  ]) {
    assert.equal(supportsMultigrid(invalid),false);
    await assert.rejects(createGPUMultigrid(null,invalid),RangeError);
  }
  for (const cycles of [-1,0,3.5,33,Infinity]) {
    await assert.rejects(createGPUMultigrid(null,grid,cycles),RangeError);
  }
});

// The coarsest-level inverse is precomputed on the host. Apply the CPU
// difference stencil to each column and check the mean-free identity.
test('Coarse Green matrix solves a point load minus its mean', async () => {
  for (const periodic of [[false,false],[false,true],[true,false],[true,true]]) {
    const grid = grid2D({ nx:7,ny:6,width:1.3,periodic });
    const { n,nx,dx,dy,cell } = grid;
    let matrix;
    const ctx = { buffer(values) { matrix = values; }, kernel() {} };
    const encode = await createGPUMultigrid(ctx,grid);
    assert.equal(encode.iterations,1);
    assert.equal(matrix.length,n*n);
    for (let source=0; source<n; source++) {
      let mean = 0;
      for (let k=0; k<n; k++) {
        const x = k%nx, y = Math.floor(k/nx);
        const centre = matrix[k*n+source];
        const get = (i,j) => matrix[cell(i,j)*n+source] ?? centre;
        const load = (2*centre-get(x-1,y)-get(x+1,y))/(dx*dx)
                   + (2*centre-get(x,y-1)-get(x,y+1))/(dy*dy);
        assert.ok(Math.abs(load-(Number(k===source)-1/n)) < 5e-7);
        mean += centre/n;
      }
      assert.ok(Math.abs(mean) < 1e-9);
    }
    const b = { size:4*n };
    for (const count of [-2,0,0.1,2,NaN]) {
      assert.throws(() => encode(null,b,{ size:4*n },count),RangeError);
    }
    assert.throws(() => encode(null,b,b),RangeError);
    assert.throws(() => encode(null,b,{ size:4*n-4 }),RangeError);
  }
});
