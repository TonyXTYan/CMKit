// Geometric multigrid for a full cell-centred MAC pressure rectangle.
// Coarsen the finer direction first when the mesh is stretched. The last
// grid is small enough for a dense, mean-free inverse.
const directLimit = 144;

function hierarchy(grid) {
  const { nx, ny, dx, dy, n, px, py } = grid ?? {};
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 3 || ny < 3 || nx > 65535 || ny > 65535 ||
      n !== nx*ny || n > 2**22 || typeof px !== 'boolean' || typeof py !== 'boolean' ||
      ![dx,dy].every(x => Number.isFinite(x) && x >= 1e-8 && x <= 1e8) ||
      Math.max(dx/dy,dy/dx) > 2) return null;
  const levels = [];
  let x = nx, y = ny;
  for (;;) {
    const hx = dx*nx/x, hy = dy*ny/y;
    levels.push({ x,y,sx:1/(hx*hx),sy:1/(hy*hy) });
    if (x*y <= directLimit) return levels;
    if (Math.max(hx/hy,hy/hx) > 2.2) return null;
    const cx = hx <= 1.5*hy ? Math.max(3,Math.ceil(x/2)) : x;
    const cy = hy <= 1.5*hx ? Math.max(3,Math.ceil(y/2)) : y;
    if (x === cx && y === cy) return null;
    x = cx;
    y = cy;
  }
}

export function supportsMultigrid(grid) {
  return hierarchy(grid) !== null;
}

// Real Fourier modes for periodic boundaries, DCT-II modes for a closed
// axis. Precompute the coarsest operator once, without reading GPU fields.
function modes(n,scale,periodic) {
  return Array.from({ length:n },(_,k) => {
    const wave = Math.PI*(periodic ? 2*Math.min(k,n-k) : k)/n;
    const norm = Math.sqrt((k === 0 || (periodic && 2*k === n) ? 1 : 2)/n);
    const trig = periodic && 2*k > n ? Math.sin : Math.cos;
    const values = Float64Array.from({ length:n },(_,i) => norm*trig(wave*(periodic ? i : i+0.5)));
    return { values,lambda:4*scale*Math.sin(wave/2)**2 };
  });
}

function green({ x,y,sx,sy },px,py) {
  const n = x*y, matrix = new Float64Array(n*n), basis = new Float64Array(n);
  const columns = modes(x,sx,px), rows = modes(y,sy,py);
  for (const a of columns) for (const b of rows) {
    const lambda = a.lambda+b.lambda;
    if (lambda === 0) continue;
    for (let j=0; j<y; j++) for (let i=0; i<x; i++) basis[i+x*j] = a.values[i]*b.values[j];
    for (let i=0; i<n; i++) {
      const factor = basis[i]/lambda;
      for (let j=0; j<n; j++) matrix[i*n+j] += factor*basis[j];
    }
  }
  return Float32Array.from(matrix);
}

const coarseShader = `
@group(0) @binding(0) var<storage,read> inverse: array<f32>;
@group(0) @binding(1) var<storage,read> rhs: array<f32>;
@group(0) @binding(2) var<storage,read_write> phi: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = arrayLength(&rhs);
  if (id.x >= n) { return; }
  var sum = 0.0;
  for (var j = 0u; j < n; j++) { sum += inverse[id.x*n+j]*rhs[j]; }
  phi[id.x] = sum;
}`;

const layout = `
struct Level {
  fine: vec2u, coarse: vec2u,
  scale: vec2f, wrap: vec2u,
  weights: vec3f,
}
@group(0) @binding(0) var<storage,read> level: Level;
`;

// Restrict residuals by area overlap. Integer endpoints in common units
// also handle odd sizes, where a parent can straddle three child cells.
const restrictionShader = layout + `
@group(0) @binding(1) var<storage,read> residual: array<f32>;
@group(0) @binding(2) var<storage,read_write> rhs: array<f32>;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = level.fine;
  let c = level.coarse;
  if (any(id.xy >= c)) { return; }
  let lo = id.xy*n;
  let hi = lo+n;
  let start = lo/c;
  let end = (hi+c-1u)/c;
  var sum = 0.0;
  for (var j = start.y; j < end.y; j++) {
    for (var i = start.x; i < end.x; i++) {
      let a = vec2u(i,j)*c;
      let overlap = min(a+c,hi) - max(a,lo);
      sum += f32(overlap.x*overlap.y)*residual[i+j*n.x];
    }
  }
  rhs[id.x+id.y*c.x] = sum/f32(n.x*n.y);
}`;

