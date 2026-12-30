# Neighbour lists on WebGPU

`createGPUNeighbours(ctx, count, { cutoff, dimension = 3, capacity = 64 })`
builds one row per particle for short-range forces or contacts in two or
three dimensions. Use a positive cutoff R in the same units and reference
frame as the positions. There is no periodic wrapping.

```js
import { createGPUContext, createGPUNeighbours } from '@tonyxtyan/cmkit/gpu';

async function findNeighbours(device) {
  const ctx = createGPUContext(device);
  try {
    const points = ctx.buffer(new Float32Array([
      -1,0,0,0,  0,0,0,0,  1,0,0,0,  1,1,0,0,
    ]));
    const search = await createGPUNeighbours(ctx, 4, { dimension: 2, cutoff: 1, capacity: 2 });
    const commands = ctx.encoder();
    search.encode(commands, points);
    ctx.submit(commands);
    await search.check();
    const rows = await ctx.read(search.list, Uint32Array);
    return rows.slice(3, 6); // [2, 0, 2] for particle 1
  } finally {
    ctx.destroy();
  }
}
```

The input holds exactly `count` positions of type `vec4f`. The fourth
component is ignored, as is z in two dimensions. Each output row occupies
`capacity + 1` unsigned words, starting at `i * (capacity + 1)` for particle
i. The first word gives the number of neighbours. Read only that many
following words. They are ascending particle indices, excluding i. Distinct
particles at the same location are neighbours. For the undirected edge list
of [cutoffPairs](spatial.md#short-range-neighbours), keep only indices j > i.

Record a fresh `encode` after the positions change. A subsequent kernel can
read `search.list` in the same encoder, before the next rebuild overwrites
it. The input and output stay on the device. After submitting one or more
queries, await `check()` before accepting any result derived from them.
It reads the four-byte `fault` buffer. Bit 0 flags a row exceeding capacity,
bit 1 an invalid coordinate. Each failure persists across rebuilds.
An overflowing row stops at capacity and its contents are unspecified.
Discard the failed batch and recreate the search after correcting the input.

## Method and limits

For 128 or fewer particles a single workgroup visits all pairs. Larger
systems insert particle indices atomically into linked hash buckets.
One invocation per particle searches the 9 or 27 adjacent cells including
its own. The bucket index reserves two bits for each cell coordinate modulo
four, so no two cells in the stencil address the same bucket. A distant
cell can share a bucket. Each candidate must pass the squared-distance
test before insertion. Heap sorting each row makes the result independent
of the order of atomic insertions and costs O(k log k) for k neighbours.
Extreme clustering or hash collisions can still force quadratic pair tests.

The distance test uses single precision with an inclusive cutoff. Pairs
within rounding error of R can differ from double precision. The supported
cutoff range is 2⁻⁶⁰ through 2⁴⁰, with each coordinate finite and of
magnitude at most 2¹⁸R. These bounds keep R² and the largest squared
displacement in the normal float range. Cells span 9R/8. At the coordinate
limit, rounding the reciprocal cell width and multiplying by a position
changes a scaled coordinate by less than 1/16 of a cell. The common
reciprocal scales the separation of a close pair by approximately 8/9,
and rounding the two products adds at most 1/32 of a cell to it.
The stencil therefore includes both cells. Translate distant systems
nearer the origin when needed.

Use positive integer counts and capacities. The row buffer needs
4 × count × (capacity + 1) bytes. The hashed path adds one link per
particle and twice the next power of two at or above the particle count
in bucket heads, each four bytes. Buffers must fit the device's binding
and size limits. The direct path needs four storage bindings and hashing
needs six. Each workgroup covers up to 128 particles, with at most 65,535
groups or the device limit if lower.

[Device tests](../tests/validate-gpu-neighbours.mjs) check every index
against an independent double-precision all-pairs calculation on inputs
with exactly representable coordinates. Cases include signed zeros,
coincidences, inclusive boundaries, distant cells sharing buckets, a
257-particle cluster, a 1,025-particle cloud, repeated rebuilds, invalid
positions and overflow. Successful rows must agree exactly.
