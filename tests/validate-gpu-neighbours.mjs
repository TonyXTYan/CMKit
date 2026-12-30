import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUNeighbours } from '../js/gpu-neighbours.js';

function assert(ok, message) {
  if (!ok) throw new Error(message);
}

function packed(points, dimension) {
  const data = new Float32Array(4 * points.length).fill(NaN);
  points.forEach((p, i) => data.set(p.slice(0,dimension), 4*i));
  return data;
}

// Deliberately use all pairs and double precision, without any grid.
function compare(rows, data, { dimension, cutoff, capacity }) {
  const n = data.length / 4;
  for (let i = 0; i < n; i++) {
    const base = i * (capacity + 1);
    let hits = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      let d2 = 0;
      for (let k = 0; k < dimension; k++) d2 += (data[4*i+k] - data[4*j+k]) ** 2;
      if (d2 > cutoff ** 2) continue;
      assert(rows[base + (++hits)] === j, `Wrong neighbour at row ${i}, expected ${j} of ${n}`);
    }
    assert(rows[base] === hits, `Wrong count at row ${i} of ${n}, expected ${hits}`);
  }
}

async function rebuild(ctx, points, dimension, capacity = 64, cutoff = 1) {
  const options = { dimension, capacity, cutoff };
  const n = points.length;
  const neighbourhood = await createGPUNeighbours(ctx, n, options);
  const input = packed(points, dimension);
  const ordered = packed(Array.from({ length: n }, (_, i) => [2*i*cutoff, 0, 0]), dimension);
  const positions = ctx.buffer(input);
  const replacement = ctx.buffer(ordered);
  const first = ctx.buffer(neighbourhood.list.size);
  const commands = ctx.encoder();
  neighbourhood.encode(commands, positions);
  commands.copyBufferToBuffer(neighbourhood.list, 0, first, 0, first.size);
  commands.copyBufferToBuffer(replacement, 0, positions, 0, positions.size);
  neighbourhood.encode(commands, positions);
  ctx.submit(commands);
  await neighbourhood.check();
  compare(await ctx.read(first, Uint32Array), input, options);
  compare(await ctx.read(neighbourhood.list, Uint32Array), ordered, options);
  // Reuse the exact same buffers with a different insertion order.
  const reversed = packed(points.slice().reverse(), dimension);
  ctx.write(positions, reversed);
  const again = ctx.encoder();
  neighbourhood.encode(again, positions);
  ctx.submit(again);
  await neighbourhood.check();
  compare(await ctx.read(neighbourhood.list, Uint32Array), reversed, options);
}

async function faultCase(ctx, n, invalid) {
  const neighbourhood = await createGPUNeighbours(ctx,n,{ cutoff:1, capacity:2 });
  const separated = packed(Array.from({ length:n }, (_, i) => [2*i,0,0]), 3);
  const data = invalid === undefined ? new Float32Array(4*n) : separated.slice();
  if (invalid !== undefined) data[2] = invalid;
  const commands = ctx.encoder();
  neighbourhood.encode(commands,ctx.buffer(data));
  const first = ctx.buffer(neighbourhood.list.size);
  commands.copyBufferToBuffer(neighbourhood.list,0,first,0,first.size);
  neighbourhood.encode(commands,ctx.buffer(separated));
  ctx.submit(commands);
  const rows = await ctx.read(first,Uint32Array);
  const expected = invalid === undefined ? 1 : 2;
  assert((await ctx.read(neighbourhood.fault,Uint32Array))[0] === expected,'Missing sticky fault');
  for (let i = 0; i < n; i++) assert(rows[3*i] === (expected === 1 ? 2 : 0),'Unbounded row');
  try {
    await neighbourhood.check();
  } catch (error) {
    if (error instanceof RangeError && error.message.includes(expected === 1 ? 'capacity' : 'position')) return;
    throw error;
  }
  throw new Error('Missing neighbour failure after subsequent valid query');
}

export async function validateNeighbours(device) {
  const ctx = createGPUContext(device);
  try {
    await rebuild(ctx,[[0,0,0]],3);
    for (const dimension of [2,3]) {
      // Exact boundary, signed zero, coincidence and a point just outside.
      const edge = [[0,-0,0], [-0,0,0], [-1,0,0], [1,0,0], [0,0,1], [1+2**-23,0,0]];
      await rebuild(ctx,edge,dimension);
      const far = 2**18;
      const row = [[far,0,0], [far-1,0,0], [-far,0,0], [-far+1,0,0]];
      await rebuild(ctx,edge.concat(row,Array.from({ length:119 },(_,i) => [i*2,5,0])),dimension);
      // All these cells share the low bits of their hash. There are more
      // distinct cells than possible high bits, so collisions are certain.
      const pairs = Array.from({ length:257 },(_,i) => [4.5*((i>>1)-64) + 0.75*(i%2),0,0]);
      await rebuild(ctx,pairs,dimension,1);
      let state = 1234567;
      function random() {
        state = (Math.imul(state,1664525) + 1013904223) >>> 0;
        return ((state >>> 25)-64) / 8;
      }
      await rebuild(ctx,Array.from({ length:1025 }, () => [random(), random(), random()]),dimension);
    }
    for (const r of [2 ** -60, 2 ** 40]) {
      await rebuild(ctx,Array.from({ length:129 },(_,i) => [(i-64)*r,0,0]),3,2,r);
    }
    await rebuild(ctx,Array.from({length:257}, () => [0,0,0]),3,256);
    for (const n of [31,513]) {
      for (const invalid of [undefined, NaN, Infinity, -Infinity, -(2**18)-1]) {
        await faultCase(ctx,n,invalid);
      }
    }
    const { encode, list } = await createGPUNeighbours(ctx,1,{ cutoff:1, capacity:3 });
    for (const buffer of [ctx.buffer(12), ctx.buffer(20), list]) {
      let caught = false;
      try { encode(ctx.encoder(),buffer); } catch (error) { caught = error instanceof RangeError; }
      assert(caught,'Invalid position buffer accepted');
    }
    const hashed = await createGPUNeighbours(ctx,129,{ cutoff:1 });
    const closed = ctx.encoder();
    ctx.submit(closed);
    let rejected = false;
    try { hashed.encode(closed,ctx.buffer(16*129)); } catch (error) { rejected = error instanceof TypeError; }
    assert(rejected,'Submitted encoder reused');
  } finally {
    ctx.destroy();
  }
}
