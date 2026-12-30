// Optional benchmark for Node or a browser with an existing WebGPU device.
import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUScan } from '../js/gpu-scan.js';
import { benchmarkSimulation } from '../js/gpu-timing.js';

export async function benchmarkGPU(device, report = console.log) {
  const count = 65537;
  const data = Uint32Array.from({ length: count }, (_,i) => i%7);
  // Every group of seven adds 21, followed by 0 + ... + (r - 1).
  function check(state) {
    if (state.length !== count || !state.every((v,i) => {
      const r = i%7;
      return v === 21*Math.floor(i/7)+r*(r-1)/2;
    })) throw new Error('Incorrect exclusive scan during benchmark');
  }
  function cpu() {
    const out = new Uint32Array(count);
    return {
      step(batch) {
        for (let t = 0; t < batch; t++) {
          let sum = 0;
          for (let i = 0; i < count; i++) {
            out[i] = sum;
            sum += data[i];
          }
        }
      },
      snapshot: () => out.slice(),
    };
  }
  async function gpu() {
    const ctx = createGPUContext(device);
    try {
      const scan = await createGPUScan(ctx,count);
      const input = ctx.buffer(data), output = ctx.buffer(data.byteLength);
      return {
        step(batch) {
          const encoder = ctx.encoder();
          for (let t = 0; t < batch; t++) scan(encoder,input,output);
          ctx.submit(encoder);
        },
        snapshot: () => ctx.read(output,Uint32Array),
        destroy: () => ctx.destroy(),
      };
    } catch (error) {
      ctx.destroy();
      throw error;
    }
  }
  report({ label: 'CPU scan', count, ...await benchmarkSimulation(cpu,{ check }) });
  report({ label: 'WebGPU scan', count, ...await benchmarkSimulation(gpu,{ device, check }) });
}
