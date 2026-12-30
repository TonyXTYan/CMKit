// WebGPU version of the D3Q19 update. The caller supplies the device and
// owns its lifetime. Importing this module does not request a GPU.
import { directions, weights, prepareLattice3D, latticeSnapshot } from './lattice3d.js';
import { integer, finite } from './fluid-values.js';

const literal = value => finite(Math.fround(value)).toExponential(9) + 'f';

function shader({ n, ax, ay, az, background, tau, cs }) {
  // Keep each direction a compile-time constant. Dynamic indexing of a
  // private array of 19 populations is expensive on some WebGPU drivers.
  const each = fn => directions.map((v,i) => fn(i, 'vec3f('+v.join(',')+')')).join('\n');
  return `
const count = ${n}u;
const background = ${literal(background)};
const tau = ${literal(tau)};
const cs = ${literal(cs)};
const force = vec3f(${[ax,ay,az].map(literal).join(',')});
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> links: array<u32>;
@group(0) @binding(3) var<storage,read_write> fault: atomic<u32>;

@compute @workgroup_size(64)
fn collide(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= count || links[k] == 0xffffffffu) { return; }
  var deviation = 0.0f;
  var momentum = vec3f(0.0);
  var diagonal = vec3f(0.0);
  var shear = vec3f(0.0);
  ${each((i,e) => `let p${i} = src[k+${i}u*count];
  deviation += p${i};
  momentum += p${i}*${e};
  if (cs > 0.0) {
    diagonal += p${i}*${e}*${e};
    shear += p${i}*${e}*${e}.yzx;
  }`)}
  let rho = background+deviation;
  let v = momentum/rho + 0.5*force;
  let speed2 = dot(v,v);
  if (!(rho > 0.0 && speed2 < 0.09)) {
    atomicStore(&fault,1u);
    return;
  }
  var localTau = tau;
  if (cs > 0.0) {
    diagonal += rho*v*(force-v);
    diagonal -= vec3f(dot(diagonal,vec3f(1.0/3.0)));
    shear += rho*(0.5*(v*force.yzx+v.yzx*force)-v*v.yzx);
    let stress = sqrt(2.0*(dot(diagonal,diagonal)+2.0*dot(shear,shear)));
    localTau = 0.5*(tau+sqrt(tau*tau+18.0*cs*cs*stress/rho));
  }
  let omega = 1.0/localTau;
  let base = -1.5*speed2;
  let work = 3.0*dot(v,force);
  ${each((i,e) => `{
    let s = dot(${e},v);
    let eq = deviation+rho*(base+3.0*s+4.5*s*s);
    let source = (1.0-0.5*omega)*((3.0+9.0*s)*dot(${e},force)-work);
    dst[links[k+${i}u*count]] = (1.0-omega)*p${i}+${literal(weights[i])}*(omega*eq+rho*source);
  }`)}
}`;
}

// Cuts are grouped by site in ascending order. Only the first invocation
// in each group updates the site's rest population. The other populations
// sampled here came from fluid neighbours and cannot be corrected targets.
const reflectionShader = `
struct Cut { site: u32, dest: u32, other: u32, weight: f32 }
@group(0) @binding(0) var<storage,read_write> dst: array<f32>;
@group(0) @binding(1) var<storage,read> cuts: array<Cut>;

@compute @workgroup_size(64)
fn reflectAtWall(@builtin(global_invocation_id) id: vec3u) {
  var i = id.x;
  let n = arrayLength(&cuts);
  if (i >= n) { return; }
  let site = cuts[i].site;
  if (i > 0u && cuts[i-1u].site == site) { return; }
  var rest = dst[site];
  while (i < n && cuts[i].site == site) {
    let cut = cuts[i];
    let change = cut.weight*(dst[cut.other]-dst[cut.dest]);
    dst[cut.dest] += change;
    rest -= change;
    i++;
  }
  dst[site] = rest;
}`;

function packCuts(cuts) {
  const data = new Uint32Array(4*cuts.length);
  const floats = new Float32Array(data.buffer);
  for (let i = 0; i < cuts.length; i++) {
    const { site, dest, other, weight } = cuts[i];
    data[4*i] = site;
    data[4*i+1] = dest;
    data[4*i+2] = other;
    floats[4*i+3] = weight;
  }
  return data;
}

/** Asynchronous D3Q19 backend. Await each step and snapshot. Call destroy
 * to release the simulation buffers. The device remains with the caller. */
