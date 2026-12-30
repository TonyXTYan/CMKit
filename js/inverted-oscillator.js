// Inertial frame, unit mass: x'' = lambda² x - force. All units SI.
// Oppose the growing coordinate until reaching the stable line, then coast.
function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

function positive(x) {
  if (finite(x) <= 0) throw new RangeError('Expected a positive number');
  return x;
}

// For |λt| below 10⁻⁸ the relative corrections in sinh(λt)/(λt) and
// 2(cosh(λt)−1)/(λt)² are below machine precision. Keep the physical impulse
// even if λt underflows. Reconstructing v from G−D can lose it entirely.
function shortPulse(x, v, lambda, force, time) {
  const u = lambda * time;
  const free = lambda > 1 ? (lambda * u) * x :
    time > 1 ? (lambda * x) * u : (lambda * x) * lambda * time;
  const impulse = free - force * time;
  return { x: finite(x + time * (v + impulse / 2)), v: finite(v + impulse) };
}

/** Exact control law for the linear inverted oscillator. See docs/inverted-oscillator.md. */
export function invertedOscillator(x, v, lambda, maxForce) {
  finite(x);
  finite(v);
  positive(lambda);
  positive(maxForce);
  const bound = positive(lambda < 1 ? maxForce / (2 * lambda) / lambda : maxForce / lambda / lambda / 2);
  const growing = finite((x + v / lambda) / 2);
  const decaying = finite((x - v / lambda) / 2);
  const magnitude = Math.abs(growing);
  const status = magnitude < bound ? 'recoverable' : magnitude === bound ? 'boundary' : 'escaping';
  // When |G|/B is tiny, the linear term of −log(1−|G|/B) suffices.
  // Divide by Bλ in one go so that |G|/B need never be representable.
  const captureTime = status !== 'recoverable' ? Infinity :
    magnitude / bound < 1e-16 ? finite(magnitude / (bound * lambda)) :
    finite((magnitude <= bound / 2 ? -Math.log1p(-magnitude / bound) :
      Math.log(bound / (bound - magnitude))) / lambda);
  if (magnitude > 0 && captureTime === 0) throw new RangeError('Capture time underflows');
  const sign = Math.sign(growing);
  const target = sign * bound;

  function at(time) {
    if (finite(time) < 0) throw new RangeError('Time must be non-negative');
    const captured = time >= captureTime;
    const force = captured ? 0 : sign * maxForce;
    if (time === 0) return { x, v, growing, force };
    const pulse = Math.min(time, captureTime);
    const t = lambda * pulse;
    if (t < 1e-8) {
      const state = shortPulse(x, v, lambda, sign * maxForce, pulse);
      if (captured) {
        const position = state.x * Math.exp(-lambda * (time - captureTime));
        return { x: position, v: finite(-lambda * position), growing: 0, force };
      }
      const g = t < 1e-16 && status !== 'boundary' ? growing - (target * lambda) * time :
        growing + (growing - target) * Math.expm1(t);
      return { ...state, growing: finite(g), force };
    }
    // While pressing, each coordinate moves relative to the forced equilibrium.
    // Form the decaying coordinate as a weighted sum to avoid cancellation at release.
    let d = decaying * Math.exp(-t) - target * Math.expm1(-t);
    if (captured) d *= Math.exp(-lambda * (time - captureTime));
    const g = captured ? 0 : status === 'boundary' ? growing :
      finite(growing + (growing - target) * Math.expm1(t));
    return { x: finite(g + d), v: finite(lambda * (g - d)), growing: g, force };
  }
  return { growing, bound, captureTime, status, at };
}

/** Motion of x″ = lambda² x − force after `time` under a constant force. A force of lambda² h stands for a support moved to h. */
export function forcedOscillator(x, v, lambda, force, time) {
  [x, v, force].forEach(finite);
  positive(lambda);
  if (finite(time) < 0) throw new RangeError('Time must be non-negative');
  if (time === 0) return { x, v };
  if (lambda * time < 1e-8) return shortPulse(x, v, lambda, force, time);
  const centre = force / lambda / lambda, c = Math.cosh(lambda * time), s = Math.sinh(lambda * time);
  return { x: finite(centre + (x - centre) * c + v / lambda * s), v: finite(lambda * (x - centre) * s + v * c) };
}
