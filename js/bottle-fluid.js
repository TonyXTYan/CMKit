// Weakly compressible SPH in the world frame (metres, seconds). For equal
// particle masses the common mass and kernel normalisation cancel from the
// acceleration. Use density sums in these units throughout.
export const sound = 6; // m/s
const alpha = 0.25; // dimensionless artificial viscosity

// Wendland C² kernel for q = r / (2h) < 1, zero outside. The uniform square
// lattice has four axial and four diagonal neighbours within the support.
const weight = q => (1 - q) ** 4 * (1 + 4 * q);
const rest = 1 + 4 * (weight(0.5) + weight(Math.SQRT1_2));

/**
 * Build a velocity kick with reusable buffers. The caller supplies four independent
 * Float64Arrays of length count, integrates positions and handles moving walls.
 * Use dt <= 0.25 h / (sound + local relative speed) as a step size estimate.
 */
export function createFluid(count, spacing, width, height) {
  if (!Number.isSafeInteger(count) || count < 0 ||
      ![spacing, width, height].every(x => Number.isFinite(x) && x > 0)) {
    throw new RangeError('Expected a non-negative particle count and positive finite dimensions');
  }
  const h = spacing;
  const radius = 2 * h;
  const radius2 = radius * radius;
  const gradient = 20 / radius2;
  const softening = 0.01 * h * h;
  const viscosity = 2 * alpha * sound * h;
  if (!(gradient > 0 && Number.isFinite(gradient) && softening > 0)) {
    throw new RangeError('Particle spacing is outside the supported range');
  }

  // The diagonal bounds either world span at any angle. Merge distant cells
  // if the domain is sparse, keeping grid storage linear. A blank halo removes the
  // need for edge cases when looking through the nine neighbouring cells.
  const side = Math.min(Math.ceil(Math.hypot(width, height) / radius), Math.ceil(2 * Math.sqrt(count)));
  const stride = side + 3;
  const head = new Int32Array(stride * stride);
  const next = new Int32Array(count);

  const density = new Float64Array(count);
  const pressure = new Float64Array(count);
  const dvx = new Float64Array(count);
  const dvy = new Float64Array(count);

  // A square lattice has four unordered pairs per particle. Leave plenty
  // of headroom and grow only if a very dense cluster exceeds the cache.
  const ends = new Int32Array(count);
  let neighbour = new Int32Array(12 * count);
  let factor = new Float64Array(neighbour.length);

  function grow() {
    const more = new Int32Array(2 * neighbour.length);
    const weights = new Float64Array(more.length);
    more.set(neighbour);
    weights.set(factor);
    neighbour = more;
    factor = weights;
  }

  return function kick({ x, y, vx, vy }, dt) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected a finite non-negative time step');
    if (x.length !== count || y.length !== count || vx.length !== count || vy.length !== count) {
      throw new RangeError('Expected one position and velocity per particle');
    }
    if (count < 2 || dt === 0) return;
    let left = x[0], bottom = y[0];
    for (let i = 1; i < count; i++) {
      left = Math.min(left, x[i]);
      bottom = Math.min(bottom, y[i]);
    }
    head.fill(-1);
    let pairs = 0;
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) ||
          !Number.isFinite(vx[i]) || !Number.isFinite(vy[i])) {
        throw new RangeError('Particle components must be finite');
      }
      const col = Math.min(side, Math.floor((x[i] - left) / radius));
      const row = Math.min(side, Math.floor((y[i] - bottom) / radius));
      const k = (row + 1) * stride + col + 1;
      // Inserting after the search counts each pair once. Cache the kernel
      // gradient for use once all neighbours have contributed to density.
      let sum = 1;
      for (let centre = k - stride; centre <= k + stride; centre += stride) {
        for (let bin = centre - 1; bin <= centre + 1; bin++) {
          for (let j = head[bin]; j >= 0; j = next[j]) {
            const dx = x[i] - x[j], dy = y[i] - y[j];
            const r2 = dx * dx + dy * dy;
            if (r2 >= radius2) continue;
            const q = Math.sqrt(r2) / radius;
            const t = 1 - q;
            const cube = t * t * t;
            const w = cube * t * (1 + 4 * q);
            sum += w;
            density[j] += w;
            if (pairs === neighbour.length) grow();
            neighbour[pairs] = j;
            // −W′(r)/r = 20(1−q)³/(2h)², including its finite limit at zero.
            factor[pairs++] = dt * gradient * cube;
          }
        }
      }
      ends[i] = pairs;
      density[i] = sum;
      next[i] = head[k];
      head[k] = i;
    }
    let pair = 0;
    for (let i = 0; i < count; i++) {
      // P / ρ², with P = c² max(ρ − ρ₀, 0) to avoid surface suction.
      const rho = density[i];
      pressure[i] = sound * sound * Math.max(0, rho - rest) / (rho * rho);
      let ux = 0, uy = 0;
      for (; pair < ends[i]; pair++) {
        const j = neighbour[pair];
        const dx = x[i] - x[j], dy = y[i] - y[j];
        // Monaghan viscosity acts only on approaching pairs. Both impulses
        // use the same pre-kick velocities and lie along the separation.
        const radial = (vx[i] - vx[j]) * dx + (vy[i] - vy[j]) * dy;
        const drag = radial < 0
          ? -viscosity * radial / ((dx * dx + dy * dy + softening) * (rho + density[j])) : 0;
        const scale = factor[pair] * (pressure[i] + pressure[j] + drag);
        ux += scale * dx;
        uy += scale * dy;
        dvx[j] -= scale * dx;
        dvy[j] -= scale * dy;
      }
      dvx[i] = ux;
      dvy[i] = uy;
    }
    for (let i = 0; i < count; i++) {
      vx[i] += dvx[i];
      vy[i] += dvy[i];
    }
  };
}
