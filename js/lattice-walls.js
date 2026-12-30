// Interpolate a reflected population at the actual obstacle intersection.
// The fluid centre and the next (solid) centre bracket a single crossing.
// An intervening periodic seam must also wrap the mask samples.
export function obstacleLink(solid, centre, direction, size, site, dest, upstream, reverse) {
  let lo = 0, hi = 1;
  const point = centre.slice();
  for (let i = 0; i < 36; i++) {
    const q = (lo+hi)/2;
    for (let a = 0; a < point.length; a++) {
      const p = centre[a] + q*direction[a];
      point[a] = p < 0 ? p+size[a] : p >= size[a] ? p-size[a] : p;
    }
    const mask = solid(...point);
    if (typeof mask !== 'boolean') throw new RangeError('Expected a Boolean obstacle mask');
    if (mask) hi = q;
    else lo = q;
  }
  const q = (lo+hi)/2;
  if (Math.abs(q-0.5) < 2**-36) return null;
  // Linear Bouzidi interpolation. After streaming, the post-collision
  // upstream and reverse populations are already at the supplied indices.
  return { site, dest, other: q < 0.5 ? upstream : reverse,
    weight: q < 0.5 ? 1-2*q : 1-1/(2*q) };
}

export function correctReflection(next, { site, dest, other, weight }) {
  const change = weight*(next[other]-next[dest]);
  next[dest] += change;
  // Compensate locally in the zero-velocity population. This conserves
  // mass without changing the reflected momentum or its reaction force.
  next[site] -= change;
  return change;
}
