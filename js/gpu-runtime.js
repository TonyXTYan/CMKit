// This module can be imported in Node or a worker without requesting a device.
function viewBytes(data) {
  if (!ArrayBuffer.isView(data) || data.byteLength === 0 || data.byteLength % 4) {
    throw new TypeError('Expected a non-empty view with a multiple of four bytes');
  }
  return data.byteLength;
}

function checkRange(buffer, offset, size) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % 4 ||
      !Number.isSafeInteger(size) || size <= 0 || size % 4 || size > buffer.size - offset) {
    throw new RangeError('Expected a four-byte aligned range within the buffer');
  }
}

/** Own a group of compute resources on a caller-supplied WebGPU device. */
export function createGPUContext(device) {
  if (!device?.createComputePipelineAsync || !device.queue || !device.limits ||
      !globalThis.GPUBufferUsage || !globalThis.GPUMapMode) {
    throw new TypeError('Expected a WebGPU device and WebGPU globals');
  }
  const { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
  const { maxBufferSize, maxStorageBufferBindingSize, maxComputeWorkgroupsPerDimension } = device.limits;
  const buffers = new Map(), staging = new Map(), kernels = new Map();
  const encoders = new WeakSet();
  let closed = false, reads = 0;

  function active() {
    if (closed) throw new Error('GPU context has been destroyed');
  }
  function id(buffer) {
    active();
    if (!buffers.has(buffer)) throw new TypeError('Expected a buffer owned by this context');
    return buffers.get(buffer);
  }
  function write(buffer, data, byteOffset = 0) {
    id(buffer);
    checkRange(buffer, byteOffset, viewBytes(data));
    device.queue.writeBuffer(buffer, byteOffset, data);
  }
  function buffer(initial, label = '') {
    active();
    const size = typeof initial === 'number' ? initial : viewBytes(initial);
    if (!Number.isSafeInteger(size) || size <= 0 || size % 4 ||
        size > Math.min(maxBufferSize, maxStorageBufferBindingSize)) {
      throw new RangeError('Storage buffer size must be a positive multiple of four within device limits');
    }
    const result = device.createBuffer({ label, size, usage: STORAGE | COPY_SRC | COPY_DST });
    buffers.set(result, buffers.size);
    if (typeof initial !== 'number') write(result, initial);
    return result;
  }
  function encoder() {
    active();
    const result = device.createCommandEncoder();
    encoders.add(result);
    return result;
  }
  function checkEncoder(commands) {
    active();
    if (!encoders.has(commands)) throw new TypeError('Expected an open encoder from this context');
  }
  function clear(commands, buffer) {
    checkEncoder(commands);
    id(buffer);
    commands.clearBuffer(buffer);
  }
  function submit(commands) {
    checkEncoder(commands);
    encoders.delete(commands);
    device.queue.submit([commands.finish()]);
  }

  async function compile(code, label, entryPoint) {
    const module = device.createShaderModule({ code, label });
    const pipeline = await device.createComputePipelineAsync({
      label, layout: 'auto', compute: { module, entryPoint },
    });
    active();
    const layout = pipeline.getBindGroupLayout(0);
    const groups = new Map();
    return (commands, resources, x, y = 1, z = 1) => {
      checkEncoder(commands);
      for (const count of [x, y, z]) {
        if (!Number.isInteger(count) || count < 1 || count > maxComputeWorkgroupsPerDimension) {
          throw new RangeError('Invalid compute workgroup count');
        }
      }
      const key = resources.map(id).join(',');
      let group = groups.get(key);
      if (!group) {
        group = device.createBindGroup({ label, layout, entries: resources.map((buffer, binding) =>
          ({ binding, resource: { buffer } })) });
        groups.set(key, group);
      }
      const pass = commands.beginComputePass({ label });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(x, y, z);
      pass.end();
    };
  }
  async function kernel(code, label = '', entryPoint = 'main') {
    active();
    const key = entryPoint + '\n' + code;
    if (!kernels.has(key)) kernels.set(key, compile(code, label, entryPoint));
    return kernels.get(key);
  }

  // Reuse unmapped staging buffers. Concurrent reads of equal size require
  // distinct destinations until the corresponding mappings have completed.
  async function read(source, Type = Float32Array, count, byteOffset = 0) {
    id(source);
    if (typeof Type !== 'function' || !Number.isInteger(Type.BYTES_PER_ELEMENT)) {
      throw new TypeError('Expected a typed array constructor');
    }
    if (count === undefined) count = (source.size - byteOffset) / Type.BYTES_PER_ELEMENT;
    if (!Number.isSafeInteger(count)) throw new RangeError('Expected a whole number of elements');
    const size = count * Type.BYTES_PER_ELEMENT;
    checkRange(source, byteOffset, size);
    if (!staging.has(size)) staging.set(size, []);
    const pool = staging.get(size);
    const target = pool.pop() ?? device.createBuffer({ size, usage: COPY_DST | MAP_READ });
    reads++;
    try {
      const commands = encoder();
      commands.copyBufferToBuffer(source, byteOffset, target, 0, size);
      submit(commands);
      await target.mapAsync(GPUMapMode.READ);
      const copy = new Type(target.getMappedRange().slice(0));
      target.unmap();
      pool.push(target);
      return copy;
    } catch (error) {
      target.destroy();
      throw error;
    } finally {
      reads--;
    }
  }
  function destroy() {
    if (reads) throw new Error('Await outstanding reads before destroying the GPU context');
    closed = true;
    for (const b of buffers.keys()) b.destroy();
    for (const pool of staging.values()) for (const b of pool) b.destroy();
    buffers.clear();
    staging.clear();
    kernels.clear();
  }
  return { device, buffer, write, encoder, clear, submit, kernel, read, destroy };
}
