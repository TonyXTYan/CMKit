import { createGPUScan } from './gpu-scan.js';

// Four words record the lanes in each digit's bin. Unlike the return value
// of atomicAdd, a bit's position is independent of lane scheduling.
const histogramCode = `
@group(0) @binding(0) var<storage, read> keys: array<u32>;
@group(0) @binding(1) var<storage, read> shiftMask: vec2u;
@group(0) @binding(2) var<storage, read_write> counts: array<u32>;
@group(0) @binding(3) var<storage, read_write> ranks: array<u32>;
var<workgroup> members: array<atomic<u32>, 64>;

@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u,
        @builtin(num_workgroups) groups: vec3u) {
  let i = 128u * group.x + lane;
  let bit = 1u << (lane & 31u);
  var digit = 0u;
  if (i < arrayLength(&keys)) {
    digit = (keys[i] >> shiftMask.x) & shiftMask.y;
    atomicOr(&members[4u * digit + lane / 32u], bit);
  }
  workgroupBarrier();
  if (lane < 16u) {
    var total = 0u;
    for (var w = 0u; w < 4u; w++) {
      total += countOneBits(atomicLoad(&members[4u * lane + w]));
    }
    // Digit-major order makes a single scan account for all smaller
    // digits, then the preceding groups with this digit.
    counts[lane * groups.x + group.x] = total;
  }
  if (i < arrayLength(&keys)) {
    let first = 4u * digit;
    let word = first + lane / 32u;
    var rank = countOneBits(atomicLoad(&members[word]) & (bit - 1u));
    for (var w = first; w < word; w++) {
      rank += countOneBits(atomicLoad(&members[w]));
    }
    ranks[i] = (rank << 4u) | digit;
  }
}`;

const scatterCode = `
@group(0) @binding(0) var<storage, read> keys: array<u32>;
@group(0) @binding(1) var<storage, read> values: array<u32>;
@group(0) @binding(2) var<storage, read> ranks: array<u32>;
@group(0) @binding(3) var<storage, read> offsets: array<u32>;
@group(0) @binding(4) var<storage, read_write> outKeys: array<u32>;
@group(0) @binding(5) var<storage, read_write> outValues: array<u32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u,
        @builtin(num_workgroups) groups: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&keys)) { return; }
  let packed = ranks[i];
  let bin = (packed & 15u) * groups.x + i / 128u;
  let dest = offsets[bin] + (packed >> 4u);
  outKeys[dest] = keys[i];
  outValues[dest] = values[i];
}`;

/** Stable ascending sort by the low keyBits of count pairs of u32s.
 * Supply four distinct buffers of exactly count words in the same context.
 * The returned function records commands only. Inputs remain unchanged. */
export async function createGPUSort(ctx, count, { keyBits = 32 } = {}) {
  const { maxComputeWorkgroupsPerDimension, maxStorageBufferBindingSize, maxBufferSize,
    maxStorageBuffersPerShaderStage } = ctx.device.limits;
  if (maxStorageBuffersPerShaderStage < 6) throw new RangeError('GPU sort needs six storage bindings');
  const limit = Math.min(128 * Math.min(65535, maxComputeWorkgroupsPerDimension),
    maxStorageBufferBindingSize / 4, maxBufferSize / 4);
  if (!Number.isInteger(count) || count < 1 || count > limit) throw new RangeError('Invalid GPU sort count');
  if (!Number.isInteger(keyBits) || keyBits < 1 || keyBits > 32) {
    throw new RangeError('keyBits must be an integer from 1 to 32');
  }
  const groups = Math.ceil(count / 128);
  const histogram = await ctx.kernel(histogramCode, 'Radix histogram and stable ranks');
  const scan = await createGPUScan(ctx, 16 * groups);
  const scatter = await ctx.kernel(scatterCode, 'Radix scatter');
  const counts = ctx.buffer(64 * groups, 'Radix counts');
  const offsets = ctx.buffer(64 * groups, 'Radix offsets');
  const ranks = ctx.buffer(4 * count, 'Radix ranks');
  const digits = [];
  for (let shift = 0; shift < keyBits; shift += 4) {
    const mask = (1 << Math.min(4, keyBits - shift)) - 1;
    digits.push(ctx.buffer(new Uint32Array([shift, mask]), 'Radix digit'));
  }
  const scratch = digits.length > 1 && [ctx.buffer(4 * count), ctx.buffer(4 * count)];

  return (encoder, keys, values, outKeys, outValues) => {
    const buffers = [keys, values, outKeys, outValues];
    if (new Set(buffers).size !== 4 || buffers.some(b => b?.size !== 4 * count)) {
      throw new RangeError('GPU sort needs four distinct buffers of exactly count u32s');
    }
    let src = [keys, values];
    const result = [outKeys, outValues];
    for (let i = 0; i < digits.length; i++) {
      const dst = (digits.length - i) % 2 ? result : scratch;
      histogram(encoder, [src[0], digits[i], counts, ranks], groups);
      scan(encoder, counts, offsets);
      scatter(encoder, [...src, ranks, offsets, ...dst], groups);
      src = dst;
    }
  };
}
