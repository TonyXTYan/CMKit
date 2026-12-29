import assert from 'node:assert/strict';
import test from 'node:test';
import { createCavity, shape } from '../js/bottle3d-shape.js';

const { profile, diameter } = shape;
const near = (a, b, tolerance = 1e-13) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} differs from ${b}`);

test('Simpson integration of the closed shell checks capacity, centre and both moments', () => {
  let volume = 0, area = 0, moment = 0, axial = 0, transverse = 0;
  // Include the two radial generators of the end discs. The integrands
  // have degree at most three so Simpson's rule is exact in real arithmetic.
  const path = [[profile[0][0], 0], ...profile, [profile.at(-1)[0], 0]];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = path[i - 1], [h, k] = path[i];
    for (const t of [0, 0.5, 1]) {
      const y = a + (h - a) * t, r = b + (k - b) * t;
      const weight = (t === 0.5 ? 4 : 1) / 6;
      const da = 2 * Math.PI * r * Math.hypot(h - a, k - b) * weight;
      volume += Math.PI * r * r * (h - a) * weight;
      area += da;
      moment += y * da;
      axial += r * r * da;
      transverse += (y * y + r * r / 2) * da;
    }
  }
  near(volume, 500e-6);
  near(volume, shape.volume);
  near(moment / area, 0);
  near(axial / area, shape.axial);
  near(transverse / area, shape.transverse);
  near(diameter, 2 * Math.max(...profile.map(([, r]) => r)));
  near(shape.height, profile.at(-1)[0] - profile[0][0]);
});

// Independent clearance to the unshifted profile via closest points on
// its finite generators. A negative value denotes an exterior point.
function clearance(x, y, z) {
  const r = Math.hypot(x, z);
  let gap = Math.min(y - profile[0][0], profile.at(-1)[0] - y);
  for (let i = 1; i < profile.length; i++) {
    const [a, b] = profile[i - 1], [h, k] = profile[i];
    const dy = h - a, dr = k - b;
    if (a <= y && y <= h && r > b + dr * (y - a) / dy) return -1;
    const t = Math.min(1, Math.max(0, ((y - a) * dy + (r - b) * dr) / (dy ** 2 + dr ** 2)));
    gap = Math.min(gap, Math.hypot(y - a - t * dy, r - b - t * dr));
  }
  return gap;
}

test('all resolutions give a centred cubic lattice of distinct enclosed sites, bottom first', () => {
  for (let columns = 5; columns <= 12; columns++) {
    const spacing = diameter / columns;
    const { project, sites } = createCavity(spacing);
    const seen = new Set(), out = new Float64Array(6);
    let previous = -Infinity, sx = 0, sz = 0;
    for (const [x, y, z] of sites) {
      assert.ok(y >= previous);
      previous = y;
      sx += x;
      sz += z;
      assert.ok(Math.hypot(sx, sz) <= diameter / 2);
      assert.equal(project(x, y, z, out), false);
      assert.ok(clearance(x, y, z) >= spacing / 2 - 1e-13);
      const cell = [x, y - sites[0][1], z].map(u => Math.round(u / spacing));
      near(x, cell[0] * spacing);
      near(y - sites[0][1], cell[1] * spacing);
      near(z, cell[2] * spacing);
      seen.add(cell.join(','));
    }
    near(sx, 0);
    near(sz, 0);
    assert.equal(seen.size, sites.length);
    assert.ok(profile.at(-1)[0] - previous < 1.5 * spacing);
  }
});

test('projection follows the inward normal on the shoulder and both end discs', () => {
  const spacing = diameter / 7;
  const { project } = createCavity(spacing), out = new Float64Array(6);
  const [a, b] = profile[9], [h, k] = profile[10];
  const length = Math.hypot(h - a, k - b);
  const points = [
    [0, profile[0][0], 0, 0, 1, 0],
    [0, profile.at(-1)[0], 0, 0, -1, 0],
    [0, (a + h) / 2, (b + k) / 2, 0, (k - b) / length, -(h - a) / length],
  ];
  for (const p of points) {
    assert.ok(project(p[0], p[1], p[2], out));
    for (let i = 0; i < 3; i++) {
      near(out[i + 3], p[i + 3]);
      near(out[i], p[i] + spacing / 2 * p[i + 3]);
    }
  }
});

test('bevel, waist, shoulder and neck joins maintain full particle clearance', () => {
  for (const columns of [5, 8, 12]) {
    const d = diameter / (2 * columns);
    const { project } = createCavity(2 * d), out = new Float64Array(6);
    for (const [y, r] of profile) {
      for (const dy of [-d, 0, d]) {
        const x = 0.6 * r, z = 0.8 * r;
        if (!project(x, y + dy, z, out)) {
          assert.ok(clearance(x, y + dy, z) >= d - 1e-13);
          continue;
        }
        const [u, v, w, nx, ny, nz] = out;
        near(clearance(u, v, w), d);
        near(Math.hypot(nx, ny, nz), 1);
        near((u - x) * nx + (v - y - dy) * ny + (w - z) * nz, Math.hypot(u - x, v - y - dy, w - z));
        assert.equal(project(u, v, w, out), false);
      }
    }
  }
  for (const spacing of [NaN, 0, diameter]) assert.throws(() => createCavity(spacing), RangeError);
});
