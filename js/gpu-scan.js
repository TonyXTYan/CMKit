// 128 invocations process four elements each. Block totals stay on the
// device and become the input of the next level.
const width = 512;

const scanShader = `
@group(0) @binding(0) var<storage,read> src: array<u32>;
@group(0) @binding(1) var<storage,read_write> dst: array<u32>;
@group(0) @binding(2) var<storage,read_write> totals: array<u32>;
@group(0) @binding(3) var<storage,read> n: u32;
var<workgroup> tree: array<u32,128>;

@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u) {
  let base = group.x * 512u + lane * 4u;
  var local: vec4u;
  var sum = 0u;
  for (var i = 0u; i < 4u; i++) {
    local[i] = sum;
    if (base + i < n) { sum += src[base + i]; }
  }
  tree[lane] = sum;

  // Blelloch up-sweep. Each active lane owns two adjacent subtrees.
  for (var stride = 1u; stride < 128u; stride *= 2u) {
    workgroupBarrier();
    let right = (lane + 1u) * stride * 2u - 1u;
    if (right < 128u) { tree[right] += tree[right - stride]; }
  }
  if (lane == 0u) {
    totals[group.x] = tree[127];
    tree[127] = 0u;
  }
  // Down-sweep carries the sum preceding each subtree to its children.
  for (var stride = 64u; stride > 0u; stride /= 2u) {
    workgroupBarrier();
    let right = (lane + 1u) * stride * 2u - 1u;
    if (right < 128u) {
      let leftSum = tree[right - stride];
      tree[right - stride] = tree[right];
      tree[right] += leftSum;
    }
  }
  workgroupBarrier();
  for (var i = 0u; i < 4u; i++) {
    if (base + i < n) { dst[base + i] = tree[lane] + local[i]; }
  }
}`;

const addOffsetsShader = `
@group(0) @binding(0) var<storage,read_write> dst: array<u32>;
@group(0) @binding(1) var<storage,read> offsets: array<u32>;
@group(0) @binding(2) var<storage,read> n: u32;

@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u) {
  let base = group.x * 512u + lane;
  let offset = offsets[group.x];
  for (var i = base; i < min(n,base+512u); i += 128u) { dst[i] += offset; }
}`;

function reductionShader(op) {
  const combine = op === 'sum' ? 'a+b' : `${op}(a,b)`;
  // Every workgroup has at least one input. For min/max duplicate
  // the last element in a partial block, keeping all operands finite.
  return `
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> n: u32;
var<workgroup> tree: array<f32,128>;

fn combine(a: f32, b: f32) -> f32 { return ${combine}; }
fn load(i: u32) -> f32 {
  if (i < n) { return src[i]; }
  return ${op === 'sum' ? '0.0' : 'src[n-1u]'};
}
@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u) {
  let i = group.x * 512u + lane;
  tree[lane] = combine(combine(load(i),load(i+128u)),
                       combine(load(i+256u),load(i+384u)));
  for (var stride = 64u; stride > 0u; stride /= 2u) {
    workgroupBarrier();
    if (lane < stride) { tree[lane] = combine(tree[lane],tree[lane+stride]); }
  }
  if (lane == 0u) { dst[group.x] = tree[0]; }
}`;
}

function groupsFor(ctx,count) {
  const { maxComputeWorkgroupsPerDimension, maxStorageBufferBindingSize, maxBufferSize } = ctx.device.limits;
  const groups = Math.ceil(count/width);
  if (!Number.isSafeInteger(count) || count < 1 || groups > Math.min(65535,maxComputeWorkgroupsPerDimension) ||
      count*4 > Math.min(maxBufferSize,maxStorageBufferBindingSize)) {
    throw new RangeError('Invalid element count or device limits exceeded');
  }
  return groups;
}

function checkBuffers(src,dst,count,outputCount) {
  if (src === dst) throw new TypeError('Use distinct input and output buffers');
  if (!(src?.size >= count*4 && dst?.size >= outputCount*4)) throw new RangeError('Buffer too small');
}

/** Encode a GPU-resident exclusive scan of count unsigned words, wrapping at 2^32. */
export async function createGPUScan(ctx,count) {
  const groups = groupsFor(ctx,count);
  const scan = await ctx.kernel(scanShader,'Exclusive block scan');
  const add = groups > 1 && await ctx.kernel(addOffsetsShader,'Add block offsets');

  function level(n) {
    const blocks = Math.ceil(n/width);
    const size = ctx.buffer(new Uint32Array([n]));
    const totals = ctx.buffer(blocks*4);
    const offsets = blocks > 1 && ctx.buffer(blocks*4);
    const recurse = blocks > 1 && level(blocks);
    return (encoder,src,dst) => {
      scan(encoder,[src,dst,totals,size],blocks);
      if (recurse) {
        recurse(encoder,totals,offsets);
        add(encoder,[dst,offsets,size],blocks);
      }
    };
  }
  const encode = level(count);
  return (encoder,src,dst) => {
    checkBuffers(src,dst,count,count);
    encode(encoder,src,dst);
  };
}

/** Encode a reduction of count finite f32 values into a single f32. */
export async function createGPUReduction(ctx,count,op = 'sum') {
  groupsFor(ctx,count);
  if (!['sum','min','max'].includes(op)) throw new RangeError('Expected sum, min or max');
  const reduce = await ctx.kernel(reductionShader(op),`Block reduction (${op})`);
  function level(n) {
    const blocks = Math.ceil(n/width);
    const size = ctx.buffer(new Uint32Array([n]));
    const totals = blocks > 1 && ctx.buffer(blocks*4);
    const recurse = blocks > 1 && level(blocks);
    return (encoder,src,dst) => {
      reduce(encoder,[src,totals || dst,size],blocks);
      if (recurse) recurse(encoder,totals,dst);
    };
  }
  const encode = level(count);
  return (encoder,src,dst) => {
    checkBuffers(src,dst,count,1);
    encode(encoder,src,dst);
  };
}
