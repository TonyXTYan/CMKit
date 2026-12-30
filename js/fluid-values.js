// Checks shared by the fluid calculations. A non-finite result is as
// unsuitable for the next step as a non-finite initial condition.
export function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError('Expected a finite number');
  return x;
}

export function positive(x) {
  if (finite(x) <= 0) throw new RangeError('Expected a positive number');
  return x;
}

export function nonnegative(x) {
  if (finite(x) < 0) throw new RangeError('Expected a non-negative number');
  return x;
}

export function integer(x, min = 1) {
  if (!Number.isSafeInteger(x) || x < min) throw new RangeError('Invalid integer');
  return x;
}
