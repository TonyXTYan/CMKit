import assert from 'node:assert/strict';
import test from 'node:test';
import { coupledMotion, pendulumWave, pendulumStep } from '../js/cmkit.js';

const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`);
const system = { mass: 1, spring: 1, coupling: 1.5 };
const initial = { x1: 1, x2: 0, v1: 0, v2: 0 };
const wave = { count: 5, firstCycles: 8, duration: 12, amplitude: Math.PI / 2, gravity: 9.81 };

test('frequencies 1 and 2 rad/s transfer the whole displacement after π seconds', () => {
  const s = coupledMotion(system, initial, Math.PI);
  near(s.x1, 0);
  near(s.x2, -1);
  near(s.v1, 0);
  near(s.v2, 0);
  near(s.energy2, 0.5);
  near(s.couplingEnergy, 0.75);
});

test('uncoupled masses evolve independently and in-phase motion ignores the central spring', () => {
  const solo = coupledMotion({ ...system, coupling: 0 }, initial, Math.PI / 2);
  near(solo.v1, -1);
  near(solo.v2, 0);
  const pair = coupledMotion(system, { ...initial, x2: 1 }, Math.PI / 2);
  near(pair.v1, -1);
  near(pair.v2, -1);
  near(pair.couplingEnergy, 0);
});

test('general motion preserves total energy and reverses in time', () => {
  const start = { x1: 0.3, x2: -0.7, v1: 1, v2: 2 };
  for (const t of [0, 0.123, 4, 123]) {
    const s = coupledMotion(system, start, t);
    near(s.energy1 + s.energy2 + s.couplingEnergy, (0.09 + 0.49 + 1 + 4 + 1.5) / 2);
    const back = coupledMotion(system, s, -t);
    for (const key of Object.keys(start)) near(back[key], start[key]);
  }
});

test('energies keep their value when a square alone would underflow or overflow', () => {
  const stiff = { mass: 1e300, spring: 1e300, coupling: 1e300 };
  const s = coupledMotion(stiff, { x1: 1e-200, x2: 0, v1: 0, v2: 1e-200 }, 0);
  for (const energy of [s.energy1, s.energy2, s.couplingEnergy]) near(energy / 5e-101, 1);
  const soft = { mass: 1e-300, spring: 1e-300, coupling: 1e-300 };
  near(coupledMotion(soft, { x1: 1e200, x2: 0, v1: 0, v2: 0 }, 0).energy1 / 5e99, 1);
});

test('direct integration gives alternating sides at half time and a common return', () => {
  const bobs = pendulumWave(wave);
  assert.equal(bobs.length, wave.count);
  for (const [i, { length, period, cycles }] of bobs.entries()) {
    assert.equal(cycles, wave.firstCycles + i);
    near(period * cycles, wave.duration);
    let s = { angle: wave.amplitude, angularVelocity: 0 };
    const n = 1024 * cycles;
    for (let j = 1; j <= n; j++) {
      s = pendulumStep(s, wave.duration / n, length, wave.gravity);
      if (j === n / 2) near(s.angle, (-1) ** cycles * wave.amplitude, 1e-8);
    }
    near(s.angle, wave.amplitude, 1e-8);
    near(s.angularVelocity, 0, 1e-7);
  }
});

test('nonphysical springs and unusable wave settings are rejected', () => {
  for (const change of [{ mass: 0 }, { spring: -1 }, { coupling: -1 }]) {
    assert.throws(() => coupledMotion({ ...system, ...change }, initial, 0), RangeError);
  }
  assert.throws(() => coupledMotion(system, initial, NaN), RangeError);
  for (const change of [{ count: 0 }, { count: 10001 }, { firstCycles: 1.5 }, { duration: Infinity },
    { amplitude: 0 }, { amplitude: Math.PI }, { gravity: -1 }]) {
    assert.throws(() => pendulumWave({ ...wave, ...change }), RangeError);
  }
});
