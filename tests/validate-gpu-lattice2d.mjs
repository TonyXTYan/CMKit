import { createLatticeBoltzmann2D } from '../js/lattice-boltzmann.js';
import { createWebGPULattice2D } from '../js/gpu-lattice2d.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

const difference = (a,b) => a.reduce((m,x,i) => Math.max(m,Math.abs(x-b[i])),0);

async function compare(device,options,batches,errors) {
  const cpu = createLatticeBoltzmann2D(options);
  const gpu = await createWebGPULattice2D(device,options);
  try {
    const initial = await gpu.snapshot();
    initial.u.fill(NaN);
    initial.solid.fill(1);
    for (const ticks of batches) {
      const expected = cpu.step(ticks);
      const result = await gpu.step(ticks);
      const a = cpu.snapshot(), b = await gpu.snapshot();
      for (const key of ['u','v','density','pressure']) {
        errors.field = Math.max(errors.field,difference(a[key],b[key]));
      }
      check(difference(a.solid,b.solid) === 0,'Changed solid mask');
      check(b.time === a.time && b.time === result.time,'Incorrect D2Q9 tick count');
      check(result.obstacleForce.every((f,i) => f === b.obstacleForce[i]),'Stale force');
      errors.force = Math.max(errors.force,difference(result.obstacleForce,expected.obstacleForce));
      if (options.inletSpeed === undefined) {
        errors.drift = Math.max(errors.drift,Math.abs(b.mass/initial.mass-1));
      }
      result.obstacleForce.fill(NaN);
    }
  } finally {
    gpu.destroy();
  }
}

async function acceleration(device,collision) {
  const sim = await createWebGPULattice2D(device,{ nx:13, ny:10, collision, periodic:[true,true],
    density:1.4, velocity:() => [0.01,0.02], acceleration:[0.0002,-0.0001] });
  try {
    await sim.step(75);
    const s = await sim.snapshot();
    check(s.u.every(x => Math.abs(x-0.025)<1e-6) && s.v.every(x => Math.abs(x-0.0125)<1e-6),
      'Incorrect forced momentum increment');
    check(s.density.every(x => Math.abs(x-1.4)<1e-6),'Uniform forcing changed density');
  } finally {
    sim.destroy();
  }
}

async function exchange(device,collision) {
  const sim = await createWebGPULattice2D(device,{ nx:14, ny:8, collision, periodic:[true,true],
    solid:(x,y) => Math.hypot(Math.min(x,14-x),y-4)<1.85, obstacleBoundary:'interpolated',
    velocity:(x,y) => [0.01+0.001*y,-0.003*x] });
  try {
    const a = await sim.snapshot(), impulse = [0,0];
    for (let i=0; i<32; i++) {
      const { obstacleForce } = await sim.step();
      obstacleForce.forEach((f,j) => impulse[j] += f);
    }
    const b = await sim.snapshot();
    const residual = difference(a.momentum,b.momentum.map((x,j) => x+impulse[j]));
    check(residual < 2e-5,'Momentum lost across a curved periodic boundary');
    return residual;
  } finally {
    sim.destroy();
  }
}

async function channel(device) {
  const nx = 5, ny = 8, force = 0.0002;
  const sim = await createWebGPULattice2D(device,{ nx,ny,acceleration:[force,0] });
  try {
    await sim.step(1600);
    const { u,v,mass,kinematicViscosity } = await sim.snapshot();
    const exact = Array.from(u,(_,k) => {
      const y = Math.floor(k/nx)+0.5;
      return force*y*(ny-y)/(2*kinematicViscosity);
    });
    const error = difference(u,exact);
    check(error<2e-6 && v.every(x => Math.abs(x)<1e-6),'Incorrect no-slip channel profile');
    check(Math.abs(mass/(nx*ny)-1)<1e-5,'Mass drift in D2Q9 channel');
    return error;
  } finally {
    sim.destroy();
  }
}

async function rejectUnstable(device) {
  const sim = await createWebGPULattice2D(device,{ nx:7,ny:8,periodic:[true,true],acceleration:[0.11,0] });
  try {
    let caught = false;
    try { await sim.step(6); } catch (error) { caught = error instanceof RangeError; }
    check(caught,'Unsafe lattice speed accepted');
    caught = false;
    try { await sim.snapshot(); } catch (error) { caught = /destroyed/.test(error.message); }
    check(caught,'Failed batch exposed invalid state');
  } finally {
    sim.destroy();
  }
}

export async function validateLattice2D(device) {
  const errors = { field:0, force:0, drift:0, exchange:0 };
  const base = { nx:32, ny:16, solid:(x,y) => Math.hypot(x-15,y-8)<3.2 };
  const velocity = (x,y) => [0.01+0.001*y,-0.003*x];
  for (const collision of ['bgk','trt']) {
    await acceleration(device,collision);
    await compare(device,{ ...base,collision,velocity,periodic:[true,true],density:1.2 },[0,1,17,257],errors);
    await compare(device,{ ...base,collision,obstacleBoundary:'interpolated',
      periodic:[false,true],inletSpeed:0.035 },[0,1,179],errors);
    // This mask adjoins a closed end, so the equilibrium pressure term
    // in the total obstacle force has a nonzero resultant.
    await compare(device,{ ...base,collision,velocity,obstacleBoundary:'interpolated',
      periodic:[false,false],solid:(x,y) => Math.hypot(x,y-5)<3.2 },[1,69],errors);
    errors.exchange = Math.max(errors.exchange,await exchange(device,collision));
  }
  // More than one reduction block of obstacle links. Every occupied
  // cardinal link has another solid behind it, requiring halfway fallback.
  await compare(device,{ nx:32, ny:16, periodic:[true,true], velocity,
    solid:(x,y) => (x+y)%2 === 0, obstacleBoundary:'interpolated' },[1,10],errors);
  check(errors.field<2e-5 && errors.force<2e-5 && errors.drift<1e-5,
    'D2Q9 GPU mismatch '+JSON.stringify(errors));
  await rejectUnstable(device);
  return { ...errors,channel:await channel(device) };
}
