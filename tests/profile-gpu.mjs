// Deterministic fixtures shared by the script and browser profile runners.
// Build new arrays for each request so a caller can vary a case in isolation.
import { prepareBottle } from '../js/bottle3d-body.js';
import { cloth } from './validate-gpu-deformable.mjs';

const list = (length,f) => Array.from({ length },(_,i) => f(i));

const cases = {
  nbody() {
    const count = 257;
    const q = list(count,i => {
      const a = 2*Math.PI*i/count;
      return [Math.cos(a),0.6*Math.sin(a),0.8*Math.sin(a)];
    });
    const v = q.map(([x,y]) => [-y/0.6,0.6*x,0.8*x]);
    return { description:'Inclined ring with softened gravity', count,
      options:{ m:Array(count).fill(1/count), q, v, G:1, softening:0.08, dt:0.001 } };
  },
  boris() {
    const count = 1025;
    const q = list(count,i => [0.5,-i/256,0]);
    const v = list(count,i => [1,i/2048,-0.5]);
    return { description:'Positive, negative and neutral particles in uniform fields', count,
      options:{ q,v,chargeToMass:list(count,i => i%3-1), magnetic:[0.5,-0.25,0.75],
        electric:[0.25,0,1], dt:1/128 } };
  },
  bottle3d() {
    // A gentle rotation keeps particle-by-particle comparisons meaningful
    // over the default half-second sample. See docs/gpu-profile.md.
    const options = { method:'pbf', columns:5, fill:0.35, omega:[0,0,2] };
    return { description:'PBF bottle in flight at 35% fill', count:prepareBottle(options).count, options };
  },
  particle() {
    const spacing = 0.01;
    const positions = list(64,i => list(3,k => (Math.floor(i/4**k)%4+0.5)*spacing));
    return { description:'3D SPH water column in a box', count:positions.length,
      options:{ positions,spacing,method:'sph',gravity:9.81,
        bounds:[[0,0,0],[0.08,0.08,0.08]],dt:0.00025 } };
  },
  flow2d() {
    const k = 2*Math.PI;
    return { description:'Periodic Taylor–Green vortex carrying dye',
      options:{ nx:16, ny:16, dt:0.001, kinematicViscosity:0.02, periodic:[true,true],
        velocity:(x,y) => [Math.sin(k*x)*Math.cos(k*y),-Math.cos(k*x)*Math.sin(k*y)],
        dye:(x,y) => Math.exp(-80*((x-0.3)**2+(y-0.6)**2)) } };
  },
  hybrid2d() {
    const positions = list(96,i => [(i%8+0.5)/20,(Math.floor(i/8)+0.5)/20]);
    return { description:'APIC dam release', count:positions.length,
      options:{ nx:10,ny:10,dt:0.005,method:'apic',positions } };
  },
  lattice2d() {
    return { description:'D2Q9 flow past an interpolated circular obstacle',
      options:{ nx:32,ny:16,collision:'trt',obstacleBoundary:'interpolated',
        periodic:[false,true],inletSpeed:0.035,solid:(x,y) => Math.hypot(x-15,y-8)<3.2 } };
  },
  lattice3d() {
    return { description:'D3Q19 flow around a sphere with Smagorinsky viscosity',
      options:{ nx:16,ny:12,nz:10,smagorinsky:0.18,periodic:[true,false,false],
        velocity:(x,y,z) => [0.01*Math.cos(y),0.02*Math.sin(z),0.03*Math.cos(x)],
        solid:(x,y,z) => Math.hypot(x-7,y-4,z-5)<2,acceleration:[1e-5,-1e-6,0] } };
  },
  shallow() {
    return { description:'Periodic oblique shallow-water wave',
      options:{ nx:21,ny:13,width:2,periodic:[true,true],order:2,dt:0.002,
        depth:(x,y) => 1+0.1*Math.cos(Math.PI*(x+2*y)),velocity:(x,y) => [0.1*y,x/4] } };
  },
  euler() {
    return { description:'Sod shock tube with second-order HLLC fluxes',
      options:{ nx:100,method:'hllc',order:2,dt:0.001,
        initial:x => ({ density:x<0.5 ? 1 : 0.125,pressure:x<0.5 ? 1 : 0.1,velocity:[0] }) } };
  },
  chain() {
    const count = 1025;
    return { description:'Heterogeneous fixed-end spring chain', count,
      options:{ x:list(count,i => Math.sin(0.123*i)),v:list(count,i => Math.cos(0.41*i)),
        mass:list(count,i => 1+(i%5)/7),spring:list(count+1,i => 1+(i%7)/5),dt:0.025 } };
  },
  rigid() {
    const bodies = [], joints = [];
    for (let i=0; i<8; i++) {
      const speed = 0.5+i/8;
      bodies.push({ type:'fixed', position:[0,0,i] },
        { mass:2, position:[1,0,i], velocity:[0,speed,0], omega:[0,0,speed] });
      joints.push({ type:'hinge', a:2*i,b:2*i+1, anchorB:[-1,0,0], axisA:[0,0,1], axisB:[0,0,1] });
    }
    return { description:'Eight independent rigid rotors on offset hinges', count:bodies.length,
      options:{ bodies,joints,dt:0.01 } };
  },
  deformable() {
    const options = { ...cloth(6,5), iterations:6 };
    return { description:'Pinned XPBD sheet with edge and area constraints', count:options.positions.length, options };
  },
};

function validateKind(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(cases,kind)) throw new RangeError('Unknown profile case');
}

export function profileCase(kind) {
  validateKind(kind);
  return cases[kind]().options;
}

export async function profileSuite({
  device, wasm, report = console.log, kinds = Object.keys(cases), warmup = 1, samples = 5, batch = 4,
} = {}) {
  if (!Array.isArray(kinds) || typeof report !== 'function') throw new TypeError('Expected case names and a reporter');
  for (const kind of kinds) validateKind(kind);
  const { profileSimulation } = await import('../js/gpu-selection.js');
  const rows = [];
  for (const kind of kinds) {
    const { description,count,options } = cases[kind]();
    const profile = await profileSimulation(kind,options,{ device,warmup,samples,batch,
      ...(kind === 'bottle3d' ? { wasm } : {}) });
    const shape = [options.nx,options.ny,options.nz].filter(n => n !== undefined);
    const ticks = (warmup+samples)*(batch+1);
    const dt = options.dt ?? (kind === 'bottle3d' ? 1/60 : 1);
    const scenario = { description, ...(shape.length ? { shape } : {}), ...(count ? { count } : {}),
      dt,ticks,duration:ticks*dt,units:kind.startsWith('lattice') ? 'lattice ticks' : 's' };
    const row = { kind,scenario,profile };
    rows.push(row);
    await report(row);
  }
  return rows;
}
