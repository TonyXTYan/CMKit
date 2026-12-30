import { benchmarkSimulation, createGPUContacts, createGPUContext } from '../js/gpu.js';

// Opposing pairs close a 0.75 m gap at 1 m/s. Neighbouring pairs are
// at least 2 m apart, outside the full swept query radius of 1.25 m.
export async function benchmarkContacts(device,report = console.log) {
  for (const side of [8,16,32]) {
    const n = side**3, pairs = n/2;
    const p = new Float32Array(4*n), v = new Float32Array(4*n);
    function centre(i) {
      return [3*(i%side),3*(Math.floor(i/side)%side),3*Math.floor(i/side**2)];
    }
    for (let i=0; i<pairs; i++) {
      const [x,y,z] = centre(i);
      p.set([x-0.5,y,z,0.125,x+0.5,y,z,0.125],8*i);
      v[8*i] = 0.5;
      v[8*i+4] = -0.5;
    }
    async function create() {
      const ctx = createGPUContext(device);
      try {
        const positions = ctx.buffer(p), velocities = ctx.buffer(v);
        const search = await createGPUContacts(ctx,n,{dt:1,maxRadius:0.125,maxSpeed:0.5,
          capacity:1,maxContacts:pairs});
        let status;
        return {
          async step(batch) {
            const commands = ctx.encoder();
            for (let j=0; j<batch; j++) search.encode(commands,positions,velocities);
            ctx.submit(commands);
            status = await search.summary();
          },
          async snapshot() { return { status,events:await ctx.read(search.events) }; },
          destroy:() => ctx.destroy(),
        };
      } catch (error) {
        ctx.destroy();
        throw error;
      }
    }
    function check({status,events}) {
      if (status.count!==pairs || Math.abs(status.firstTime-0.75)>1e-6) throw new Error('Invalid summary');
      const ids = new Uint32Array(events.buffer);
      for (let i=0; i<pairs; i++) {
        const k = 12*i;
        if (ids[k] !== 2*i || ids[k+1] !== 0 || ids[k+2] !== 2*i+1 ||
            Math.abs(events[k+4]+1)>1e-6 || Math.abs(events[k+7]-0.75)>1e-6 ||
            centre(i).some((x,j) => Math.abs(events[k+8+j]-x)>1e-6)) {
          throw new Error('Invalid sphere collision at pair '+i);
        }
      }
    }
    const result = await benchmarkSimulation(create,{device,check,samples:10,batch:4});
    report({label:'WebGPU swept sphere pairs',n,...result});
  }
}
