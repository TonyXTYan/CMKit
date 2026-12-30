// A unit-radius ring of equal masses with total mass 1 and G = 1.
// In the frame of the centre, opposite neighbours cancel tangentially.
// For an angular separation a, the squared chord d² = 4 sin²(a/2) gives
// a radial projection d²/2, so the sum below is the exact angular speed².
import { createCPUNBody, createWebGPUNBody } from '../js/gpu-nbody.js';
import { benchmarkSimulation } from '../js/gpu-timing.js';

function ring(count) {
  const dt = 0.001, softening = 0.08;
  let omega2 = 0;
  for (let i = 1; i < count; i++) {
    const d2 = 4*Math.sin(Math.PI*i/count)**2;
    omega2 += d2/(2*count*(d2+softening**2)**1.5);
  }
  const omega = Math.sqrt(omega2);
  function exact(t) {
    const q = [], v = [];
    // Incline the ring and translate its centre at constant velocity.
    for (let i = 0; i < count; i++) {
      const angle = 2*Math.PI*i/count + omega*t;
      const x = Math.cos(angle), y = Math.sin(angle);
      q.push([x+t/8, 0.6*y-t/4, 0.8*y+t/16]);
      v.push([-omega*y+1/8, 0.6*omega*x-1/4, 0.8*omega*x+1/16]);
    }
    return { q, v };
  }
  const initial = { m: Array(count).fill(1/count), ...exact(0), G: 1, softening, dt };
  return { initial, exact };
}

export async function benchmarkNBody(device, report = console.log) {
  // A partial workgroup, a single live lane in a second tile, and four full tiles.
  for (const count of [8,129,512]) {
    for (const gpu of [false,true]) {
      const { initial, exact } = ring(count);
      const label = gpu ? 'WebGPU gravity' : 'CPU gravity';
      const positionLimit = gpu ? 5e-6 : 3e-8, velocityLimit = gpu ? 2e-5 : 1e-8;
      let maxPositionError = 0, maxVelocityError = 0;
      function check(state, tick) {
        const t = tick*initial.dt;
        const expected = exact(t);
        for (let i = 0; i < count; i++) {
          for (let d = 0; d < 3; d++) {
            maxPositionError = Math.max(maxPositionError,Math.abs(state.q[i][d]-expected.q[i][d]));
            maxVelocityError = Math.max(maxVelocityError,Math.abs(state.v[i][d]-expected.v[i][d]));
          }
        }
        if (!(Math.abs(state.time-t) < 1e-12 && maxPositionError < positionLimit && maxVelocityError < velocityLimit)) {
          throw new Error(`${label} failed the ${count}-body orbit at tick ${tick} (${maxPositionError}, ${maxVelocityError})`);
        }
      }
      const timings = gpu
        ? await benchmarkSimulation(() => createWebGPUNBody(device,initial),{ device, check })
        : await benchmarkSimulation(() => createCPUNBody(initial),{ check });
      report({ label, count, maxPositionError, maxVelocityError, ...timings });
    }
  }
}
