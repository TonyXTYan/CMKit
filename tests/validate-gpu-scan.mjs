import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUScan, createGPUReduction } from '../js/gpu-scan.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

async function rejection(call,Type) {
  try { await call(); } catch (e) {
    if (e instanceof Type) return;
    throw e;
  }
  throw new Error('Invalid scan or reduction accepted');
}

async function compareScan(ctx,n) {
  const scan = await createGPUScan(ctx,n);
  const input = Uint32Array.from({ length:n+1 },(_,i) => Math.imul(i,2654435761) ^ 0xffee1234);
  const src = ctx.buffer(input);
  const dst = ctx.buffer(new Uint32Array(n+1).fill(71));
  const again = ctx.buffer(4*n);
  const encoder = ctx.encoder();
  scan(encoder,src,dst);
  scan(encoder,dst,again);  // Reuse scratch immediately, with a dependent operation.
  ctx.submit(encoder);
  const a = await ctx.read(dst,Uint32Array);
  const b = await ctx.read(again,Uint32Array);
  let sum = 0, twice = 0;
  for (let i=0; i<n; i++) {
    check(a[i] === sum && b[i] === twice,`Incorrect scan of ${n} words at ${i}`);
    twice = (twice + sum) >>> 0;
    sum = (sum + input[i]) >>> 0;
  }
  check(a[n] === 71,'Scan wrote past its output');
}

async function compareReduction(ctx,n) {
  // All-positive and all-negative blocks catch accidental padding with zero.
  const sign = n % 2 === 0 ? 1 : -1;
  const input = Float32Array.from({ length:n+1 },(_,i) => sign * (1 + (37*i)%19));
  input[n-1] = sign * 32;
  input[n] = -sign * 2048;
  const src = ctx.buffer(input);
  const expected = { sum:0, min:Infinity, max:-Infinity };
  for (const v of input.subarray(0,n)) {
    expected.sum += v;
    expected.min = Math.min(expected.min,v);
    expected.max = Math.max(expected.max,v);
  }
  for (const [op,value] of Object.entries(expected)) {
    const reduce = await createGPUReduction(ctx,n,op);
    const dst = ctx.buffer(new Float32Array([31,47]));
    const encoder = ctx.encoder();
    reduce(encoder,src,dst);
    ctx.submit(encoder);
    const [actual,guard] = await ctx.read(dst);
    check(actual === value && guard === 47,`Incorrect ${op} of ${n} floats`);
  }
}

async function compareFractionalSum(ctx) {
  const data = Float32Array.from({ length:10007 },(_,i) => Math.cos(i*0.137));
  const sum = await createGPUReduction(ctx,data.length);
  const src = ctx.buffer(data), dst = ctx.buffer(4);
  const encoder = ctx.encoder();
  sum(encoder,src,dst);
  ctx.submit(encoder);
  const [value] = await ctx.read(dst);
  const error = Math.abs(value - data.reduce((a,b) => a+b,0));
  const norm = data.reduce((a,b) => a+Math.abs(b),0);
  check(error <= 2e-6*norm,'Excessive cancellation error in f32 reduction');
  return error;
}

export async function validateScan(device) {
  const ctx = createGPUContext(device);
  try {
    for (const n of [0,-1,0.5,NaN,65535*512+1]) {
      await rejection(() => createGPUScan(ctx,n),RangeError);
      await rejection(() => createGPUReduction(ctx,n),RangeError);
    }
    await rejection(() => createGPUReduction(ctx,2,'product'),RangeError);
    const scan = await createGPUScan(ctx,4), reduce = await createGPUReduction(ctx,4);
    const src = ctx.buffer(16), small = ctx.buffer(4);
    for (const encode of [scan,reduce]) {
      await rejection(() => encode(ctx.encoder(),src,src),TypeError);
      await rejection(() => encode(ctx.encoder(),small,src),RangeError);
    }
    await rejection(() => scan(ctx.encoder(),src,small),RangeError);
    const sizes = [1,2,3,4,127,511,512,513,1028,512**2+7];
    for (const n of sizes) {
      await compareScan(ctx,n);
      await compareReduction(ctx,n);
    }
    return { sizes, sumError:await compareFractionalSum(ctx) };
  } finally {
    ctx.destroy();
  }
}
