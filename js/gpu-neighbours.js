// Use raw bits to reject infinities and NaNs before doing float arithmetic.
function common(dimension) {
  return `
struct Options { radius2: f32, scale: f32, limitBits: u32, capacity: u32 }
@group(0) @binding(0) var<storage, read> positions: array<vec4u>;
@group(0) @binding(1) var<storage, read> options: Options;
@group(0) @binding(2) var<storage, read_write> fault: atomic<u32>;

fn point(i: u32) -> vec3u {
  return ${dimension === 2 ? 'vec3u(positions[i].xy, 0u)' : 'positions[i].xyz'};
}
fn valid(p: vec3u) -> bool {
  return all((p & vec3u(0x7fffffffu)) <= vec3u(options.limitBits));
}
fn cell(p: vec3u) -> vec3i {
  return vec3i(floor(bitcast<vec3f>(p) * options.scale));
}
fn bucket(c: vec3i, mask: u32) -> u32 {
  let u = bitcast<vec3u>(c);
  // Reserve two low bits per coordinate. Every cell in a single
  // 3x3x3 stencil then has a different bucket, even across the origin.
  let local = (u.x & 3u) | ((u.y & 3u) << 2u) | ((u.z & 3u) << 4u);
  let h = (u.x * 73856093u) ^ (u.y * 19349663u) ^ (u.z * 83492791u);
  return (local | ((h ^ (h >> 16u)) << ${2 * dimension}u)) & mask;
}`;
}

const insertCode = `
@group(0) @binding(3) var<storage, read_write> heads: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> links: array<u32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&positions)) { return; }
  let p = point(i);
  if (!valid(p)) {
    atomicOr(&fault, 2u);
    return;
  }
  let h = bucket(cell(p), arrayLength(&heads) - 1u);
  // Zero ends a chain. Each insertion owns its own link, and queries
  // run in a later dispatch, after every link is visible.
  links[i] = atomicExchange(&heads[h], i + 1u);
}`;

const listBinding = `
@group(0) @binding(3) var<storage, read_write> list: array<u32>;
`;

const queryCode = `
fn close(p: vec3u, q: vec3u) -> bool {
  let delta = bitcast<vec3f>(p) - bitcast<vec3f>(q);
  return dot(delta, delta) <= options.radius2;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let n = arrayLength(&positions);
  if (i >= n) { return; }
  let base = i * (options.capacity + 1u);
  let p = point(i);
  if (!valid(p)) {
    atomicOr(&fault, 2u);
    list[base] = 0u;
    return;
  }
  var count = 0u;
`;

// Small systems fit in one workgroup. Direct enumeration already visits
// candidates in order and avoids a second dispatch and a hash table.
const directQuery = `
  for (var j = 0u; j < n; j++) {
    let q = point(j);
    if (i != j && valid(q) && close(p,q)) {
      if (count == options.capacity) {
        atomicOr(&fault, 1u);
        break;
      }
      count++;
      list[base + count] = j;
    }
  }
  list[base] = count;
}`;

function hashQuery(dimension) {
  const dz = dimension === 2 ? 0 : 1;
  return `
@group(0) @binding(4) var<storage, read> heads: array<u32>;
@group(0) @binding(5) var<storage, read> links: array<u32>;

// One invocation owns each row. A heap bounds the work for crowded
// cells and removes dependence on the order of atomic exchanges.
fn sift(base: u32, start: u32, n: u32) {
  var k = start;
  let value = list[base + k];
  while (2u * k <= n) {
    var child = 2u * k;
    if (child < n && list[base + child + 1u] > list[base + child]) { child++; }
    if (list[base + child] <= value) { break; }
    list[base + k] = list[base + child];
    k = child;
  }
  list[base + k] = value;
}
fn order(base: u32, n: u32) {
  for (var k = n / 2u; k > 0u; k--) { sift(base,k,n); }
  for (var k = n; k > 1u; k--) {
    let top = list[base + 1u];
    list[base + 1u] = list[base + k];
    list[base + k] = top;
    sift(base,1u,k-1u);
  }
}

${queryCode}
  let centre = cell(p);
  for (var z = -${dz}i; z <= ${dz}i; z++) {
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let h = bucket(centre + vec3i(x,y,z), arrayLength(&heads) - 1u);
        var link = heads[h];
        while (link != 0u) {
          let j = link - 1u;
          link = links[j];
          if (i == j || !close(p,point(j))) { continue; }
          if (count == options.capacity) {
            atomicOr(&fault, 1u);
            list[base] = count;
            return;
          }
          count++;
          list[base + count] = j;
        }
      }
    }
  }
  order(base,count);
  list[base] = count;
}`;
}

