# Stable radix sort on WebGPU

Use `createGPUSort(ctx, count, { keyBits = 32 })` to group unsigned cell
keys while retaining a particle index or another unsigned payload. Each
input or output buffer holds exactly `count` unsigned 32-bit words. Pass
four distinct buffers from the same context. The inputs remain unchanged.

```js
import { createGPUContext, createGPUSort } from '@tonyxtyan/cmkit/gpu';

async function groupParticles(device) {
  const ctx = createGPUContext(device);
  try {
    const keys = ctx.buffer(new Uint32Array([7, 2, 7, 1]));
    const ids = ctx.buffer(new Uint32Array([0, 1, 2, 3]));
    const sortedKeys = ctx.buffer(16);
    const sortedIds = ctx.buffer(16);
    const sort = await createGPUSort(ctx, 4, { keyBits: 3 });
    const commands = ctx.encoder();
    sort(commands, keys, ids, sortedKeys, sortedIds);
    ctx.submit(commands);
    return await ctx.read(sortedIds, Uint32Array); // [3, 1, 0, 2]
  } finally {
    ctx.destroy();
  }
}
```

Sorting only records commands. Further kernels can consume the two outputs
in the same command encoder. Reuse the returned function for the same
count and bit width to share scratch buffers. The example reads back the
permutation to inspect it.

## Order and limits

The comparison key is the low `keyBits` bits, in ascending order. All 32
bits are carried to the output, including ignored high bits. Equal comparison
keys retain their original order. Use an integer bit width from 1 to 32.
For keys in the range 0 through 1023, ten bits suffice.

The count must be a positive integer. One workgroup handles 128 pairs
and the maximum number of workgroups is the smaller of 65,535 and the
device's per-dimension limit. Each buffer must fit the device's storage
binding and buffer size limits. The scatter pass needs six storage bindings.
For N pairs and G workgroups the main scratch space comprises 4N bytes
of local ranks, 128G bytes of counts and offsets and another 8N bytes of
intermediate pairs for widths above four bits. Allow additional space for
the [scan](gpu-scan.md) and eight bytes per digit for the shift and mask.

## Why it is stable

Each pass consumes up to four bits, starting at the least significant end.
Each workgroup sets a bit per lane in one of 16 membership masks. Counting
the lower set bits in the same mask gives a stable local rank, regardless
of the order in which lanes run. An exclusive scan over counts laid out by
digit then workgroup gives each bin's global offset. Adding a lane's rank
to that offset assigns every pair a unique slot in input order within its
digit. Each pass therefore preserves the ordering already established by
lower digits.

[The device test](../tests/validate-gpu-sort.mjs) compares keys and payloads
exactly against an independent JavaScript sort with the original index as
the tie-breaker. It covers partial workgroups, a multi-level scan, repeated
keys, the unsigned extremes, partial digits, invalid buffers and reuse
within one submission. The largest case has 65,537 pairs.
