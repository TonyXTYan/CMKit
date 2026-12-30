import test from 'node:test';
import assert from 'node:assert/strict';
import { forcedOscillator, invertedOscillator } from '@tonyxtyan/cmkit';

const near = (x, y, tolerance = 1e-12) => assert.ok(Math.abs(x - y) <= tolerance, x + ' versus ' + y);

test('a stable launch coasts, a half-bound launch presses for log 2 / lambda', () => {
  const stable = invertedOscillator(1, -2, 2, 4);
  assert.equal(stable.captureTime, 0);
  assert.equal(stable.at(0).force, 0);
  near(stable.at(0.5).x, Math.exp(-1));
  for (const sign of [-1, 1]) {
    const model = invertedOscillator(0.5 * sign, 0, 2, 4);
    assert.equal(model.status, 'recoverable');
    near(model.captureTime, Math.log(2) / 2);
    const end = model.at(model.captureTime);
    near(end.x, 0.375 * sign);
    near(end.v, -2 * end.x);
    assert.equal(end.force, 0);
    near(model.at(model.captureTime + 1).x, end.x * Math.exp(-2));
  }
});

test('holding at the boundary is different from recovery and escape', () => {
  const edge = invertedOscillator(0.5, 0.5, 1, 1);
  assert.equal(edge.status, 'boundary');
  assert.equal(edge.captureTime, Infinity);
  assert.equal(edge.at(1000).growing, 0.5);
  const outside = invertedOscillator(0.5, 0.50001, 1, 1);
  assert.equal(outside.status, 'escaping');
  assert.ok(outside.at(2).growing > outside.growing);
  const inside = invertedOscillator(1 - Number.EPSILON, 0, 1, 1);
  near(inside.captureTime, -Math.log(Number.EPSILON));
  assert.equal(inside.at(inside.captureTime).growing, 0);
});

test('trajectory agrees with the shifted hyperbolic solution before release', () => {
  for (const [x, v, lambda, maxForce] of [[0.3, 0.6, 1, 1], [-1, -3, 1.5, 2], [0.3, -1, 2, 2]]) {
    const m = invertedOscillator(x, v, lambda, maxForce);
    const offset = Math.sign(x + v / lambda) * maxForce / lambda ** 2;
    for (const t of [0, 0.1, 0.2, Math.min(m.captureTime, 1)]) {
      const s = m.at(t);
      near(s.x, offset + (x - offset) * Math.cosh(lambda * t) + v / lambda * Math.sinh(lambda * t));
      near(s.v, lambda * (x - offset) * Math.sinh(lambda * t) + v * Math.cosh(lambda * t));
    }
  }
  const m = invertedOscillator(0.3, 0.6, 1, 1);
  assert.ok(m.at(1).x > 0.5 && Number.isFinite(m.captureTime));
});

test('invalid parameters and failed numerical ranges are refused', () => {
  for (const p of [[0, 0, -1, 2], [0, 0, 1, 0], [Infinity, 0, 1, 1], [0, NaN, 1, 1]]) {
    assert.throws(() => invertedOscillator(...p), RangeError);
  }
  const m = invertedOscillator(2, 0, 1, 1);
  for (const t of [-1, Infinity, 1000]) assert.throws(() => m.at(t), RangeError);
});

test('a constant force agrees with the control law, and short steps join up', () => {
  for (const [x, v, lambda, maxForce] of [[0.3, 0.6, 1, 1], [-0.2, -0.3, 3, 4]]) {
    const m = invertedOscillator(x, v, lambda, maxForce), t = Math.min(m.captureTime, 0.4) * 0.9;
    const whole = forcedOscillator(x, v, lambda, m.at(0).force, t);
    near(whole.x, m.at(t).x);
    near(whole.v, m.at(t).v);
    let s = { x, v };
    for (let i = 0; i < 50; i++) s = forcedOscillator(s.x, s.v, lambda, m.at(0).force, t / 50);
    near(s.x, whole.x);
    near(s.v, whole.v);
  }
  // A support under the tipping point x + v/lambda holds it there while the rest settles.
  const held = forcedOscillator(0.2, 0.3, 2, 4 * 0.35, 1.7);
  near(held.x + held.v / 2, 0.35);
  for (const p of [[NaN, 0, 1, 0, 1], [0, 0, 0, 0, 1], [0, 0, 1, 0, -1], [1, 0, 1, 0, 1000]]) assert.throws(() => forcedOscillator(...p), RangeError);
});

test('a short pulse delivers a finite impulse even when exp(t) rounds to one', () => {
  const model = invertedOscillator(1, 0, 1, 1e20);
  near(model.captureTime, 1e-20, 1e-35);
  near(model.at(5e-21).v, -0.5);
  near(model.at(model.captureTime).x, 1);
  near(model.at(model.captureTime).v, -1);
});

test('the capture time and impulse survive underflow in both dimensionless arguments', () => {
  for (const sign of [-1, 1]) {
    const x = sign * 2e-100;
    const m = invertedOscillator(x, 0, 1e-150, 1);
    near(m.captureTime / 2e-250, 1);
    assert.equal(m.at(0).force, sign);
    const state = m.at(1e-251);
    near(state.x / x, 1);
    near(state.v / -1e-251, sign);
    near(state.growing / 9.5e-101, sign);
    const forced = forcedOscillator(x, 0, 1e-150, sign, 1e-251);
    near(forced.x / x, 1);
    near(forced.v / -1e-251, sign);
    const released = m.at(m.captureTime);
    assert.equal(released.force, 0);
    assert.equal(released.growing, 0);
    near(released.x / x, 1);
    near(released.v / -2e-250, sign);
  }
  // A pure velocity launch moves v²/(2F) to leading order during braking.
  near(invertedOscillator(0, 1, 1, 1e20).at(2e-20).x / 5e-21, 1);
  assert.throws(() => invertedOscillator(2e-100, 0, 1, 1e300), RangeError);
});
