import assert from 'node:assert/strict';
import { createWebGPUProjection2D } from '../js/gpu-projection.js';
import { grid2D, projection2D } from '../js/fluid-grid.js';

function difference(a,b) {
  let max = 0;
  for (let i=0; i<a.length; i++) max = Math.max(max,Math.abs(a[i]-b[i]));
  return max;
}

async function compare(device, nx, ny, periodic, mode, solver, iterations = 128) {
  const dimensions = { nx,ny,width:nx/12,height:ny/10,periodic };
  const grid = grid2D(dimensions);
  const { n, nu, nv, dx, dy } = grid;
  const freeSurface = mode === 'air';
  const mask = Uint32Array.from({ length:n },(_,k) => {
    const i = k%nx, j = Math.floor(k/nx);
    if (mode === 'solid') return Number(Math.hypot(i-4,j-4) > 1.5);
    if (mode === 'split') return Number(i !== 4 && i !== 9);
    if (mode === 'island') return Number(k === nx+1);
    if (freeSurface) return Number(j < ny/2+Math.sin(i));
    return 1;
  });
  const cpu = projection2D(grid,mask,1e-9,10*(nx+ny),{freeSurface});
  const gpu = await createWebGPUProjection2D(device,{
    ...dimensions, fluid:mask, freeSurface, solver, iterations, cycles:6,
  });
  try {
    const u = Float32Array.from({ length:nu },(_,i) => Math.sin(i*0.13)+0.1*Math.cos(i*1.2));
    const v = Float32Array.from({ length:nv },(_,i) => Math.cos(i*0.23));
    const ref = { u:Float64Array.from(u), v:Float64Array.from(v) };
    // The CPU projector expects wall-normal velocities already set to zero.
    for (let i=0; i<nu; i++) {
      if (!cpu.openU[i] && !freeSurface || !periodic[0] && [0,nx].includes(i%(nx+1))) ref.u[i] = 0;
    }
    for (let i=0; i<nv; i++) {
      if (!cpu.openV[i] && !freeSurface || !periodic[1] && (i<nx || i>=n)) ref.v[i] = 0;
    }
    cpu.project(ref);
    await assert.rejects(gpu.project({ u:[NaN], v }),RangeError);
    const actual = await gpu.project({u,v});
    // An independent recomputation includes seam duplicates.
    let max = 0;
    for (let k=0; k<n; k++) if (mask[k]) {
      const j = k+Math.floor(k/nx);
      const flux = dy*(actual.u[j+1]-actual.u[j])+dx*(actual.v[k+nx]-actual.v[k]);
      max = Math.max(max,Math.abs(flux)/(dx*dy));
    }
    assert.ok(Math.abs(actual.maxDivergence-max)<1e-12);
    const error = Math.max(difference(actual.u,ref.u),difference(actual.v,ref.v));
    // Compare only on connected regions, where gauge freedom is one constant.
    const potential = mode === 'split' ? 0 : difference(actual.phi,cpu.phi);
    const report = {nx,ny,periodic,mode,solver:actual.solver,error,potential,max};
    assert.ok(error<5e-5 && potential<2e-5 && max<1e-3,JSON.stringify(report));
    const cleared = await gpu.project({ u:new Float32Array(nu), v:new Float32Array(nv) });
    assert.equal(cleared.maxDivergence,0);
    assert.ok(cleared.phi.every(p => p===0));
    return report;
  } finally {
    gpu.destroy();
  }
}

export async function validateProjection(device) {
  const cases = [
    [13,9,[true,true],'full','relaxation'],
    [12,10,[false,true],'solid','auto'],
    [13,9,[true,false],'air','auto'],
    [12,10,[false,false],'split','auto'],
    [9,9,[false,false],'island','auto'],
    [64,65,[true,true],'full','relaxation',256],
    [16,16,[false,false],'full','multigrid'],
    [32,24,[true,false],'full','auto'],
    [21,17,[true,true],'full','multigrid'],
  ];
  const results = [];
  for (const args of cases) results.push(await compare(device,...args));
  // A single Fourier mode along x is entirely a pressure gradient.
  // Only the uniform translation can remain in the projected field.
  const nx = 128, ny = 128;
  const wave = await createWebGPUProjection2D(device,{nx,ny,periodic:[true,true]});
  try {
    const u = Float32Array.from({ length:(nx+1)*ny },(_,i) => 0.25+Math.sin(i%(nx+1)*2*Math.PI/nx));
    const v = new Float32Array(nx*(ny+1));
    const state = await wave.project({ u,v });
    const error = Math.max(difference(state.u,u.fill(0.25)),difference(state.v,v));
    assert.ok(error < 1e-6 && state.maxDivergence < 5e-5);
    results.push({ nx,ny,mode:'long wave',error,max:state.maxDivergence });
  } finally {
    wave.destroy();
  }
  return results;
}
