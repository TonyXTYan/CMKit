// World coordinates in metres and seconds. With equal particle masses the
// mass and kernel normalisation cancel. Work directly with density sums.
export const sound = 6; // m/s
const alpha = 0.25;
const weight = q => (1 - q) ** 4 * (1 + 4 * q);
// Wendland C² on a cubic lattice: self, six faces, twelve edges, eight corners.
const rest = 1 + 6 * weight(0.5) + 12 * weight(Math.SQRT1_2) + 8 * weight(Math.sqrt(3) / 2);

/** Build a velocity kick for equal masses. Positions and wall impulses belong to the caller. */
export function createFluid3D(count, spacing, method) {
  if (!Number.isSafeInteger(count) || count < 0 || count > 2048 ||
      !(Number.isFinite(spacing) && spacing > 0) || (method !== 'sph' && method !== 'pbf')) {
    throw new RangeError('Expected 0 to 2048 particles, positive spacing and sph or pbf');
  }
  const project = method === 'pbf';
  const h = spacing;
  const radius = 2 * h;
  const radius2 = radius * radius;
  const gradient = 20 / radius2;
  const softening = 0.01 * h * h;
  const viscosity = 2 * alpha * sound * h;
  if (!(gradient > 0 && Number.isFinite(gradient) && softening > 0)) {
    throw new RangeError('Particle spacing is outside the supported range');
  }

  // A one-cell halo avoids bounds checks in the 27-bin search. Clamping
  // merges distant cells without dropping pairs if the water spans more bins.
  const side = 16, stride = side + 3, layer = stride * stride;
  const head = new Int32Array(layer * stride);
  const next = new Int32Array(count);
  const ends = new Int32Array(count);
  let neighbour = new Uint16Array(24 * count);
  let factor = new Float64Array(neighbour.length);
  const values = () => new Float64Array(count);
  const density = values(), pressure = values();
  const ux = values(), uy = values(), uz = values();
  const lambda = project && values(), norm = project && values(), predicted = project && values();

  // A cubic lattice gives 13 pairs per particle. Only unusually dense
  // clusters require more space. Reuse the enlarged buffers thereafter.
  function grow() {
    const ids = new Uint16Array(neighbour.length * 2);
    const weights = new Float64Array(ids.length);
    ids.set(neighbour);
    weights.set(factor);
    neighbour = ids;
    factor = weights;
  }

  function search({ x, y, z, vx, vy, vz }, scale) {
    let left = x[0], bottom = y[0], back = z[0];
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) || !Number.isFinite(z[i]) ||
          !Number.isFinite(vx[i]) || !Number.isFinite(vy[i]) || !Number.isFinite(vz[i])) {
        throw new RangeError('Expected finite particle components');
      }
      left = Math.min(left, x[i]);
      bottom = Math.min(bottom, y[i]);
      back = Math.min(back, z[i]);
    }
    head.fill(-1);
    let pairs = 0;
    for (let i = 0; i < count; i++) {
      const col = Math.min(side, Math.floor((x[i] - left) / radius));
      const row = Math.min(side, Math.floor((y[i] - bottom) / radius));
      const plane = Math.min(side, Math.floor((z[i] - back) / radius));
      const k = ((plane + 1) * stride + row + 1) * stride + col + 1;
      let sum = 1;
      for (let slab = k - layer; slab <= k + layer; slab += layer) {
        for (let line = slab - stride; line <= slab + stride; line += stride) {
          for (let bin = line - 1; bin <= line + 1; bin++) {
            for (let j = head[bin]; j >= 0; j = next[j]) {
              const dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
              const r2 = dx * dx + dy * dy + dz * dz;
              if (r2 >= radius2) continue;
              const q = Math.sqrt(r2) / radius;
              const t = 1 - q;
              const cube = t * t * t;
              const w = cube * t * (1 + 4 * q);
              sum += w;
              density[j] += w;
              if (pairs === neighbour.length) grow();
              neighbour[pairs] = j;
              // −W′(r)/r = 20(1−q)³/(2h)². Fold dt into this for SPH only.
              factor[pairs++] = scale * cube;
            }
          }
        }
      }
      // Insert only after searching, so j < i throughout the pair cache.
      ends[i] = pairs;
      density[i] = sum;
      next[i] = head[k];
      head[k] = i;
    }
  }

  function impulses({ x, y, z, vx, vy, vz }, dragScale) {
    let pair = 0;
    for (let i = 0; i < count; i++) {
      const rho = density[i];
      // SPH uses P/ρ² with zero pressure below rest. PBF solves pressure later.
      pressure[i] = project ? 0 : sound * sound * Math.max(0, rho - rest) / (rho * rho);
      let u = 0, v = 0, w = 0;
      for (; pair < ends[i]; pair++) {
        const j = neighbour[pair];
        const dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
        // Monaghan viscosity acts only on closing pairs.
        const radial = (vx[i] - vx[j]) * dx + (vy[i] - vy[j]) * dy + (vz[i] - vz[j]) * dz;
        const drag = radial < 0
          ? -dragScale * radial / ((dx * dx + dy * dy + dz * dz + softening) * (rho + density[j])) : 0;
        const s = factor[pair] * (pressure[i] + pressure[j] + drag);
        u += s * dx;
        v += s * dy;
        w += s * dz;
        ux[j] -= s * dx;
        uy[j] -= s * dy;
        uz[j] -= s * dz;
      }
      ux[i] = u;
      uy[i] = v;
      uz[i] = w;
    }
    for (let i = 0; i < count; i++) {
      vx[i] += ux[i];
      vy[i] += uy[i];
      vz[i] += uz[i];
    }
  }

  // Linearised position-based fluids. At predicted positions x + dt v,
  // density is ρ + dt Gv to first order, G the current density Jacobian.
  // Freeze G during the projection so each velocity correction is central
  // at the current positions, conserving angular as well as linear momentum.
  function constrain({ x, y, z, vx, vy, vz }, dt) {
    const compliance = (rest / sound) ** 2;
    ux.fill(0);
    uy.fill(0);
    uz.fill(0);
    norm.fill(0);
    lambda.fill(0);
    for (let iteration = 0; iteration < 2; iteration++) {
      predicted.set(density);
      let pair = 0;
      for (let i = 0; i < count; i++) {
        for (; pair < ends[i]; pair++) {
          const j = neighbour[pair], g = factor[pair];
          const a = g * (x[i] - x[j]), b = g * (y[i] - y[j]), c = g * (z[i] - z[j]);
          const change = dt * ((vx[i] - vx[j]) * a + (vy[i] - vy[j]) * b + (vz[i] - vz[j]) * c);
          predicted[i] -= change;
          predicted[j] -= change;
          if (iteration === 0) {
            // Diagonal of G Gᵀ: neighbour gradients plus the squared sum
            // of gradients for the central particle.
            const square = a * a + b * b + c * c;
            norm[i] += square;
            norm[j] += square;
            ux[i] += a;
            uy[i] += b;
            uz[i] += c;
            ux[j] -= a;
            uy[j] -= b;
            uz[j] -= c;
          }
        }
      }
      for (let i = 0; i < count; i++) {
        if (iteration === 0) norm[i] += ux[i] ** 2 + uy[i] ** 2 + uz[i] ** 2;
        // Relaxed Jacobi for the one-sided density bound. Compliance
        // regularises sparse regions and very short final substeps.
        const error = predicted[i] - rest - compliance * lambda[i];
        const update = 0.35 * error / (dt * dt * norm[i] + compliance);
        const next = Math.max(0, lambda[i] + update);
        pressure[i] = dt * (next - lambda[i]);
        lambda[i] = next;
      }
      pair = 0;
      for (let i = 0; i < count; i++) {
        for (; pair < ends[i]; pair++) {
          const j = neighbour[pair];
          const s = factor[pair] * (pressure[i] + pressure[j]);
          const a = s * (x[i] - x[j]), b = s * (y[i] - y[j]), c = s * (z[i] - z[j]);
          vx[i] += a;
          vy[i] += b;
          vz[i] += c;
          vx[j] -= a;
          vy[j] -= b;
          vz[j] -= c;
        }
      }
    }
  }

  return function kick(p, dt) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected a finite non-negative time step');
    if (p.x.length !== count || p.y.length !== count || p.z.length !== count ||
        p.vx.length !== count || p.vy.length !== count || p.vz.length !== count) {
      throw new RangeError('Expected one position and velocity per particle');
    }
    if (count === 0) return;
    search(p, project ? gradient : dt * gradient);
    if (count === 1 || dt === 0) return;
    // Limit the explicit viscosity impulse when PBF uses larger time steps.
    impulses(p, project ? viscosity * Math.min(dt, 0.25 * h / sound) : viscosity);
    if (project) constrain(p, dt);
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(p.vx[i]) || !Number.isFinite(p.vy[i]) || !Number.isFinite(p.vz[i])) {
        throw new RangeError('Fluid velocity is outside the supported range');
      }
    }
  };
}
