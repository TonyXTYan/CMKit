import { createGPUContext } from '../js/gpu-runtime.js';
import { createGPUContacts, createWebGPUContacts } from '../js/gpu-contacts.js';
import { sweepBalls, sweepPlane, sweepSegment, sweepBox, resolveContact } from '../js/collisions.js';

function check(ok,message) {
  if (!ok) throw new Error(message);
}

async function rejects(operation,pattern) {
  try { await operation(); }
  catch (error) { if (pattern.test(error.message)) return; throw error; }
  throw new Error('Expected a contact query error matching '+pattern);
}

function reference(balls,{ dt = 0, dimension, planes = [], segments = [], boxes = [] }) {
  const moving = balls.map(a => ({ ...a,v:dt ? a.v : Array(dimension).fill(0) }));
  const events = [];
  for (const [a,ball] of moving.entries()) {
    for (const [kind,items,sweep] of [['ball',moving,sweepBalls],['plane',planes,sweepPlane],
      ['segment',segments,sweepSegment],['box',boxes,sweepBox]]) {
      for (let b = kind === 'ball' ? a+1 : 0; b < items.length; b++) {
        const hit = sweep(ball,items[b],dt);
        if (hit) events.push({ a,kind,b,...hit });
      }
    }
  }
  return events;
}

function compare(expected,hits,peak) {
  const key = hit => [hit.a,hit.kind,hit.b].join('/');
  for (let i = 0; i < Math.min(hits.length,expected.length); i++) {
    const a = expected[i], b = hits[i];
    check(key(a) === key(b),'Expected '+key(a)+', received '+key(b));
    for (const name of Object.keys(peak)) {
      const errors = [a[name]].flat().map((v,j) => Math.abs(v-[b[name]].flat()[j]));
      peak[name] = Math.max(peak[name],...errors);
      check(peak[name] <= (name === 'normal' ? 2e-4 : 2e-5),
        'Inaccurate '+name+' for '+key(a)+' '+JSON.stringify([a,b]));
    }
  }
  check(expected.length === hits.length,'Contact count '+hits.length+' expected '+expected.length);
}

function randomCase(d,count) {
  let seed = 401;
  const sample = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/2**31-1);
  const vector = length => Array.from({length:d},() => Math.fround(length*sample()));
  const balls = Array.from({length:count},() => (
    { x:vector(3),v:vector(1),r:Math.fround(0.14+0.07*sample()) }));
  const options = { dt:0.125, maxSpeed:2, maxRadius:0.22, dimension:d,
    planes:[{ point:Array(d).fill(-1),normal:[1,2,3].slice(0,d) }],
    boxes:[{ min:Array(d).fill(-1),max:Array(d).fill(1) }],
    segments:Array.from({length:6},() => ({start:vector(2),end:vector(2)})) };
  return { balls,options };
}

async function limits(device) {
  const balls = Array.from({length:6},() => ({x:[0,0,0],r:0.2}));
  for (const [limit,pattern] of [[{capacity:4},/Neighbour capacity/],[{maxContacts:14},/Contact capacity/]]) {
    const detector = await createWebGPUContacts(device,balls.length,{maxRadius:0.25,...limit});
    try {
      await rejects(() => detector.query(balls),pattern);
      await rejects(() => detector.query(balls),/destroyed/);
    } finally {
      detector.destroy();
    }
  }
  const detector = await createWebGPUContacts(device,6,{maxRadius:0.25,maxContacts:15});
  try {
    await rejects(() => detector.query([]),/number of balls/);
    await rejects(() => detector.query(balls.map(a => ({...a,r:0.26}))),/bounds/);
    const result = detector.query(balls);
    await rejects(() => detector.destroy(),/previous query/);
    await rejects(() => detector.query(balls),/previous query/);
    const hits = await result;
    check(hits.length === 15 && hits.every(h => h.normal[0] === 1 && Math.abs(h.depth-0.4)<1e-6),
      'Coincident balls');
    const separated = balls.map((a,i) => ({...a,x:[i,0,0]}));
    const empty = await detector.query(separated);
    const summary = await detector.summary(separated);
    check(summary.firstTime===null && !summary.count,'Expected a null first time for empty input');
    check(empty.length === 0,'Stale contact count');
  } finally {
    detector.destroy();
  }
  await rejects(() => detector.query(balls),/destroyed/);
}

