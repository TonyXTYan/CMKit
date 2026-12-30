import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUSort } from '../js/gpu-sort.js';

async function compare(ctx, keys, keyBits = 32) {
  const n = keys.length;
  const values = Uint32Array.from(keys, (_, i) => Math.imul(i + 1, 0x9e3779b1));
  const indices = Array.from(keys.keys());
  const modulus = 2 ** keyBits;
  indices.sort((a, b) => keys[a] % modulus - keys[b] % modulus || a - b);

  const sort = await createGPUSort(ctx, n, keyBits === 32 ? {} : { keyBits });
  const input = [ctx.buffer(keys), ctx.buffer(values)];
  const output = [ctx.buffer(4 * n), ctx.buffer(4 * n)];
  const encoder = ctx.encoder();
  sort(encoder, ...input, ...output);
  // Verify that the same scratch space can be reused within a submission.
  const again = [ctx.buffer(4 * n), ctx.buffer(4 * n)];
  sort(encoder, ...output, ...again);
  ctx.submit(encoder);
  for (const [keyBuffer, valueBuffer] of [input, output, again]) {
    const k = await ctx.read(keyBuffer, Uint32Array);
    const v = await ctx.read(valueBuffer, Uint32Array);
    for (let i = 0; i < n; i++) {
      const j = keyBuffer === input[0] ? i : indices[i];
      if (k[i] !== keys[j] || v[i] !== values[j]) {
        throw new Error(`GPU radix mismatch at ${i} of ${n} pairs for ${keyBits} bits`);
      }
    }
  }
}

async function expectRangeError(fn) {
  try { await fn(); } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  throw new Error('Expected GPU sort to reject invalid input');
}

export async function validateSort(device) {
  const ctx = createGPUContext(device);
  try {
    for (const n of [0, 1.5, NaN, 128 * device.limits.maxComputeWorkgroupsPerDimension + 1]) {
      await expectRangeError(() => createGPUSort(ctx, n));
    }
    for (const keyBits of [0, 33, 1.5]) {
      await expectRangeError(() => createGPUSort(ctx, 4, { keyBits }));
    }
    const sort = await createGPUSort(ctx, 4);
    const [a, b, c] = [ctx.buffer(16), ctx.buffer(16), ctx.buffer(16)];
    await expectRangeError(() => sort(ctx.encoder(), a, b, c, a));
    await expectRangeError(() => sort(ctx.encoder(), a, b, c, ctx.buffer(20)));
    await expectRangeError(() => sort(ctx.encoder(), a, b, c, ctx.buffer(12)));

    await compare(ctx, new Uint32Array([0xffffffff]));
    await compare(ctx, new Uint32Array([0xffffffff, 0, 0x80000000, 0, 0x7fffffff, 0xffffffff]));
    await compare(ctx, new Uint32Array(259).fill(0xffffffff));
    await compare(ctx, Uint32Array.from({ length: 128 }, (_, i) => 127 - i));
    let seed = 12345;
    function next() {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    }
    for (const [n, bits] of [[127, 1], [129, 4], [1025, 9], [4097, 31], [65537, 32]]) {
      const keys = Uint32Array.from({ length: n }, (_, i) => i % 3 ? next() : next() % 31);
      await compare(ctx, keys, bits);
    }
  } finally {
    ctx.destroy();
  }
}
