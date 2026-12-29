import assert from 'node:assert/strict';
import test from 'node:test';
import { centreOfMassVelocity, kineticEnergy, splitKineticEnergy, totalMass } from '../js/cmkit.js';

const near = (a, b, tolerance = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test('two particles, worked out by hand', () => {
  const pair = [{ m: 1, v: [3, 0] }, { m: 2, v: [0, 3] }];
  near(totalMass(pair), 3);
  centreOfMassVelocity(pair).forEach((x, i) => near(x, [1, 2][i]));
  near(kineticEnergy(pair), 13.5);
  near(splitKineticEnergy(pair).centreOfMass, 7.5);
});

test('for a pair the relative part is μ |v₁ − v₂|² / 2 with the reduced mass μ', () => {
  const [a, b] = [{ m: 0.7, v: [1.5, -2, 0.25] }, { m: 4.1, v: [-0.5, 3, 1] }];
  const mu = a.m * b.m / (a.m + b.m);
  const gap = a.v.reduce((sum, x, i) => sum + (x - b.v[i]) ** 2, 0);
  near(splitKineticEnergy([a, b]).relative, mu * gap / 2);
});

test('the two parts add up, and a change of frame leaves the relative part alone', () => {
  const system = [1, 2, 3, 4, 5].map((n) => ({ m: n / 3, v: [Math.sin(n), Math.cos(2 * n), n / 7] }));
  const boosted = system.map(({ m, v }) => ({ m, v: v.map((x, i) => x + [2, -1, 5][i]) }));
  for (const s of [system, boosted]) {
    const { centreOfMass, relative } = splitKineticEnergy(s);
    near(centreOfMass + relative, kineticEnergy(s));
  }
  near(splitKineticEnergy(boosted).relative, splitKineticEnergy(system).relative, 1e-11);
});

test('extreme masses and speeds give the right finite answer', () => {
  near(kineticEnergy([{ m: 1e-300, v: [1e200] }]) / 5e99, 1);
  near(centreOfMassVelocity([{ m: 1e308, v: [1] }, { m: 1e308, v: [1] }])[0], 1);
});

test('a result too large for a double is refused', () => {
  assert.throws(() => totalMass([{ m: 1e308, v: [1] }, { m: 1e308, v: [1] }]), RangeError);
  assert.throws(() => kineticEnergy([{ m: 1, v: [1e200] }]), RangeError);
  assert.throws(() => splitKineticEnergy([{ m: 1, v: [1e200] }]), RangeError);
});

test('unusable input is refused', () => {
  assert.throws(() => kineticEnergy([]), RangeError);
  assert.throws(() => kineticEnergy([{ m: 0, v: [1] }]), RangeError);
  assert.throws(() => kineticEnergy([{ m: 1, v: [1] }, { m: 1, v: [1, 2] }]), RangeError);
  assert.throws(() => centreOfMassVelocity([{ m: 1, v: [1, , 3] }]), RangeError);
  for (const x of [NaN, Infinity, undefined]) {
    assert.throws(() => splitKineticEnergy([{ m: 1, v: [x] }]), RangeError);
  }
});
