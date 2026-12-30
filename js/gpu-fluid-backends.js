// Adapt the time units of the existing solvers without replacing their
// integrators or sampling a caller's fields before a backend is created.
import { createParticleFluid } from './particle-fluid.js';
import { createFlow2D } from './flow2d.js';
import { createHybridFluid2D } from './hybrid-fluid.js';
import { createLatticeBoltzmann2D } from './lattice-boltzmann.js';
import { createLatticeBoltzmann3D } from './lattice3d.js';
import { createShallowWater } from './shallow-water.js';
import { createEulerFlow } from './euler-flow.js';
import { createWebGPUParticleFluid } from './gpu-particle-fluid.js';
import { createWebGPUFlow2D } from './gpu-flow2d.js';
import { createWebGPUHybridFluid2D } from './gpu-hybrid.js';
import { createWebGPULattice2D } from './gpu-lattice2d.js';
import { createWebGPULattice3D } from './lattice-webgpu.js';
import { createWebGPUShallowWater } from './gpu-shallow.js';
import { createWebGPUEulerFlow } from './gpu-euler.js';
import { finite, nonnegative } from './fluid-values.js';

// Several native factories destructure only the keys they use. Check these
// explicitly here so a misspelt or inapplicable physical input cannot vanish.
const grid = ['nx','ny','width','height','periodic','dt'];
const lattice = ['nx','ny','periodic','density','velocity','solid','relaxationTime','acceleration','obstacleBoundary'];
const solvers = {
  particle: {
    cpu:createParticleFluid, webgpu:createWebGPUParticleFluid,
    keys:['positions','velocities','spacing','method','density','gravity','soundSpeed',
      'artificialViscosity','kinematicViscosity','surfaceTension','bounds','planes','dt'],
    cpuOnly:['boundaries','maxWallSpeed','maxStep','maxIterations','densityTolerance','divergenceTolerance'],
    tuning:['capacity','iterations'],
  },
  flow2d: {
    cpu:createFlow2D, webgpu:createWebGPUFlow2D,
    keys:[...grid,'velocity','dye','solid','density','kinematicViscosity','diffusivity','acceleration',
      'walls','advection','tolerance'],
    cpuOnly:['maxIterations'], tuning:['solver','iterations','cycles'],
  },
  hybrid2d: {
    cpu:createHybridFluid2D, webgpu:createWebGPUHybridFluid2D,
    keys:[...grid,'positions','velocities','affine','method','spacing','density','acceleration',
      'flipRatio','tolerance'],
    cpuOnly:['maxIterations','maxStep'], tuning:['solver','iterations'],
  },
  lattice2d: {
    cpu:createLatticeBoltzmann2D, webgpu:createWebGPULattice2D,
    keys:[...lattice,'collision','inletSpeed'],
  },
  lattice3d: {
    cpu:createLatticeBoltzmann3D, webgpu:createWebGPULattice3D,
    keys:[...lattice,'nz','smagorinsky'],
  },
  shallow: {
    cpu:createShallowWater, webgpu:createWebGPUShallowWater,
    keys:[...grid,'gravity','depth','velocity','bed','manning','dryTolerance','order'],
    cpuOnly:['maxStep'],
  },
  euler: {
    cpu:createEulerFlow, webgpu:createWebGPUEulerFlow,
    keys:['nx','ny','nz','width','height','depth','dt','initial','solid','boundaries','gamma',
      'method','order','cfl'],
    cpuOnly:['maxStep'],
  },
};

function keys(value,allowed,kind) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected '+kind+' options');
  }
  for (const name of Object.keys(value)) {
    if (!allowed.includes(name)) throw new RangeError('Unsupported '+kind+' option '+name);
  }
}

function components(row,d) {
  if (![2,3].includes(d) || row?.length!==d || !(Array.isArray(row) || ArrayBuffer.isView(row))) {
    throw new RangeError('Invalid particle plane vector');
  }
  return Array.from(row,finite);
}

