// Optional cross-kit regression. Run from CMKit with the MathKit checkout as argument.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  chainMotion, doublePendulumStep, eulerLagrange, hamiltonianField, legendreTransform,
  nbodyDerivative, pairForces, spring, variationalStep,
} from '../js/cmkit.js';

if (process.argv.length !== 3) {
  console.error('Usage: node tests/compare-formulations.mjs <MathKit checkout>');
  process.exit(1);
}
const load = folder => import(pathToFileURL(resolve(process.argv[2], 'js', folder, 'index.js')));
const { rk4Step, implicitMidpointStep, jacobian, symplecticDefect } = await load('numerical-analysis');
const { lyapunov, poincareSection } = await load('dynamical-systems');
const distance = (x,y) => Math.hypot(...x.map((a,i) => a-y[i]));

// Two masses m = 2 with three springs k = 3, the endpoints held fixed.
const potential = ([x,y]) => 1.5*(x*x + y*y + (y-x)**2);
const L = (t,q,[u,v]) => u*u + v*v - potential(q);
const H = (t,q,[a,b]) => (a*a+b*b)/4 + potential(q);
const toP = ([x,y,u,v]) => [x,y,2*u,2*v];
const toV = ([x,y,a,b]) => [x,y,a/2,b/2];

function newton(t,[x,y,u,v]) {
  const force = (_t,q) => {
    const f = pairForces(q, null, (i,j,d) => spring(d,3).force);
    return f.map(([value],i) => [value-3*q[i][0]]);
  };
  const z = nbodyDerivative([2,2],[[x],[y]],[[u],[v]],t,force);
  return [...z.q.flat(),...z.v.flat()];
}
function lagrange(t,z) {
  const v = z.slice(2);
  return [...v,...eulerLagrange(L,t,z.slice(0,2),v).acceleration];
}
function hamilton(t,z) {
  const { q,p } = hamiltonianField(H,t,z.slice(0,2),z.slice(2));
  return [...q,...p];
}
function midpointMap(z) {
  const { q,p } = variationalStep(L,0,z.slice(0,2),z.slice(2),0.02,toV(z).slice(2));
  return [...q,...p];
}
const start = [1,-0.4,0.1,1], canonical = toP(start);
const momenta = canonical.slice(2), x = start.slice(0,2);
const dual = legendreTransform(L,0,x,momenta,[0,0]);
assert.ok(distance(dual.v,start.slice(2)) < 1e-9);
assert.ok(Math.abs(dual.energy-H(0,x,momenta)) < 1e-9);
const defect = symplecticDefect(jacobian(midpointMap,canonical));
assert.ok(defect < 2e-6);
let n = start, l = start, h = canonical, discrete = canonical, midpoint = canonical;
let worst = 0, gap = 0;
for (let i = 0; i < 50; i++) {
  const t = i/50;
  n = rk4Step(newton,t,n,0.02);
  l = rk4Step(lagrange,t,l,0.02);
  h = rk4Step(hamilton,t,h,0.02);
  midpoint = implicitMidpointStep(hamilton,t,midpoint,0.02);
  discrete = midpointMap(discrete);
  worst = Math.max(worst,distance(n,l),distance(n,toV(h)));
  gap = Math.max(gap,distance(discrete,midpoint));
}
const ref = chainMotion(x,start.slice(2),1,2,3);
assert.ok(distance(n,[...ref.x,...ref.v]) < 3e-7 && worst < 1e-8 && gap < 1e-8);
console.log('Largest RK4 formulation difference',worst,'midpoint difference',gap,'symplectic defect',defect);

// The moving inertia matrix of a double pendulum exercises L_vq and L_vv.
const params = [1,2,1,0.75,9.81];
function pendulum(_t,[a,b],[u,v]) {
  const [m,n,r,s,g] = params;
  return ((m+n)*r*r*u*u+n*s*s*v*v)/2 + n*r*s*u*v*Math.cos(a-b)
    + (m+n)*r*g*Math.cos(a)+n*s*g*Math.cos(b);
}
const field = (t,z) => [...z.slice(2), ...eulerLagrange(pendulum,t,z.slice(0,2),z.slice(2)).acceleration];
let model = [1,0.6,0.2,-0.4], reference = model;
for (let i=0; i<40; i++) {
  model = rk4Step(field,i/200,model,1/200);
  reference = doublePendulumStep(reference,1/200,params);
}
console.log('Double pendulum difference',distance(model,reference));
assert.ok(distance(model,reference) < 1e-7);

// A complete period of an oscillator preserves distances. Use the oscillator
// as a zero-growth control for the tangent and section diagnostics.
const rotate = z => implicitMidpointStep((_t,[x,p]) => [p,-x],0,z,0.1);
const growth = lyapunov(rotate, (_x,u) => rotate(u), [1,0],[0,1],160,0.1);
assert.ok(Math.abs(growth.exponent) < 1e-9);
const path = [[1,0]];
for (let i=0;i<160;i++) path.push(rotate(path.at(-1)));
const hits = poincareSection(path,0,0,1);
assert.equal(hits.length,2);
assert.ok(hits.every(([,v]) => Math.abs(v-1) < 0.002));
