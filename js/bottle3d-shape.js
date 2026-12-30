// Sealed axisymmetric shell, local +y towards the cap. The design dimensions
// are [height above base, radius] in mm. Adjust the lower cylindrical section
// alone to set the capacity, then use SI units throughout.
function bottleShape() {
  const rings = [
    [0, 24], [3, 29], [8, 32.5], [45, 32.5], [65, 28], [85, 27.5], [105, 28],
    [118, 32.5], [135, 32.5], [147, 30], [179, 12.5], [197, 12.5], [200, 15], [214, 15],
  ].map(([y, r]) => [y / 1000, r / 1000]);
  const capacity = () => rings.slice(1).reduce((sum, [y, r], i) => {
    const [z, s] = rings[i];
    return sum + Math.PI * (y - z) * (r * r + r * s + s * s) / 3;
  }, 0);
  const radius = rings[2][1];
  const extra = (0.0005 - capacity()) / (Math.PI * radius ** 2);
  for (let i = 3; i < rings.length; i++) rings[i][0] += extra;

  // Uniform mass per area. A ring has Iyy/m = r² and Ixx/m = y² + r²/2
  // about the base. Two-point Gauss integration is exact for the resulting
  // cubics in distance along each generator. The end discs have mean r² = R²/2.
  let area = 0, first = 0, axial = 0, transverse = 0;
  function add(y, meanR2, weight) {
    area += weight;
    first += weight * y;
    axial += weight * meanR2;
    transverse += weight * (y * y + meanR2 / 2);
  }
  for (const [y, r] of [rings[0], rings.at(-1)]) add(y, r * r / 2, Math.PI * r * r);
  for (let i = 1; i < rings.length; i++) {
    const [y, r] = rings[i - 1];
    const dy = rings[i][0] - y, dr = rings[i][1] - r;
    const length = Math.hypot(dy, dr);
    for (const t of [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)]) {
      const a = r + t * dr;
      add(y + t * dy, a * a, Math.PI * a * length);
    }
  }
  const centre = first / area;
  return {
    profile: rings.map(([y, r]) => [y - centre, r]),
    volume: capacity(), height: rings.at(-1)[0], diameter: 2 * radius,
    axial: axial / area, transverse: transverse / area - centre ** 2,
  };
}

export const shape = bottleShape();

// Shift each line in the (y,r) plane inwards by the particle radius d.
// Where slopes decrease, the shifted lines intersect. Where slopes increase,
// join their ends by an arc of radius d centred on the original vertex.
export function offsetProfile(d) {
  const { profile } = shape;
  const parts = [];
  let lo = profile[0][0] + d;
  for (let i = 1; i < profile.length; i++) {
    const [a, b] = profile[i - 1], [y, r] = profile[i];
    const k = (r - b) / (y - a), n = Math.sqrt(1 + k * k);
    let hi = y - d, next = hi;
    if (i + 1 < profile.length) {
      const [z, s] = profile[i + 1];
      const l = (s - r) / (z - y), m = Math.sqrt(1 + l * l);
      if (k >= l) hi = next = y + d * (k + l) / (n + m);
      else {
        hi = y + d * k / n;
        next = y + d * l / m;
      }
    }
    if (hi <= lo) throw new RangeError('Particle too large for bottle profile');
    parts.push({ lo, hi, y: lo, r: b + k * (lo - a) - d * n, k, arc: false });
    if (next > hi) parts.push({ lo: hi, hi: next, y, r, k: 0, arc: true });
    lo = next;
  }
  return parts;
}

/** Particle-centre domain. The caller supplies a six-component output buffer. */
export function createCavity(spacing) {
  if (!Number.isFinite(spacing) || spacing < shape.diameter / 12 || spacing > shape.diameter / 5) {
    throw new RangeError('Expected 5 to 12 spacings across the diameter');
  }
  const d = spacing / 2;
  const parts = offsetProfile(d);
  const bottom = parts[0].lo, top = parts.at(-1).hi;
  const tol = 64 * Number.EPSILON * shape.height;
  function radius(y) {
    let i = 0;
    while (parts[i].hi < y) i++;
    const p = parts[i], dy = y - p.y;
    return p.arc ? p.r - Math.sqrt(d * d - dy * dy) : p.r + dy * p.k;
  }

  function project(x, y, z, out) {
    const r = Math.sqrt(x * x + z * z);
    let cy = Math.max(bottom, Math.min(top, y));
    let cr = Math.min(r, radius(cy));
    if (r - cr <= tol && Math.abs(y - cy) <= tol) return false;

    // A closest point has the same azimuth. Start with radial and end-disc
    // clipping, then minimise the distance over the nearby side sections.
    let best = (cy - y) ** 2 + (cr - r) ** 2;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (y < p.lo && (p.lo - y) ** 2 >= best) break;
      if (y > p.hi && (y - p.hi) ** 2 >= best) continue;
      const dy = y - p.y, dr = r - p.r;
      let h, a;
      if (p.arc) {
        // Arc endpoints are also checked by the neighbouring straight lines.
        if (dr >= 0) continue;
        const scale = d / Math.sqrt(dy * dy + dr * dr);
        h = p.y + dy * scale;
        if (h < p.lo || h > p.hi) continue;
        a = p.r + dr * scale;
      } else {
        const t = (dy + dr * p.k) / (1 + p.k * p.k);
        h = Math.max(p.lo, Math.min(p.hi, p.y + t));
        a = p.r + p.k * (h - p.y);
      }
      const distance = (h - y) ** 2 + (a - r) ** 2;
      if (distance < best) {
        best = distance;
        cy = h;
        cr = a;
      }
    }
    const scale = r === 0 ? 0 : cr / r;
    const length = Math.sqrt(best);
    const radial = r === 0 ? 0 : (cr - r) / (length * r);
    out[0] = x * scale;
    out[1] = cy;
    out[2] = z * scale;
    out[3] = x * radial;
    out[4] = (cy - y) / length;
    out[5] = z * radial;
    return true;
  }

  // Fill the centred cubic lattice in horizontal layers. Antipodal pairs
  // leave at most one off-axis site unbalanced in a partially filled layer.
  const pairs = [], sites = [];
  const n = Math.floor(shape.diameter / (2 * spacing));
  for (let i = 0; i <= n; i++) {
    for (let j = i === 0 ? 1 : -n; j <= n; j++) pairs.push([i * spacing, j * spacing]);
  }
  pairs.sort(([x, z], [u, v]) => x * x + z * z - u * u - v * v);
  for (let layer = 0; bottom + layer * spacing <= top; layer++) {
    const y = bottom + layer * spacing, limit = radius(y) + tol;
    sites.push([0, y, 0]);
    for (const [x, z] of pairs) {
      if (x * x + z * z > limit * limit) break;
      sites.push([x, y, z], [-x, y, -z]);
    }
  }
  return { project, sites };
}
