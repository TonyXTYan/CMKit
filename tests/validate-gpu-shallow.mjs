import { createWebGPUShallowWater } from '../js/gpu-shallow.js';
import { createShallowWater } from '../js/shallow-water.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function difference(a,b) {
  return a.reduce((peak,x,k) => Math.max(peak,Math.abs(x-b[k])),0);
}

async function evolve(device,options,ticks) {
  const sim = await createWebGPUShallowWater(device,options);
  try {
    await sim.step(0);
    const initial = await sim.snapshot();
    await sim.step(ticks);
    const s = await sim.snapshot();
    check(s.time === ticks*options.dt && s.substeps === ticks,'Shallow-water step count');
    check(s.depth.every(h => h>=0 && Number.isFinite(h)),'Invalid depth');
    return { initial,s };
  } finally {
    sim.destroy();
  }
}

async function lake(device) {
  const bed = (x,y) => Math.sin(6*x)*Math.cos(8*y)+(x>0.6 ? 0.1 : 0);
  const { initial,s } = await evolve(device,{ nx:31,ny:16,bed,
    depth:(x,y) => Math.max(0,0.37-bed(x,y)),dt:0.001 },200);
  const errors = { depth:difference(initial.depth,s.depth),u:difference(initial.u,s.u),v:difference(initial.v,s.v) };
  check(Math.max(errors.depth,errors.u,errors.v) < 2e-6,'Lake at rest developed motion');
  return errors;
}

async function drag(device) {
  const options = { nx:8,ny:4,periodic:[true,true],manning:0.04,
    depth:() => 1.25,velocity:() => [1.5,2],dt:0.002 };
  const { s } = await evolve(device,options,100);
  const ratio = 1/(1+0.2*9.81*options.manning**2*2.5/1.25**(4/3));
  const errors = { x:Math.abs(s.u[0]-1.5*ratio),y:Math.abs(s.v[0]-2*ratio) };
  check(Math.max(errors.x,errors.y)<2e-5,'Manning decay mismatch');
  return errors;
}

async function wave(device,order) {
  const options = { nx:21,ny:13,width:2,periodic:[true,true],order,
    depth:(x,y) => 1+0.1*Math.cos(Math.PI*(x+2*y)),velocity:(x,y) => [0.1*y,x/4],dt:0.002 };
  const { initial,s } = await evolve(device,options,50);
  const cpu = createShallowWater(options);
  for (let i=0; i<50; i++) cpu.step(options.dt);
  const ref = cpu.snapshot();
  const errors = { depth:difference(ref.depth,s.depth),u:difference(ref.u,s.u),v:difference(ref.v,s.v),
    volume:s.volume-initial.volume,momentum:difference(initial.momentum,s.momentum) };
  check(Math.max(...Object.values(errors).map(Math.abs))<5e-6 && s.energy < initial.energy,
    'Periodic wave drift or CPU mismatch');
  return errors;
}


// Rankine-Hugoniot shock matched to the left rarefaction (Stoker).
// With no downstream water use Ritter's rarefaction to a dry front.
function damReference(right) {
  const g = 9.81, c = Math.sqrt(g);
  const fan = s => (2*c-s)**2/(9*g);
  if (!right) return s => s < -c ? 1 : s < 2*c ? fan(s) : 0;
  let low = right, high = 1;
  for (let k=0; k<60; k++) {
    const h = (low+high)/2;
    const rarefaction = 2*(c-Math.sqrt(g*h));
    const shock = (h-right)*Math.sqrt(g/2*(1/h+1/right));
    if (rarefaction > shock) low = h;
    else high = h;
  }
  const h = (low+high)/2, u = 2*(c-Math.sqrt(g*h));
  const head = u-Math.sqrt(g*h), front = h*u/(h-right);
  return s => s < -c ? 1 : s < head ? fan(s) : s < front ? h : right;
}