// Leave velocities and positions on the device and inspect the raw output.
async function resident(device) {
  const ctx = createGPUContext(device);
  try {
    const detector = await createGPUContacts(ctx,2,{dt:0.5,maxRadius:0.25,maxSpeed:10,dimension:2});
    const p = ctx.buffer(new Float32Array([-5.25,0,7,0.25, 5.25,0,9,0.25]));
    const v = ctx.buffer(new Float32Array([10,0,7,0, -10,0,9,0]));
    const encoder = ctx.encoder();
    detector.encode(encoder,p,v);
    ctx.submit(encoder);
    const [flags,count,neighbours] = await ctx.read(detector.status,Uint32Array);
    check(!flags && !neighbours && count===1,'Missed full-range sweep');
    const hit = await ctx.read(detector.events);
    check(hit[4] === -1 && hit[7] === 0.5 && hit[8] === 0,'Wrong resident contact layout');
    ctx.write(p,new Float32Array([-0.25,0,7,0.25, 0.25,0,9,0.25]));
    const touching = ctx.encoder();
    detector.encode(touching,p,v);
    ctx.submit(touching);
    check((await detector.summary()).firstTime === 0,'Missing initial contact');
    ctx.write(p,new Float32Array([-5.25,0,7,0.25, 5.25,0,9,0.25]));
    const later = ctx.encoder();
    detector.encode(later,p,v);
    ctx.submit(later);
    check((await detector.summary()).firstTime === 0.5,'Stale first contact');
    ctx.write(v,new Float32Array([10.2]));
    const invalid = ctx.encoder();
    detector.encode(invalid,p,v);
    ctx.submit(invalid);
    await rejects(() => detector.read(),/bounds/);
  } finally {
    ctx.destroy();
  }
}

export async function validateContacts(device) {
  const peak = { time:0,depth:0,normal:0,point:0 };
  const cases = [];
  async function run(balls,options) {
    const detector = await createWebGPUContacts(device,balls.length,options);
    try {
      const expected = reference(balls,options);
      const hits = await detector.query(balls);
      compare(expected,hits,peak);
      compare(expected,await detector.query(balls),peak);
      const summary = await detector.summary(balls);
      check(summary.count === hits.length && summary.firstTime === Math.min(...hits.map(h => h.time)),
        'Inconsistent first-contact summary');
      cases.push({ d:options.dimension,count:balls.length,hits:hits.length });
      return hits;
    } finally {
      detector.destroy();
    }
  }
  const test = await run([{x:[-3,0],v:[10,0],r:0.5}],{ dimension:2,dt:1,maxSpeed:10,maxRadius:0.5,
    segments:[{start:[0,-1],end:[0,1]}] });
  const response = resolveContact({x:[-0.5,0],v:[10,0],m:1},null,test[0],{restitution:0.5});
  check(test[0].time === 0.25 && response.a.v[0] === -5,'Missed the fast disc');

  // In f32, 20 - 19.8 leaves 0.20000076. The first ball touches at
  // exactly one second. The second falls short by 0.1 mm.
  for (const dimension of [2,3]) {
    const balls = [19.8,19.7999].map((speed,i) => dimension === 2
      ? { x:[-20,0.25+0.5*i], v:[speed,0], r:0.2 }
      : { x:[0.25+0.5*i,0.5,20], v:[0,0,-speed], r:0.2 });
    const target = dimension === 2 ? { min:[0,0],max:[1,1] } : { min:[0,0,-1],max:[1,1,0] };
    const hits = await run(balls,{ dimension,dt:1,maxSpeed:20,maxRadius:0.2,boxes:[target] });
    check(hits.length === 1 && hits[0].a === 0 && hits[0].kind === 'box','Swept box endpoint');
  }

  // Grazing and near-miss corner, exact endpoint, two moving centres,
  // initial penetration, zero-length obstacle and a central line hit.
  await run([[-3,1.5],[-3,1.51],[0,0],[1,1],[6,0],[3,0]].map((x,i) =>
    ({x,v:[i<2 ? 5 : i===4 ? -2 : 0,0],r:0.5})),{ dimension:2,dt:1,maxSpeed:5,maxRadius:0.5,
      segments:[{start:[0,0],end:[0,0]},{start:[-2,0],end:[2,0]}],
      boxes:[{min:[-1,-1],max:[1,1]}],maxContacts:64 });
  const box = { min:[-1,-1,-1], max:[1,1,1] };
  const spheres = [[-4,1.3,1.3],[-4,1.4,1.4],[-4,1.3,0],[-4,0,0],[0,0,0],[1,1,1],[-2,1.5,0]]
    .map(x => ({x,r:0.5,v:[8,0,0]}));
  const edge = await run(spheres,{dimension:3,dt:1,maxSpeed:8,maxRadius:0.5,boxes:[box]});
  check(!edge.some(hit => hit.kind==='box' && hit.a===1),'Rounded corner false positive');
  for (const [d,n] of [[2,257],[3,513]]) {
    const {balls,options} = randomCase(d,n);
    await run(balls,options);
    await run(balls,{...options,dt:0});
  }
  await resident(device);
  await limits(device);
  return { cases,peak };
}
