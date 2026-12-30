import { createWebGPUEulerFlow } from '../js/gpu-euler.js';
import { createEulerFlow, gasRiemann } from '../js/euler-flow.js';

const gas = (density,pressure,...velocity) => ({ density, pressure, velocity });
const left = gas(1,1,0), right = gas(0.125,0.1,0);
const fields = ['density','pressure','energy','u','v','w'];

function check(ok,message) {
  if (!ok) throw new Error(message);
}

async function run(device,options,ticks) {
  const sim = await createWebGPUEulerFlow(device,options);
  try {
    const start = await sim.snapshot();
    await sim.step(ticks);
    const end = await sim.snapshot();
    check(end.time === ticks*options.dt && end.substeps === ticks,'Wrong gas time or tick count');
    for (let i=0; i<end.solid.length; i++) {
      if (end.solid[i]) check(fields.every(key => end[key][i] === 0),'Gas inside a solid');
      else check(end.density[i] > 0 && end.pressure[i] > 0,'Loss of gas positivity');
    }
    return { start,end };
  } finally {
    sim.destroy();
  }
}

async function sod(device) {
  const exact = gasRiemann(left,right);
  const results = [];
  for (const method of ['hllc','hlle']) {
    let last = Infinity;
    for (const nx of [100,200,400]) {
      const options = { nx, method, dt:0.1/nx, initial:x => x < 0.5 ? left : right };
      const { end } = await run(device,options,2*nx);
      const { dx, time, density, pressure, u, mass, momentum, totalEnergy } = end;
      let dr = 0, dp = 0, du = 0, shock = 0, jump = 0;
      for (let i=0; i<nx; i++) {
        const q = exact.sample(((i+0.5)*dx-0.5)/time);
        dr += Math.abs(density[i]-q.density)/nx;
        dp += Math.abs(pressure[i]-q.pressure)/nx;
        du += Math.abs(u[i]-q.velocity[0])/nx;
        if (i*dx > 0.75 && pressure[i-1]-pressure[i] > jump) {
          shock = i*dx;
          jump = pressure[i-1]-pressure[i];
        }
      }
      check(Math.abs(shock-0.5-time*exact.right.head) < 2*dx,'Incorrect shock speed');
      check(dr < last/1.6 && dr < 0.65*dx && dp < 0.4*dx && du < 1.1*dx,'Sod convergence');
      check(Math.abs(mass-0.5625) < 1e-6 && Math.abs(totalEnergy-1.375) < 1e-6 &&
        Math.abs(momentum[0]-0.9*time) < 1e-6,'Tube pressure impulse or conservation');
      last = dr;
      results.push({ method,nx,dr,dp,du,shock });
    }
  }
  return results;
}

// Compare equal physical ticks with the independent double-precision path.
// Scale each field by its largest absolute reference value or one SI unit.
async function compare(device,options,ticks) {
  const cpu = createEulerFlow(options);
  const result = await run(device,options,ticks);
  for (let i=0; i<ticks; i++) cpu.step(options.dt);
  const ref = cpu.snapshot();
  let error = 0;
  for (const key of fields) {
    const scale = Math.max(1,...ref[key].map(Math.abs));
    ref[key].forEach((x,i) => { error = Math.max(error,Math.abs(result.end[key][i]-x)/scale); });
  }
  check(error < 2e-5,'Maximum scaled gas field error '+error);
  return result;
}

