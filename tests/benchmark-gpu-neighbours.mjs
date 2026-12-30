import { benchmarkSimulation, createGPUContext, createGPUNeighbours } from '../js/gpu.js';

// A simple cubic lattice has six face neighbours in the interior.
// At the boundary each missing face removes precisely one neighbour.
export async function benchmarkNeighbours(device, report = console.log) {
  for (const side of [5, 10, 17]) {
    const n = side**3, plane = side*side;
    const points = new Float32Array(4*n), expected = [];
    for (let i = 0; i < n; i++) {
      const axes = [i % side, Math.floor(i/side) % side, Math.floor(i/plane)];
      points.set(axes.map(x => x - side/2), 4*i);
      const adjacent = [];
      for (let d = 0; d < 3; d++) {
        if (axes[d] > 0) adjacent.push(i - side**d);
        if (axes[d] < side-1) adjacent.push(i + side**d);
      }
      expected.push(adjacent.sort((a,b) => a-b));
    }
    const capacity = 6;
    function check(rows) {
      for (let i = 0; i < n; i++) {
        const base = i*(capacity+1);
        if (rows[base] !== expected[i].length ||
            expected[i].some((id,k) => id !== rows[base+1+k])) throw new Error('Wrong lattice neighbours');
      }
    }
    async function create() {
      const ctx = createGPUContext(device);
      try {
        const positions = ctx.buffer(points);
        const neighbours = await createGPUNeighbours(ctx, n, { cutoff: 1.125, capacity });
        return {
          async step(batch) {
            const commands = ctx.encoder();
            for (let k = 0; k < batch; k++) neighbours.encode(commands, positions);
            ctx.submit(commands);
            await neighbours.check();
          },
          snapshot: () => ctx.read(neighbours.list, Uint32Array),
          destroy: () => ctx.destroy(),
        };
      } catch (error) {
        ctx.destroy();
        throw error;
      }
    }
    const result = await benchmarkSimulation(create, { device, check, samples: 10, batch: 4 });
    report({ label: 'WebGPU cubic neighbours', n, ...result });
  }
}