// Lagrange interpolation on the four consecutive coarse cell centres
// surrounding each fine coordinate, including reflected or periodic ghosts.
const prolongation = `
@group(0) @binding(4) var<storage,read> correction: array<f32>;
fn weights(t:f32) -> vec4f {
  let l = t*(1.0-t)/6.0;
  let a = (2.0-t)*l;
  let b = (1.0+t)*l;
  return vec4f(-a,1.0-t+2.0*a-b,t+2.0*b-a,-b);
}
fn interpolate(p: vec2u) -> f32 {
  let c = level.coarse;
  let s = (vec2f(p)+0.5)*vec2f(c)/vec2f(level.fine)-0.5;
  let q = vec2i(floor(s));
  let w = fract(s);
  let wx = weights(w.x);
  let wy = weights(w.y);
  let a = mapped(q-vec2i(1),c);
  let b = mapped(q,c);
  let d = mapped(q+vec2i(1),c);
  let e = mapped(q+vec2i(2),c);
  let iy = vec4u(a.y,b.y,d.y,e.y)*c.x;
  var result: vec4f;
  for (var j = 0u; j < 4u; j++) {
    result[j] = dot(wx,vec4f(correction[a.x+iy[j]],correction[b.x+iy[j]],
                             correction[d.x+iy[j]],correction[e.x+iy[j]]));
  }
  return dot(wy,result);
}`;

// Three Jacobi passes in a shared tile. Start with a halo of four,
// leaving one neighbour layer for evaluating the final residual.
// A periodic or even extension produces the same ghost values at each
// pass as reapplying the boundary condition after that pass.
function smoothShader(before) {
  function residual(src) {
    return `load[t] - dot(level.scale,vec2f(
      (${src}[t]-${src}[t-1u])+(${src}[t]-${src}[t+1u]),
      (${src}[t]-${src}[t-16u])+(${src}[t]-${src}[t+16u])))`;
  }
  function sweep(k,src,dst) {
    return `
  workgroupBarrier();
  for (var t = lane; t < 256u; t += 64u) {
    let p = vec2u(t%16u,t/16u);
    if (all(p >= vec2u(${k+1})) && all(p < vec2u(${15-k}))) {
      ${dst}[t] = ${src}[t] + level.weights[${k}]* (${residual(src)});
    }
  }`;
  }
  return layout + `
@group(0) @binding(1) var<storage,read> rhs: array<f32>;
@group(0) @binding(2) var<storage,read> src: array<f32>;
@group(0) @binding(3) var<storage,read_write> dst: array<f32>;
var<workgroup> load: array<f32,256>;
var<workgroup> a: array<f32,256>;
var<workgroup> b: array<f32,256>;

fn mapped(p: vec2i, n: vec2u) -> vec2u {
  if (all(p >= vec2i(0)) && all(p < vec2i(n))) { return vec2u(p); }
  // Only the four-cell halo can contribute to a valid result. Two
  // reflections or wraps suffice even on an axis of length three.
  let size = vec2i(n);
  let periodic = level.wrap != vec2u(0);
  var r = p;
  for (var k = 0; k < 2; k++) {
    r = select(r,select(-r-1,r+size,periodic),r < vec2i(0));
    r = select(r,select(2*size-1-r,r-size,periodic),r >= size);
  }
  return vec2u(clamp(r,vec2i(0),size-1));
}
${before ? '@group(0) @binding(4) var<storage,read_write> residual: array<f32>;' : prolongation}

@compute @workgroup_size(8,8)
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(global_invocation_id) id: vec3u,
        @builtin(workgroup_id) group: vec3u) {
  let n = level.fine;
  for (var t = lane; t < 256u; t += 64u) {
    let q = vec2i(group.xy*8u + vec2u(t%16u,t/16u))-4;
    let p = mapped(q,n);
    let k = p.x + p.y*n.x;
    load[t] = rhs[k];
    a[t] = src[k]${before ? '' : ' + interpolate(p)'};
  }
  ${sweep(0,'a','b')}
  ${sweep(1,'b','a')}
  ${sweep(2,'a','b')}
  workgroupBarrier();
  if (any(id.xy >= n)) { return; }
  let k = id.x + id.y*n.x;
  let t = lane%8u + 16u*(lane/8u) + 68u;
  dst[k] = b[t];
  ${before ? `residual[k] = ${residual('b')};` : ''}
}`;
}

