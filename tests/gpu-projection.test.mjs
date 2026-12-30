import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGPUProjection2D, pressureField, createGPUProjection2D, createPressureReader } from '../js/gpu-projection.js';
import { grid2D, field2D, projection2D } from '../js/fluid-grid.js';

test('closed regions use a mean gauge and air has zero pressure', () => {
  const phi = [1,1,2,4], mask = [1,0,1,1];
  const p = pressureField(phi,mask,3);
  assert.ok(Math.abs(p[0]+4) < 1e-14 && p[1] === 0 && Math.abs(p[3]-5) < 1e-14);
  assert.deepEqual(pressureField(phi,mask,3,true),new Float64Array([3,0,6,12]));
  assert.deepEqual(pressureField(phi,[1,1,1,1],2,true),new Float64Array([-2,-2,0,4]));
  assert.throws(() => pressureField([NaN],[1],1),RangeError);
});

test('pressure scaling checks each centred entry, even when the sum cancels', () => {
  const mask = [1,1,1];
  assert.deepEqual(pressureField([1,1,1],mask,1e308),new Float64Array(3));
  assert.deepEqual(pressureField([-1,0,1],mask,1e308),new Float64Array([-1e308,0,1e308]));
  assert.throws(() => pressureField([-2,0,2],mask,1e308),RangeError);
  assert.throws(() => pressureField([-2,0,2],[1,0,1],1e308,true),RangeError);
  assert.throws(() => pressureField([0,0,0],mask,Infinity),RangeError);
});

test('disconnected gauges match CPU projection across periodic seams on a stretched grid', () => {
  const grid = grid2D({nx:8,ny:6,width:8,height:12,periodic:[true,true]});
  const groups = [[0,7,8,40],[18,19,27,28],[38]];
  const fluid = new Uint32Array(grid.n), phi = new Float32Array(grid.n);
  for (const group of groups) for (const k of group) {
    fluid[k] = 1;
    phi[k] = k%7-3;
  }
  // Feed the CPU projector the exact face gradient of the trial potential.
  // Its solve independently fixes the constants, including the isolated cell.
  const cpu = projection2D(grid,fluid,1e-12,100);
  const field = field2D(grid);
  for (const k of cpu.cells) {
    field.u[cpu.face[k]] = (phi[k]-phi[cpu.west[k]])/grid.dx;
    field.v[k] = (phi[k]-phi[cpu.south[k]])/grid.dy;
  }
  cpu.project(field);
  const read = createPressureReader(grid,fluid);
  const air = createPressureReader(grid,fluid,true);
  for (const offsets of [[0,0,0],[8,-4,16]]) {
    groups.forEach((group,i) => group.forEach(k => { phi[k] += offsets[i]; }));
    const saved = phi.slice();
    const result = read(phi,3);
    for (let k=0; k<grid.n; k++) assert.ok(Math.abs(result[k]-3*cpu.phi[k])<1e-11);
    assert.deepEqual(phi,saved);
    assert.deepEqual(air(phi),Float64Array.from(phi));
  }
});

test('projection refuses unsupported grid and solver settings', async () => {
  const options = { nx:3,ny:4 };
  for (const fluid of [[], new Uint8Array(12), new Array(12).fill(2), Array(12)]) {
    await assert.rejects(createWebGPUProjection2D(null,{ ...options,fluid }),RangeError);
  }
  const grid = grid2D(options);
  for (const invalid of [{ iterations:0 },{ cycles:33 },{ solver:'bad' },{ freeSurface:1 },
    { freeSurface:true, obstacles:true },{ freeSurface:true, solver:'multigrid' }]) {
    await assert.rejects(createGPUProjection2D(null,grid,invalid),RangeError);
  }
});