async function dam(device,right) {
  const exact = damReference(right), errors = [];
  for (const nx of [80,160,320]) {
    const ticks = 5*nx/4, dt = 0.5/ticks;
    const { s } = await evolve(device,{ nx,width:10,depth:x => x<5 ? 1 : right,dt },ticks);
    const mean = s.depth.reduce((sum,h,i) =>
      sum+Math.abs(h-exact(((i+0.5)*s.dx-5)/s.time)),0)/nx;
    const volumeError = s.volume-5*(1+right);
    check(Math.abs(volumeError) < 5e-6 && mean < 0.009 &&
      (!errors.length || mean < errors.at(-1).mean/1.7),'Dam-break convergence or conservation failure');
    errors.push({ nx,mean,volumeError });
  }
  return errors;
}

async function shoreline(device) {
  const options = { nx:18,ny:18,order:1,depth:(x,y) => x+y<0.5 ? 1 : 0,dt:0.001 };
  const { initial,s } = await evolve(device,options,60);
  let symmetry = 0;
  for (let j=0; j<s.ny; j++) for (let i=0; i<s.nx; i++) {
    const k = i+s.nx*j, t = j+s.nx*i;
    symmetry = Math.max(symmetry,Math.abs(s.depth[k]-s.depth[t]),Math.abs(s.u[k]-s.v[t]));
  }
  check(symmetry < 5e-5 && Math.abs(s.volume-initial.volume) < 1e-6,'Shoreline symmetry or volume drift');
  return { symmetry,volume:s.volume-initial.volume };
}

async function mixed(device) {
  const options = { nx:39,ny:28,width:2,periodic:[true,false],dt:0.0008,manning:0.02,
    bed:(x,y) => 0.3*Math.sin(Math.PI*x)*y+(y>0.6 ? 0.2 : 0),
    depth:(x,y) => 0.9+0.1*Math.cos(2*Math.PI*(x+y)),velocity:(x,y) => [y/4,x/5] };
  const { initial,s } = await evolve(device,options,20);
  const cpu = createShallowWater(options);
  for (let i=0; i<20; i++) cpu.step(options.dt);
  const ref = cpu.snapshot();
  const error = Math.max(difference(ref.depth,s.depth),difference(ref.u,s.u),difference(ref.v,s.v));
  check(error < 1e-5 && Math.abs(s.volume-initial.volume) < 1e-6 &&
    Math.abs(s.energy-ref.energy) < 1e-5 && Math.abs(s.maxFroude-ref.maxFroude) < 1e-5,
    'Bed, friction and mixed boundary mismatch');
  return error;
}

async function guards(device) {
  // Directional maxima occur in separate cells on different stripes.
  // Either maximum alone would pass the Courant check.
  const excessive = await createWebGPUShallowWater(device,{
    nx:33,ny:33,depth:() => 1,dt:0.00075,
    velocity:(x,y) => x<1/33 && y<1/33 ? [3,0] : x>32/33 && y>32/33 ? [0,3] : [0,0],
  });
  try {
    let failed = false, closed = false;
    try { await excessive.step(); } catch (e) { failed = /Courant/.test(e.message); }
    try { await excessive.snapshot(); } catch (e) { closed = /destroyed/.test(e.message); }
    check(failed && closed,'Accepted an excessive combined Courant number');
  } finally {
    excessive.destroy();
  }
  const dry = await createWebGPUShallowWater(device,{ nx:5,depth:() => 0,dt:1 });
  try {
    const first = await dry.snapshot();
    first.depth.fill(1);
    first.bed.fill(1);
    await dry.step(2);
    const result = await dry.snapshot();
    check(result.volume === 0 && result.bed.every(h => h===0) && result.maxFroude === 0,
      'Dry state or snapshot isolation failure');
  } finally {
    dry.destroy();
  }
}

export async function validateShallowWater(device) {
  await guards(device);
  return { lake:await lake(device),drag:await drag(device),wave1:await wave(device,1),wave2:await wave(device,2),
    mixed:await mixed(device),shore:await shoreline(device),dry:await dam(device,0),wet:await dam(device,0.15) };
}
