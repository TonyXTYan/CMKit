import assert from 'node:assert/strict';
import { createGPUContext } from '../js/gpu-runtime.js';

const code = `
@group(0) @binding(0) var<storage, read_write> data: array<u32>;
@compute @workgroup_size(1)
fn double(@builtin(global_invocation_id) id: vec3u) {
  data[id.x] *= 2u;
}`;

export async function validateRuntime(device) {
  const a = createGPUContext(device), b = createGPUContext(device);
  try {
    for (const size of [0, 3, -4, NaN, device.limits.maxStorageBufferBindingSize + 4]) {
      assert.throws(() => a.buffer(size), RangeError);
    }
    assert.throws(() => a.buffer(new Uint8Array(3)), TypeError);
    const input = new Uint32Array([1, 2, 3, 4, 5, 6]);
    const buffer = a.buffer(input.subarray(1, 5));
    const op = await a.kernel(code, 'Double input', 'double');
    assert.equal(op, await a.kernel(code, 'Reused', 'double'));
    const commands = a.encoder();
    assert.throws(() => op(commands, [buffer], device.limits.maxComputeWorkgroupsPerDimension + 1), RangeError);
    assert.throws(() => op(commands, [b.buffer(16)], 4), TypeError);
    assert.throws(() => b.submit(commands), TypeError);
    assert.throws(() => a.write(buffer, input), RangeError);
    await assert.rejects(a.read(buffer, Uint32Array, 2, 12), RangeError);
    await assert.rejects(a.read(buffer, Uint32Array, 1, 1), RangeError);
    await assert.rejects(b.read(buffer), TypeError);
    op(commands, [buffer], 4);
    op(commands, [buffer], 4);
    a.submit(commands);
    assert.throws(() => a.submit(commands), TypeError);
    const before = a.read(buffer, Uint32Array);
    assert.throws(() => a.destroy(), /reads/);
    a.write(buffer, input.subarray(4), 8);
    const after = a.read(buffer, Uint32Array);
    assert.deepEqual(await before, new Uint32Array([8, 12, 16, 20]));
    assert.deepEqual(await after, new Uint32Array([8, 12, 5, 6]));
    assert.deepEqual(await a.read(buffer, Uint32Array, 2, 8), new Uint32Array([5, 6]));
    assert.deepEqual(await a.read(buffer, Uint32Array), await after);
    const clear = a.encoder();
    assert.throws(() => a.clear(commands, buffer), TypeError);
    assert.throws(() => a.clear(clear, b.buffer(4)), TypeError);
    a.clear(clear, buffer);
    a.submit(clear);
    assert.deepEqual(await a.read(buffer), new Float32Array(4));
    a.destroy();
    assert.throws(() => a.buffer(4), /destroyed/);
    assert.throws(() => a.encoder(), /destroyed/);
    await assert.rejects(a.read(buffer), /destroyed/);
    assert.deepEqual(await b.read(b.buffer(input), Uint32Array), input);
  } finally {
    a.destroy();
    b.destroy();
  }
}