function settings({ x,y,sx,sy },coarse,px,py) {
  const params = new Uint32Array(12);
  params.set([x,y,coarse.x,coarse.y]);
  params.set([Number(px),Number(py)],6);
  const data = new Float32Array(params.buffer);
  data.set([sx,sy],4);
  // Three Chebyshev roots for the upper part of the spectrum of
  // (-Laplacian)/(2*sx+2*sy). Lower modes go to the coarse grid.
  // Finish with the smallest relaxation factor to damp roundoff left
  // by the larger weights before computing the residual.
  const low = 0.35;
  for (let k=0; k<3; k++) {
    const r = 2+low+(2-low)*Math.cos(Math.PI*(2*k+1)/6);
    data[8+(k+2)%3] = 1/((sx+sy)*r);
  }
  return params;
}

/** Encode a fresh solve of -Laplacian(phi) = rhs, up to a constant. */
export async function createGPUMultigrid(ctx,grid,cycles = 4) {
  const levels = hierarchy(grid);
  if (!levels || !Number.isInteger(cycles) || cycles < 1 || cycles > 32) {
    throw new RangeError('Unsupported multigrid rectangle or cycle count');
  }
  const { px,py,n } = grid;
  const last = levels.pop(), matrix = ctx.buffer(green(last,px,py));
  const solve = await ctx.kernel(coarseShader,'Coarsest pressure inverse');
  const before = levels.length && await ctx.kernel(smoothShader(true),'Smooth and form residual');
  const restrict = levels.length && await ctx.kernel(restrictionShader,'Restrict residual');
  const after = levels.length && await ctx.kernel(smoothShader(false),'Interpolate and smooth');
  const stages = levels.map((grid,k) => {
    const coarse = levels[k+1] ?? last;
    const params = ctx.buffer(settings(grid,coarse,px,py));
    const bytes = grid.x*grid.y*4, small = coarse.x*coarse.y*4;
    return { params, work:ctx.buffer(bytes), residual:ctx.buffer(bytes),
      rhs:ctx.buffer(small), phi:ctx.buffer(small),
      x:Math.ceil(grid.x/8), y:Math.ceil(grid.y/8),
      cx:Math.ceil(coarse.x/8), cy:Math.ceil(coarse.y/8) };
  });

  function cycle(commands,rhs,phi,k) {
    if (k === stages.length) {
      solve(commands,[matrix,rhs,phi],Math.ceil(last.x*last.y/64));
      return;
    }
    const s = stages[k];
    if (k) ctx.clear(commands,phi);
    before(commands,[s.params,rhs,phi,s.work,s.residual],s.x,s.y);
    restrict(commands,[s.params,s.residual,s.rhs],s.cx,s.cy);
    cycle(commands,s.rhs,s.phi,k+1);
    after(commands,[s.params,rhs,s.work,phi,s.phi],s.x,s.y);
  }
  const iterations = stages.length ? cycles : 1;
  function encode(commands,rhs,phi,runCycles = iterations) {
    if (!Number.isInteger(runCycles) || runCycles < 1 || runCycles > iterations) {
      throw new RangeError('Invalid multigrid cycle budget');
    }
    if (rhs === phi || rhs?.size !== 4*n || phi?.size !== 4*n) {
      throw new RangeError('Expected distinct cell-centred RHS and potential buffers');
    }
    if (stages.length) ctx.clear(commands,phi);
    for (let i=0; i<runCycles; i++) cycle(commands,rhs,phi,0);
  }
  return Object.assign(encode,{ iterations });
}
