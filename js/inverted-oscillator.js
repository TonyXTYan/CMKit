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

/** Exact control law for the linear inverted oscillator. See docs/inverted-oscillator.md. */
export function invertedOscillator(x, v, lambda, maxForce) {
  finite(x);
  finite(v);
  positive(lambda);
  positive(maxForce);
  const bound = positive(maxForce / lambda / lambda / 2);
  const growing = finite((x + v / lambda) / 2);
  const decaying = finite((x - v / lambda) / 2);
  const magnitude = Math.abs(growing);
  const status = magnitude < bound ? 'recoverable' : magnitude === bound ? 'boundary' : 'escaping';
  // log1p resolves small starts. Near the edge, subtract first to retain the gap.
  const captureTime = status !== 'recoverable' ? Infinity :
    finite((magnitude <= bound / 2 ? -Math.log1p(-magnitude / bound) :
      Math.log(bound / (bound - magnitude))) / lambda);
  const sign = Math.sign(growing);
  const target = sign * bound;

  function at(time) {
    if (finite(time) < 0) throw new RangeError('Time must be non-negative');
    const captured = time >= captureTime;
    const force = captured ? 0 : sign * maxForce;
    if (time === 0) return { x, v, growing, force };
    const t = lambda * Math.min(time, captureTime);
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
  const centre = force / lambda / lambda, c = Math.cosh(lambda * time), s = Math.sinh(lambda * time);
  return { x: finite(centre + (x - centre) * c + v / lambda * s), v: finite(lambda * (x - centre) * s + v * c) };
}