/** GPU-resident inclusive radius queries. Positions are vec4f, and each
 * u32 row contains a count followed by ascending neighbour indices.
 * Call check() after submission before accepting results from the batch. */
export async function createGPUNeighbours(ctx, count, { cutoff, capacity = 64, dimension = 3 } = {}) {
  if (dimension !== 2 && dimension !== 3) throw new RangeError('Expected dimension 2 or 3');
  if (!Number.isFinite(cutoff) || cutoff < 2 ** -60 || cutoff > 2 ** 40) {
    throw new RangeError('Cutoff outside the supported f32 range');
  }
  const { maxBufferSize, maxStorageBufferBindingSize, maxComputeWorkgroupsPerDimension,
    maxStorageBuffersPerShaderStage } = ctx.device.limits;
  const groups = Math.ceil(count / 128);
  const bytes = 4 * count * (capacity + 1);
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(capacity) || capacity < 1 ||
      groups > Math.min(65535, maxComputeWorkgroupsPerDimension) ||
      Math.max(bytes, 16 * count) > Math.min(maxBufferSize, maxStorageBufferBindingSize, 4 * 0xffffffff)) {
    throw new RangeError('Invalid neighbour count or capacity, or device limits exceeded');
  }
  const hash = groups > 1;
  if (maxStorageBuffersPerShaderStage < (hash ? 6 : 4)) {
    throw new RangeError('Insufficient storage bindings for neighbourhood queries');
  }
  const code = common(dimension);
  const insert = hash && await ctx.kernel(code + insertCode, 'Spatial hash insertion');
  const query = await ctx.kernel(code + listBinding + (hash ? hashQuery(dimension) : queryCode + directQuery),
    'Radius neighbours');
  const radius = Math.fround(cutoff);
  // A cell spans 9/8 of the radius to allow for round-off near a grid line.
  const params = new Uint32Array(4);
  new Float32Array(params.buffer).set([radius ** 2, 8 / (9 * radius), radius * 2 ** 18]);
  params[3] = capacity;
  const options = ctx.buffer(params);
  const list = ctx.buffer(bytes, 'Neighbour rows');
  const fault = ctx.buffer(4, 'Neighbour faults');
  const table = hash ? [ctx.buffer(8 * 2 ** Math.ceil(Math.log2(count)), 'Spatial hash heads'),
    ctx.buffer(4 * count, 'Spatial hash links')] : [];

  function encode(encoder, positions) {
    if (positions?.size !== 16 * count || positions === list) {
      throw new RangeError('Expected a distinct vec4f position per particle');
    }
    if (hash) {
      ctx.clear(encoder,table[0]);
      insert(encoder, [positions, options, fault, ...table], groups);
    }
    query(encoder, [positions, options, fault, list, ...table], groups);
  }
  async function check() {
    const [flags] = await ctx.read(fault, Uint32Array);
    if (flags & 2) throw new RangeError('Invalid position or coordinate exceeds 2^18 times the cutoff');
    if (flags & 1) throw new RangeError('Neighbour capacity exceeded');
  }
  return { encode, list, fault, capacity, check };
}