export async function createWebGPULattice3D(device, options) {
  if (!device?.createComputePipelineAsync || !globalThis.GPUBufferUsage || !globalThis.GPUMapMode) {
    throw new TypeError('Expected a WebGPU device and WebGPU globals');
  }
  const { links, f, cuts, ...grid } = prepareLattice3D(options, Float32Array);
  const size = f.byteLength;
  const groups = Math.ceil(grid.n/64), cutGroups = Math.ceil(cuts.length/64);
  const largest = Math.max(size,16*cuts.length);
  if (largest > device.limits.maxStorageBufferBindingSize || largest > device.limits.maxBufferSize ||
      Math.max(groups,cutGroups) > device.limits.maxComputeWorkgroupsPerDimension || Math.fround(grid.tau) <= 0.5) {
    throw new RangeError('Lattice exceeds device limits or float32 relaxation range');
  }
  const module = device.createShaderModule({ label: 'D3Q19 collision and streaming', code: shader(grid) });
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto', compute: { module, entryPoint: 'collide' },
  });
  const reflection = cutGroups && await device.createComputePipelineAsync({
    layout: 'auto', compute: { module: device.createShaderModule({ code: reflectionShader }),
      entryPoint: 'reflectAtWall' },
  });
  const buffers = [];
  let time = 0, busy = false, closed = false;
  function allocate(bytes, usage) {
    const buffer = device.createBuffer({ size: bytes, usage });
    buffers.push(buffer);
    return buffer;
  }
  function destroy() {
    if (busy) throw new Error('Await the current lattice operation before destroying it');
    for (const buffer of buffers) buffer.destroy();
    buffers.length = 0;
    closed = true;
  }
  function begin() {
    if (closed || busy) throw new Error(closed ? 'Lattice has been destroyed' : 'Await the previous operation');
    busy = true;
  }
  try {
    const { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
    const a = allocate(size, STORAGE|COPY_SRC|COPY_DST);
    const b = allocate(size, STORAGE|COPY_SRC);
    const table = allocate(size, STORAGE|COPY_DST);
    const fault = allocate(4, STORAGE|COPY_SRC);
    const status = allocate(4, MAP_READ|COPY_DST);
    const readback = allocate(size, MAP_READ|COPY_DST);
    device.queue.writeBuffer(a,0,f);
    device.queue.writeBuffer(table,0,links);
    const bind = (src,dst) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
      entries: [src,dst,table,fault].map((buffer,binding) => ({ binding, resource: { buffer } })) });
    const bindings = [bind(a,b),bind(b,a)];
    let wallBindings;
    if (reflection) {
      const data = packCuts(cuts);
      const walls = allocate(data.byteLength, STORAGE|COPY_DST);
      device.queue.writeBuffer(walls,0,data);
      wallBindings = [b,a].map(dst => device.createBindGroup({ layout: reflection.getBindGroupLayout(0),
        entries: [dst,walls].map((buffer,binding) => ({ binding, resource: { buffer } })) }));
    }

    async function step(ticks = 1) {
      integer(ticks,0);
      begin();
      try {
        while (ticks) {
          // Keep populations on the device. Only the four-byte fault flag
          // crosses back to the host after each batch of dispatches.
          const batch = Math.min(ticks,256);
          const commands = device.createCommandEncoder();
          const pass = commands.beginComputePass();
          for (let i = 0; i < batch; i++) {
            const index = (time+i)%2;
            if (!i || reflection) pass.setPipeline(pipeline);
            pass.setBindGroup(0,bindings[index]);
            pass.dispatchWorkgroups(groups);
            if (reflection) {
              pass.setPipeline(reflection);
              pass.setBindGroup(0,wallBindings[index]);
              pass.dispatchWorkgroups(cutGroups);
            }
          }
          pass.end();
          commands.copyBufferToBuffer(fault,0,status,0,4);
          device.queue.submit([commands.finish()]);
          await status.mapAsync(GPUMapMode.READ);
          const failed = new Uint32Array(status.getMappedRange())[0];
          status.unmap();
          if (failed) throw new RangeError('3D lattice outside its low-speed regime');
          time += batch;
          ticks -= batch;
        }
      } catch (error) {
        // A partially completed batch cannot be resumed safely.
        closed = true;
        throw error;
      } finally {
        busy = false;
      }
    }

    async function snapshot() {
      begin();
      try {
        const commands = device.createCommandEncoder();
        commands.copyBufferToBuffer(time%2 ? b : a,0,readback,0,size);
        device.queue.submit([commands.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        try {
          return latticeSnapshot(grid,new Float32Array(readback.getMappedRange()),time);
        } finally {
          readback.unmap();
        }
      } finally {
        busy = false;
      }
    }
    return { step, snapshot, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
