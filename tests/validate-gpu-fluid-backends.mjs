import { createSimulation,compareSimulationStates } from '../js/gpu.js';

// Small cases with boundary conditions and materials that must survive
// selection. The CPU tests exercise these settings against the native APIs.
export const fluids = {
  particle: {
    positions:[[0.09,0.12]],velocities:[[-0.06,-0.08]],dt:0.002,
    planes:[{ normal:[0.6000003,0.8000004],offset:0.1,velocity:[0.2,0.1] }],
    bounds:[[-1,-1],[1,1]],spacing:0.1,method:'sph',gravity:0,capacity:4,
  },
  flow2d: {
    nx:8,ny:6,dt:0.002,kinematicViscosity:0.01,walls:{top:0.2},
    acceleration:(x,y,t) => [0.4*t,0],dye:(x,y) => x*y,diffusivity:0.002,
    solid:(x,y) => x>0.4 && x<0.6 && y<0.4,iterations:64,solver:'relaxation',
  },
  hybrid2d: {
    nx:6,ny:5,dt:0.004,spacing:0.05,method:'flip',flipRatio:0.65,
    periodic:[true,true],acceleration:[0,0],iterations:40,
    positions:[[0.999,0.26],[0.25,0.47],[0.31,0.53]],
    velocities:[[0.2,0.1],[0.2,0.1],[0.2,0.1]],
  },
  lattice2d: {
    nx:10,ny:6,periodic:[false,true],inletSpeed:0.03,collision:'trt',
    solid:(x,y) => Math.hypot(x-5,y-3)<1.4,obstacleBoundary:'interpolated',
  },
  lattice3d: {
    nx:6,ny:6,nz:5,smagorinsky:0.15,periodic:[true,false,true],
    solid:(x,y,z) => Math.hypot(x-3,y-3,z-2.5)<1,
    velocity:(x,y) => [0.01*Math.sin(y),0.005*Math.cos(x),0],
  },
  shallow: {
    nx:8,ny:4,dt:0.001,bed:(x,y) => 0.2*y,depth:x => 1+0.05*Math.cos(2*Math.PI*x),
    periodic:[true,false],velocity:() => [0.1,0],manning:0.02,order:2,
  },
  euler: {
    nx:10,ny:4,dt:0.001,method:'hlle',order:2,
    initial:() => ({density:1,pressure:1,velocity:[0.04,0]}),
    solid:(x,y) => x>0.4 && x<0.6 && y<0.4,
    boundaries:{left:{density:1,pressure:1,velocity:[0.04,0]},right:'outflow',top:'wall',bottom:'wall'},
  },
};

export async function validateFluidBackends(device) {
  const ratios = {};
  for (const [kind,options] of Object.entries(fluids)) {
    const cpu = await createSimulation(kind,options,{backend:'cpu'});
    let gpu, peak = 0, total = 0;
    try {
      gpu = await createSimulation(kind,options,{backend:'webgpu',device});
      if (cpu.backend!=='cpu' || gpu.backend!=='webgpu') throw new Error('Unexpected fluid backend');
      for (const ticks of [0,3,0,1]) {
        await cpu.step(ticks);
        await gpu.step(ticks);
        total += ticks;
        const a = await cpu.snapshot(), b = await gpu.snapshot();
        if (b.time!==total*(options.dt ?? 1) || Math.abs(a.time-b.time)>1e-14) {
          throw new Error(kind+' tick conversion error');
        }
        const result = compareSimulationStates(kind,a,b);
        if (!result.ok) throw new Error(kind+' failed parity in '+result.field);
        peak = Math.max(peak,result.maxRatio);
      }
    } finally {
      cpu.destroy();
      gpu?.destroy();
    }
    ratios[kind] = peak;
  }
  return ratios;
}
