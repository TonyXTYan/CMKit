import { createCPUDeformable, createWebGPUDeformable } from '../js/gpu-deformable.js';

const zero = [0,0,0];

export function cloth(w=6,h=5) {
  const positions = [], velocities = [], edges = [], triangles = [];
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const i = y*w+x;
    positions.push([0.1*x,0.1*(h-y),0]);
    velocities.push([0,0,0.2*Math.sin(x)*y/h]);
    if (x) edges.push([i-1,i]);
    if (y) edges.push([i-w,i]);
    if (x && y) {
      edges.push([i-w-1,i]);
      triangles.push([i-w-1,i-w,i],[i-w-1,i,i-1]);
    }
  }
  return { positions,velocities,edges,triangles,dt:0.01,masses:0.025,pinned:[0,w-1] };
}

// Two opposed pyramids with the same base winding have opposite signs.
// Their point masses are free to move perpendicular to the base.
export const pyramids = {
  positions:[zero,[1,0,0],[0,1,0],[0,0,1.2],[0,0,-1.2]],
  tetrahedra:[[0,1,2,3,1/6],[0,1,2,4,-1/6]],
  volumeCompliance:0.01/72,pinned:[0,1,2],masses:2,dt:0.1,acceleration:zero,
};

function check(ok,message) {
  if (!ok) throw new Error(message);
}
function error(a,b) {
  check(a.length === b.length,'Mismatched arrays');
  return a.reduce((max,x,i) => Math.max(max,typeof x === 'number' ? Math.abs(x-b[i]) : error(x,b[i])),0);
}
async function compare(device,options,ticks,dp=2e-6,dv=2e-5) {
  const cpu = createCPUDeformable(options);
  const gpu = await createWebGPUDeformable(device,options);
  try {
    const initial = await gpu.snapshot();
    check(initial.time===0 && initial.colours===cpu.snapshot().colours,'Incorrect deformable initial state');
    initial.positions[0][0] = NaN;
    cpu.step(ticks);
    await gpu.step(ticks);
    const state = await gpu.snapshot(), reference = cpu.snapshot();
    check(state.time===options.dt*ticks,'Incorrect deformable time');
    const position = error(state.positions,reference.positions);
    const velocity = error(state.velocities,reference.velocities);
    check(position<dp && velocity<dv,`Deformable state errors ${position}, ${velocity}`);
    return { state,position,velocity };
  } finally {
    cpu.destroy();
    gpu.destroy();
  }
}

async function rejected(device,options,reason) {
  const gpu = await createWebGPUDeformable(device,options);
  try {
    let caught = false;
    try { await gpu.step(2); } catch (e) { caught = reason.test(e.message); }
    check(caught,'Invalid deformable state accepted');
    caught = false;
    try { await gpu.snapshot(); } catch (e) { caught = /destroyed/.test(e.message); }
    check(caught,'Failed step left the deformable state usable');
  } finally {
    gpu.destroy();
  }
}

export async function validateDeformable(device) {
  const { state:spring } = await compare(device,{
    positions:[zero,[1.2,0,0]],masses:2,pinned:[0],edges:[[0,1,1,0.005]],dt:0.1,acceleration:zero,
  },1);
  check(Math.abs(spring.lengths[0]-1.1)<1e-6 && Math.abs(spring.elasticEnergy-1)<2e-6,
    'Incorrect implicit spring response');
  const { state:equilibrium } = await compare(device,{
    positions:[zero,[0,-1,0]],pinned:[0],dt:0.02,iterations:1,
    acceleration:[0,-10,0],edges:[[0,1]],distanceCompliance:0.001,
  },200);
  check(Math.abs(equilibrium.lengths[0]-1.01)<2e-6,'Stored multiplier altered equilibrium');
  const { state:solid } = await compare(device,pyramids,1);
  const volumeError = error(solid.volumes,[1.1/6,-1.1/6]);
  check(volumeError<1e-7 && Math.abs(solid.elasticEnergy-2)<5e-6,'Incorrect signed volume response');

  const free = {
    positions:[zero,[1,0.2,0],[-0.5,0.3,0.2],[0.3,0.1,0.8]],
    tetrahedra:[[0,1,2,3,0.04]],masses:[1,2,3,4],iterations:1,dt:0.1,acceleration:zero,
  };
  const { state:tetra } = await compare(device,free,1);
  check(error(tetra.momentum,zero)<2e-6 && error(tetra.angularMomentum,zero)<2e-6,
    'Free volume correction applied a net impulse or torque');

  const { state:impact } = await compare(device,{
    positions:[[0,0.05,0],[0,1,0]],velocities:[[2,-3,0],[1,0,0]],pinned:[1],
    dt:0.1,plane:{normal:[0,2,0]},
  },3);
  check(error(impact.velocities,[[2,0,0],[1,0,0]])<1e-6 && impact.maxError.plane<1e-7,
    'Incorrect contact or moving anchor');
  const { state:tether } = await compare(device,{
    positions:[zero,[1,0,0]],velocities:[[-0.2,0,0],zero],pinned:[0],
    edges:[[0,1]],dt:0.02,plane:{},
  },20);
  check(error(tether.positions,[[-0.08,0,0],[0.92,0,0]])<2e-6,'Tether missed moving anchor');

  const sheet = cloth();
  const coarse = createCPUDeformable({ ...sheet,iterations:1 });
  coarse.step(8);
  const { state,position,velocity } = await compare(device,{ ...sheet,iterations:12 },8,1e-5,2e-4);
  const residual = state.maxError;
  check(residual.distance<coarse.snapshot().maxError.distance/2 &&
    residual.area<coarse.snapshot().maxError.area/2,'Cloth did not converge');
  check(state.positions.some(p => Math.abs(p[2])>0.001),'Cloth did not move out of plane');
  coarse.destroy();

  // Exceeds the minimum shared memory budget, with multiple workgroups
  // solving the same colour and contact interacting with elastic forces.
  const large = await compare(device,{
    ...cloth(35,33),iterations:3,plane:{offset:0.099},
  },3,2e-5,5e-4);
  check(large.state.maxError.plane<2e-7,'Large sheet penetrated its support');
  await rejected(device,{ ...pyramids,velocities:[zero,zero,zero,[0,0,-20],zero] },/inverted/);
  await rejected(device,{ positions:[zero],velocities:[[0,-1,0]],pinned:[0],plane:{},dt:0.1 },/plane/);
  await rejected(device,{ positions:[zero],velocities:[[0,1e6,0]],acceleration:[0,1,0],dt:1 },/range/);
  return { volumeError,cloth:{ position,velocity,residual },
    largeCloth:{ position:large.position,velocity:large.velocity } };
}