async function multidimensional(device) {
  const shear = await compare(device,{ nx:12, ny:8, dt:0.004,
    initial:x => x < 0.5 ? gas(1,2,0,1) : gas(4,2,0,-1) },12);
  for (const key of fields) {
    check(shear.end[key].every((x,i) => x === shear.start[key][i]),'HLLC smoothed a stationary shear');
  }
  const sealed = await compare(device,{ nx:20, ny:12, dt:0.005,
    boundaries:{ left:'wall', right:'wall', top:'wall', bottom:'wall' },
    solid:(x,y) => x > 0.45 && x < 0.55 && y < 0.75, initial:() => gas(1,1,0.5,0) },20);
  check(Math.max(...sealed.end.pressure) > 1.4,'Missing reflected wave');

  const boundaries = Object.fromEntries(['left','right','bottom','top','back','front'].map(k => [k,'periodic']));
  const pulse = await compare(device,{ nx:9, ny:6, nz:5, width:1.4, height:1.2, depth:0.6, dt:0.004,
    boundaries, initial:(x,y,z) => gas(1+x/4,1+z,0.2*y,-0.1+x/4,0.4*y-z) },20);
  for (const { start,end } of [sealed,pulse]) {
    check(Math.abs(start.mass-end.mass) < 1e-6 && Math.abs(start.totalEnergy-end.totalEnergy) < 1e-6,
      'Lost mass or energy in a closed domain');
  }
  check(pulse.end.momentum.every((v,i) => Math.abs(v-pulse.start.momentum[i]) < 1e-6),'Periodic momentum drift');
  check(pulse.end.w.some((v,i) => Math.abs(v-pulse.start.w[i]) > 0.01),'Missing z dynamics');

  await compare(device,{ nx:7, ny:5, nz:4, dt:0.008, method:'hlle', order:1,
    solid:(x,y,z) => x < 0.3 && z > 0.5 && y < 0.3,
    boundaries:{ top:'periodic', bottom:'periodic', back:'wall', front:gas(1.5,0.9,0,0.1,-0.2),
      left:'wall', right:'wall' },
    initial:(x,y,z) => gas(1+y/4,1+x,0.2*x,-0.1+z/4,0.4*z-y) },16);

  // A z-normal tube should reproduce a one-dimensional solution in
  // every transverse slice. Compare against a 1D reference at γ = 5/3.
  const gamma = 5/3, dt = 0.004;
  const { end } = await run(device,{ nx:3, ny:4, nz:16, gamma, dt,
    initial:(x,y,z) => z < 0.5 ? gas(1,1,0,0,0) : gas(0.125,0.1,0,0,0) },12);
  const one = createEulerFlow({ nx:16, gamma, initial:x => x < 0.5 ? left : right });
  for (let t=0; t<12; t++) one.step(dt);
  const ref = one.snapshot();
  end.w.forEach((value,k) => {
    const j = Math.floor(k/12);
    check(end.u[k] === 0 && end.v[k] === 0 && Math.abs(value-ref.u[j]) < 1e-5 &&
      Math.abs(end.density[k]-ref.density[j]) < 1e-5,'Broken planar symmetry');
  });
}

async function forcing(device) {
  const inlet = { nx:12, boundaries:{ left:gas(1,1,10) }, initial:() => left };
  const { end } = await compare(device,{ ...inlet, dt:0.001 },35);
  check(end.maxMach > 1,'Missing supersonic inflow');
  // The initial contact pressure estimate is negative, so HLLC must
  // fall back to HLLE at the central interface of this expansion.
  const expansion = { nx:32, dt:0.002, initial:x => gas(1,0.4,x < 0.5 ? -2 : 2) };
  await compare(device,expansion,35);
  await compare(device,{ ...expansion, method:'hlle', order:1 },35);
  await compare(device,{ nx:32, dt:0.0001, initial:x => gas(1,x < 0.5 ? 1000 : 0.01,0) },60);

  for (const [options,pattern] of [
    [{ ...inlet, dt:0.01 },/CFL/],
    [{ ...inlet, dt:0.001, boundaries:{ left:gas(1,1e10,0) } },/positivity/],
  ]) {
    const sim = await createWebGPUEulerFlow(device,options);
    try {
      let rejected = false;
      try { await sim.step(); } catch (e) { rejected = e instanceof RangeError && pattern.test(e.message); }
      check(rejected,'Unsafe stage accepted for '+pattern);
      try { await sim.snapshot(); } catch (e) { if (/destroyed/.test(e.message)) continue; throw e; }
      throw new Error('Failed gas simulation remained usable');
    } finally {
      sim.destroy();
    }
  }
}

export async function validateEuler(device) {
  await multidimensional(device);
  await forcing(device);
  return sod(device);
}