function particleOptions(input) {
  const { planes = [], boundaries = [], ...options } = input;
  if (!Array.isArray(boundaries)) throw new RangeError('Expected particle boundary callbacks');
  options.boundaries = boundaries.slice();
  const d = options.positions?.[0]?.length;
  let maxSpeed = 0;
  for (const plane of planes) {
    const raw = components(plane.normal,d), length = Math.hypot(...raw);
    if (Math.abs(length-1)>1e-6) throw new RangeError('Expected a unit particle plane normal');
    const normal = raw.map(x => x/length);
    const offset = finite(plane.offset);
    const velocity = plane.velocity === undefined ? undefined : components(plane.velocity,d);
    const speed = velocity ? finite(velocity.reduce((s,v,i) => s+v*normal[i],0)) : 0;
    maxSpeed = Math.max(maxSpeed,Math.abs(speed));
    options.boundaries.push((point,time) => ({
      distance:point.reduce((s,x,i) => s+x*normal[i],-offset)-time*speed,
      normal,velocity,
    }));
  }
  if (options.maxWallSpeed === undefined) options.maxWallSpeed = maxSpeed;
  if (maxSpeed>nonnegative(options.maxWallSpeed)*(1+1e-9)) throw new RangeError('Plane exceeds maxWallSpeed');
  // The CPU accepts ordinary rows and Float64Array. The GPU also accepts
  // other typed rows, including positions restored from float32 snapshots.
  for (const key of ['positions','velocities','bounds']) {
    if (Array.isArray(options[key])) {
      options[key] = options[key].map(row => ArrayBuffer.isView(row) ? Array.from(row) : row);
    }
  }
  return options;
}

function tickAdapter(sim,dt,walls,gravity=9.81) {
  let ticks = 0, closed = false, momentum, before, duration;
  function active() {
    if (closed) throw new Error('Fluid simulation has been destroyed');
  }
  function step(count=1) {
    active();
    if (!Number.isSafeInteger(count) || count<0 || !Number.isSafeInteger(ticks+count)) {
      throw new RangeError('Expected a non-negative, safe number of ticks');
    }
    if (!count) return;
    try {
      // Particle wall impulse spans the entire public batch on the GPU.
      // Use momentum balance to avoid one CPU density snapshot per tick.
      before = walls && count>1 ? momentum ?? sim.snapshot().momentum : null;
      momentum = null;
      if (dt === undefined) sim.step(count);
      else {
        duration = count*dt;
        for (let i=0; i<count; i++) sim.step(dt);
      }
      ticks += count;
    } catch (error) {
      closed = true;
      throw error;
    }
  }
  function snapshot() {
    active();
    const state = sim.snapshot();
    if (walls) {
      momentum = state.momentum.slice();
      if (before) {
        state.wallImpulse = before.map((p,k) =>
          finite(p-momentum[k]-(k===1 ? state.mass*gravity*duration : 0)));
      }
    }
    return state;
  }
  return { step,snapshot,destroy() { closed = true; } };
}

/** Internal factories for profileSimulation and createSimulation. */
export function fluidFactories(kind,options) {
  if (typeof kind!=='string' || !Object.hasOwn(solvers,kind)) throw new RangeError('Unknown fluid solver');
  const { cpu,webgpu,keys:common,cpuOnly=[],tuning=[] } = solvers[kind];
  keys(options,[...common,...cpuOnly,...tuning],kind);
  options = { ...options };
  if (common.includes('dt') && !(Number.isFinite(options.dt) && options.dt>0)) {
    throw new RangeError(kind+' requires positive dt in seconds');
  }
  if (kind==='flow2d' && options.walls!==undefined) {
    keys(options.walls,['left','right','bottom','top'],'flow2d walls');
  }
  if (kind==='particle' && options.planes!==undefined) {
    if (!Array.isArray(options.planes)) throw new TypeError('Expected a list of particle planes');
    for (const p of options.planes) keys(p,['normal','offset','velocity'],'particle plane');
  }
  return {
    cpu() {
      const { dt,...fields } = options;
      for (const key of tuning) delete fields[key];
      const args = kind==='particle' ? particleOptions(fields) : fields;
      const walls = kind==='particle' && !!(args.bounds || args.boundaries.length);
      return tickAdapter(cpu(args),dt,walls,args.gravity);
    },
    async webgpu(device) {
      const fields = { ...options };
      for (const key of cpuOnly) {
        if (fields[key]!==undefined) throw new RangeError(kind+' WebGPU does not support '+key);
        delete fields[key];
      }
      return webgpu(device,fields);
    },
  };
}
