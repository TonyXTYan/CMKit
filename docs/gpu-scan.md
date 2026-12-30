# Prefix sums and reductions

Use these operations between compute passes, for instance to turn cell
occupancies into offsets for particle lists. Both factories allocate
scratch buffers once. The returned function records commands into a
[GPU context](gpu.md) encoder. Only an explicit read copies results to
the host.

```js
import { createGPUContext, createGPUScan, createGPUReduction } from '@tonyxtyan/cmkit/gpu';

async function offsetsAndPeak(device) {
  const ctx = createGPUContext(device);
  try {
    const scan = await createGPUScan(ctx, 4);
    const peak = await createGPUReduction(ctx, 4, 'max');
    const counts = ctx.buffer(new Uint32Array([3, 0, 1, 4]));
    const speeds = ctx.buffer(new Float32Array([0.3, 0.6, 0.1, 1.5]));
    const offsets = ctx.buffer(16), fastest = ctx.buffer(4);
    const commands = ctx.encoder();
    scan(commands, counts, offsets);
    peak(commands, speeds, fastest);
    ctx.submit(commands);
    return [await ctx.read(offsets, Uint32Array), await ctx.read(fastest)];
    // [Uint32Array([0, 3, 3, 4]), Float32Array([1.5])]
  } finally {
    ctx.destroy();
  }
}
```

## Contracts

- `createGPUScan(ctx, count)` gives an exclusive prefix sum. Word i
  contains the sum of all preceding input words modulo 2³². Word 0 is
  zero. When using the result as an address, bound the total separately
  so it cannot wrap.
- `createGPUReduction(ctx, count, op = 'sum')` reduces single-precision
  values to one float. It also accepts `'min'` and `'max'`. Keep inputs
  and intermediate sums finite. The shader makes no checks for NaN or
  overflow. Subnormal values can flush to zero. Use a consistent physical
  unit for all entries. The output has the same unit.
- Give a positive integer count up to 512 times the smaller of 65,535
  and the device's workgroup limit per dimension. Buffer size and binding
  limits also apply. Use distinct source and destination buffers owned by
  the same context. Both need at least four bytes per element, except
  that a reduction requires only four output bytes. A larger buffer is
  allowed. Words after the specified range are unchanged.

## Algorithm and checks

Each workgroup of 128 invocations processes 512 elements. The scan takes
four local prefixes per invocation and uses a Blelloch tree to find the
offsets of those groups of four. A recursive scan over block totals gives
the offsets to add to each block. Each level reduces the count by a factor
of 512, rounding up. A scan through L levels needs 2L − 1 dispatches.
The float reduction uses a balanced tree with one dispatch per level.
Addition order differs from sequential JavaScript accumulation and can
matter when large terms cancel.

[The WebGPU check](../tests/validate-gpu-scan.mjs) compares against serial
sums at lengths from 1 to 262,151, including partial blocks and three
levels. It requires exact unsigned wraparound, two dependent scans in one
command buffer and exact signed integer reductions whose partial sums fit
in 24 bits. For 10,007 floating-point cosine samples it allows absolute
error up to 2 × 10⁻⁶ times the sum of absolute input values. That test
allows for two levels of nine pairwise additions each. The threshold
applies to this test case and gives no relative guarantee for a sum near
zero.
