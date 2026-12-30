import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUMultigrid } from '../js/gpu-multigrid.js';
import { grid2D } from '../js/fluid-grid.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function apply(grid,phi) {
  const { nx,ny,dx,dy,cell } = grid;
  const out = new Float64Array(grid.n);
  for (let j=0; j<ny; j++) for (let i=0; i<nx; i++) {
    const k = i+nx*j;
    const get = (x,y) => phi[cell(x,y)] ?? phi[k];
    out[k] = (2*phi[k]-get(i-1,j)-get(i+1,j))/(dx*dx)
      + (2*phi[k]-get(i,j-1)-get(i,j+1))/(dy*dy);
  }
  return out;
}

function residual(grid,rhs,phi) {
  const applied = apply(grid,phi);
  let peak = 0, reference = 0;
  for (let k=0; k<rhs.length; k++) {
    peak = Math.max(peak,Math.abs(rhs[k]-applied[k]));
    reference = Math.max(reference,Math.abs(rhs[k]));
  }
  return peak/reference;
}

async function compare(ctx,nx,ny,periodic,aspect=1,cycles=4) {
  const grid = grid2D({ nx,ny,width:nx/ny*aspect,periodic });
  const { dx,dy,n } = grid;
  const kx = (periodic[0] ? 2 : 1)*Math.PI/nx, ky = (periodic[1] ? 2 : 1)*Math.PI/ny;
  const exact = Float64Array.from({ length:n },(_,k) =>
    Math.cos(kx*(k%nx+0.5))*Math.cos(ky*(Math.floor(k/nx)+0.5)));
  const lambda = 4*(Math.sin(0.5*kx)**2/dx**2 + Math.sin(0.5*ky)**2/dy**2);
  const rhs = Float32Array.from(exact,x => x*lambda);
  const solve = await createGPUMultigrid(ctx,grid,cycles);
  const b = ctx.buffer(rhs), phi = ctx.buffer(new Float32Array(n).fill(5));
  const encoder = ctx.encoder();
  solve(encoder,b,phi);
  ctx.submit(encoder);
  const x = await ctx.read(phi), mean = x.reduce((a,b) => a+b)/n;
  const error = x.reduce((m,v,k) => Math.max(m,Math.abs(v-mean-exact[k])),0);
  const relative = residual(grid,rhs,x);
  check(relative < 0.002 && error < 3e-6,`Eigenmode error on ${nx} × ${ny}`);
  return { nx,ny,periodic,aspect,cycles:solve.iterations,residual:relative,error };
}

async function broadband(ctx,nx,ny,periodic,aspect) {
  const grid = grid2D({ nx,ny,width:nx/ny*aspect,periodic });
  const { n,dx,dy } = grid;
  const exact = Float64Array.from({ length:n },(_,k) => Math.cos(0.73*k)+0.25*Math.sin(k*k));
  const rhs = Float32Array.from(apply(grid,exact));
  const solve = await createGPUMultigrid(ctx,grid);
  const b = ctx.buffer(rhs), phi = ctx.buffer(new Float32Array(n).fill(1e6));
  const first = ctx.buffer(4*n), idle = ctx.buffer(4*n), answer = ctx.buffer(4*n);
  const commands = ctx.encoder();
  solve(commands,b,phi,1);
  commands.copyBufferToBuffer(phi,0,first,0,4*n);
  solve(commands,b,phi);
  commands.copyBufferToBuffer(phi,0,answer,0,4*n);
  solve(commands,idle,phi);
  ctx.submit(commands);
  const once = residual(grid,rhs,await ctx.read(first));
  const result = await ctx.read(answer);
  const final = residual(grid,rhs,result);
  const offset = result.reduce((sum,value,k) => sum+value-exact[k],0)/n;
  const error = result.reduce((m,value,k) => Math.max(m,Math.abs(value-offset-exact[k])),0);
  check((await ctx.read(phi)).every(x => x===0),'Multigrid reused nonzero scratch data');
  check(once < 0.05 && final < 5e-6 && error < 1e-4,
    `Insufficient multigrid correction on ${nx} × ${ny}`);
  return { nx,ny,periodic,ratio:dx/dy,once,final,error };
}

export async function validateMultigrid(device) {
  const ctx = createGPUContext(device);
  try {
    const results = [];
    for (const [nx,ny,px,py,a] of [
      [16,16,0,0],[8,9,1,0],[32,32,1,1],[64,48,0,1],[65,49,1,0],[128,128,0,0],
      [256,256,1,0],[192,96,0,1,2],[64,48,0,0,0.5],[95,83,0,0,1.5],[257,219,1,1],
    ]) {
      results.push(await compare(ctx,nx,ny,[!!px,!!py],a));
    }
    const mixed = [];
    for (const [nx,ny,px,py,a] of [
      [63,49,1,1,1],[64,64,0,0,1],[65,48,1,0,1.5],[3,65,0,1,1],[91,70,1,1,0.5],
    ]) mixed.push(await broadband(ctx,nx,ny,[!!px,!!py],a));
    return { eigenmodes:results,mixed };
  } finally { ctx.destroy(); }
}
