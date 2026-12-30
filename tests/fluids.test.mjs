import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hydrostaticPressure, buoyancy, floatingSphere, volumeFlux, bernoulli, reynoldsNumber,
  channelFlow, pipeFlow, cylinderFlow, taylorGreen2D, sloshingMode,
} from '@tonyxtyan/cmkit/fluids';
import { buoyancy as fromRoot } from '@tonyxtyan/cmkit';

const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} differs from ${b}`);
const simpson = (f, a, b) => (b - a) * (f(a) + 4 * f((a + b)/2) + f(b)) / 6;

test('hydrostatic pressure integrates to the weight of displaced fluid', () => {
  const density = 1025, g = 9.81, r = 0.23;
  near(hydrostaticPressure(density, 0, g, 101325), 101325);
  near(hydrostaticPressure(density, 2, g, 101325), 121435.5);
  // Integrate upward pressure over immersed rings. At height z from
  // the centre, dA = 2πr dz and the inward vertical normal is -z/r.
  for (const h of [0.01, r, 1.7*r, 2*r]) {
    const weight = simpson(z => -2 * Math.PI * z *
      hydrostaticPressure(density, h - r - z, g), -r, h - r);
    const volume = simpson(z => Math.PI * (r*r - z*z), -r, h - r);
    near(fromRoot(density, volume), weight);
    near(buoyancy(density, volume, 0), 0);
    near(floatingSphere(r, weight/g, density).depth, h);
  }
});

test('neutral and sinking limits use all the available volume', () => {
  const r = 0.5, density = 1000, mass = 4/3 * Math.PI * r ** 3 * density;
  assert.equal(floatingSphere(r, mass, density).state, 'neutral');
  const heavy = floatingSphere(r, 2*mass, density);
  assert.equal(heavy.state, 'sinks');
  near(heavy.depth, 2*r);
  near(heavy.displacedVolume * density, mass);
  const light = floatingSphere(r, mass * 1e-60, density);
  near(light.depth / 1e-30, 1 / Math.sqrt(3));
  assert.equal(light.state, 'floats');
});

test('Venturi continuity, mechanical energy and reversibility, also for signed flow', () => {
  const density = 998, gravity = 9.81, pressure = 101325, area = 0.07, outletArea = 0.025, rise = 0.31;
  for (const velocity of [2, -1, 0]) {
    const out = bernoulli({ density, pressure, velocity, area, outletArea, rise });
    near(volumeFlux(outletArea, out.velocity), area * velocity);
    near(out.pressure / density + out.velocity ** 2 / 2 + gravity * rise, pressure / density + velocity ** 2 / 2);
    const back = bernoulli({ density, pressure: out.pressure, velocity: out.velocity, area: outletArea,
      outletArea: area, rise: -rise });
    near(back.velocity, velocity);
    near(back.pressure, pressure);
  }
  near(reynoldsNumber(1000, -0.1, 0.02, 0.001), 2000);
});

test('channel and pipe profiles integrate to their fluxes and balance wall stress', () => {
  const height = 0.02, radius = 0.04, viscosity = 0.003;
  for (const gradient of [-2.3, 0, 1.5]) {
    const canal = y => channelFlow(y, { height, viscosity, gradient, lower: -0.6, upper: 0.2 });
    near(canal(0).velocity, -0.6);
    near(canal(height).velocity, 0.2);
    near(canal(0).fluxPerWidth, simpson(y => canal(y).velocity, 0, height));
    near(canal(height).shear - canal(0).shear, height * gradient);
    const pipe = r => pipeFlow(r, { radius, viscosity, gradient });
    near(pipe(0).flux, simpson(r => pipe(r).velocity * 2 * Math.PI * r, 0, radius));
    near(pipe(radius).velocity, 0);
    near(pipe(radius).shear * 2 * Math.PI * radius, gradient * Math.PI * radius ** 2);
    near(pipe(0).velocity, 2 * pipe(0).mean);
  }
});

test('inviscid cylinder has zero penetration and drag and Kutta–Joukowski lift', () => {
  const radius = 0.8, speed = 2.1, density = 1.6, n = 128, d = 2*Math.PI/n;
  for (const circulation of [0, 1.5, -0.7]) {
    let fx = 0, fy = 0, gamma = 0;
    for (let i = 0; i < n; i++) {
      const c = Math.cos(i*d), s = Math.sin(i*d);
      const { u, v, cp } = cylinderFlow(radius*c, radius*s, { radius, speed, circulation });
      near(u*c + v*s, 0);
      gamma += (v*c - u*s) * radius * d;
      const f = -0.5 * density * speed ** 2 * cp * radius * d;
      fx += f*c;
      fy += f*s;
    }
    near(gamma, circulation);
    near(fx, 0);
    near(fy, -density * speed * circulation);
  }
});

test('Taylor–Green field satisfies the unforced viscous momentum and continuity equations', () => {
  const nu = 0.11, density = 1.3, h = 1e-4;
  const sample = (x, y, t) => taylorGreen2D(0.6+x, 1.4+y, 0.3+t,
    { speed: 1.7, waveNumber: 2.2, kinematicViscosity: nu, density });
  const centre = sample(0, 0, 0);
  const dx = key => (sample(h,0,0)[key] - sample(-h,0,0)[key]) / (2*h);
  const dy = key => (sample(0,h,0)[key] - sample(0,-h,0)[key]) / (2*h);
  const dt = key => (sample(0,0,h)[key] - sample(0,0,-h)[key]) / (2*h);
  near(dx('u') + dy('v'), 0, 1e-10);
  near(dx('v') - dy('u'), centre.vorticity, 1e-7);
  for (const key of ['u', 'v']) {
    const laplace = (sample(h,0,0)[key] + sample(-h,0,0)[key] + sample(0,h,0)[key] +
      sample(0,-h,0)[key] - 4*centre[key]) / (h*h);
    const dp = (key === 'u' ? dx : dy)('pressure');
    near(dt(key) + centre.u * dx(key) + centre.v * dy(key) + dp / density - nu * laplace, 0, 1e-7);
  }
});

test('sloshing has the shallow wave speed and deep gravity and capillary limits', () => {
  const width = 2, depth = 1e-6, gravity = 9.81;
  const slow = sloshingMode({ width, depth });
  near(slow.period * Math.sqrt(gravity*depth), 2*width, 1e-11);
  const deep = sloshingMode({ width, depth: 30, mode: 2 });
  near(deep.omega ** 2, gravity * Math.PI);
  const capillary = sloshingMode({ width, depth: 30, gravity: 0, surfaceTension: 0.072 });
  near(capillary.omega ** 2, 0.072 * (Math.PI/width) ** 3 / 1000);
});

test('refuse invalid scales, out-of-domain queries and non-finite results', () => {
  for (const f of [
    () => hydrostaticPressure(1, -1), () => hydrostaticPressure(1e300, 1e100),
    () => buoyancy(-1, 0), () => floatingSphere(0, 2, 1), () => floatingSphere(1, -1, 2),
    () => volumeFlux(0, 1), () => reynoldsNumber(1, 2, 1, 0),
    () => bernoulli({ density: 1, pressure: 4, velocity: 1, area: 1, outletArea: 0 }),
    () => channelFlow(1.1, { height: 1, viscosity: 1 }),
    () => pipeFlow(-1, { radius: 2, gradient: -1, viscosity: 2 }),
    () => cylinderFlow(0.5, 0, { radius: 1, speed: 1 }),
    () => taylorGreen2D(0, 0, -1, { speed: 1, waveNumber: 1, kinematicViscosity: 1 }),
    () => sloshingMode({ width: 1, depth: 1, mode: 1.5 }),
    () => sloshingMode({ width: 1, depth: 1, gravity: 0 }),
  ]) assert.throws(f, RangeError);
});
