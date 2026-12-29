// World coordinates in metres and seconds. With equal particle masses the
// mass and kernel normalisation cancel. Work directly with density sums.
export const sound = 6; // m/s

const weight = q => (1 - q) ** 4 * (1 + 4 * q);
// Wendland C² on a square or cubic lattice.
const square = 1 + 4 * (weight(0.5) + weight(Math.SQRT1_2));
const cube = 1 + 6 * weight(0.5) + 12 * weight(Math.SQRT1_2) + 8 * weight(Math.sqrt(3) / 2);

// Specialisations used by the two bottle solvers. Preserve their order of
// summation as well as the WebAssembly comparison for the 3D case.
export function createFluid3D(count, spacing, method) {
  if (count > 2048 || (method !== 'sph' && method !== 'pbf')) throw new RangeError('Invalid bottle fluid');
  return particleKernel(count, spacing, { dimensions: 3, method, side: 16 }).kick;
}

export function createFluid(count, spacing, width, height) {
  if (![width, height].every(x => Number.isFinite(x) && x > 0)) throw new RangeError('Invalid bottle');
  const side = Math.min(Math.ceil(Math.hypot(width, height) / (2*spacing)), Math.ceil(2*Math.sqrt(count)));
  const kernel = particleKernel(count, spacing, { dimensions: 2, method: 'sph', side });
  const z = new Float64Array(count), vz = z.slice();
  return (p, dt) => kernel.kick({ ...p, z, vz }, dt);
}

export function particleKernel(count, h, { dimensions, method, box, soundSpeed: sound = 6,
  artificialViscosity: alpha = 0.25, kinematicViscosity = 0, surfaceTension = 0, density: rho0 = 1000,
  side = Math.ceil(2 * count ** (1 / dimensions)) }) {
  if (!Number.isInteger(count) || count < 0 || count > 65535 ||
      !(Number.isFinite(h) && h > 0)) throw new RangeError('Invalid particle count or spacing');
  const planar = dimensions === 2;
  const rest = planar ? square : cube;
  const project = method !== 'sph';
  // Match a planar cleavage energy of 2σ and the Laplacian of the
  // shear field (y²,0,0) at the centre of a regular lattice.
  const bonds = weight(0.5) + (planar ? 2 : 4) * weight(Math.SQRT1_2) +
    (planar ? 0 : 4 * weight(Math.sqrt(3)/2));
  const cohesion = 2 * surfaceTension / (rho0*h*bonds);
  const shear = 2 * kinematicViscosity / (10 * (1-Math.SQRT1_2) ** 3 +
    (planar ? 0 : 40/3 * (1-Math.sqrt(3)/2) ** 3));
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
  const stride = side + 3, layer = planar ? 0 : stride * stride;
  const head = new Int32Array(planar ? stride * stride : layer * stride);
  const next = new Int32Array(count);
  const ends = new Int32Array(count);
  let neighbour = new Uint16Array((planar ? 12 : 24) * count);
  let factor = new Float64Array(neighbour.length);
  const values = () => new Float64Array(count);
  const density = values(), pressure = values();
  const ux = values(), uy = values(), uz = values();
  const lambda = project && values(), norm = project && values(), predicted = project && values();

  // A cubic lattice gives 13 pairs per particle. Only unusually dense
  // clusters require more space. Reuse the enlarged buffers thereafter.
  function grow() {
    if (neighbour.length >= 2 ** 23) throw new RangeError('Too many particle pairs');
    const ids = new Uint16Array(neighbour.length * 2);
    const weights = new Float64Array(ids.length);
    ids.set(neighbour);
    weights.set(factor);
    neighbour = ids;
    factor = weights;
  }

  function search(p, scale) {
    const { x, y, z, vx, vy, vz } = p;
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
      const k = (plane + 1) * layer + (row + 1) * stride + col + 1;
      let sum = 1;
      for (let slab = k - layer; slab <= k + layer; slab += (layer || 1)) {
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
    if (box) box.fill(p, density);
  }

  function impulses({ x, y, z, vx, vy, vz }, dragScale, dt) {
    const strength = project ? dt : 1;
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
        const distance2 = dx*dx + dy*dy + dz*dz;
        const physical = shear && distance2 ? -shear * radial / distance2 : 0;
        const s = factor[pair] * (pressure[i] + pressure[j] + drag + strength * (physical - cohesion));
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
      if (box && !project) {
        const value = dt * pressure[i];
        ux[i] += value * box.bx[i];
        uy[i] += value * box.by[i];
        uz[i] += value * box.bz[i];
        box.react(i, value);
      }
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
    if (box) { ux.set(box.bx); uy.set(box.by); uz.set(box.bz); }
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
        if (box) predicted[i] -= dt * (box.bx[i]*vx[i] + box.by[i]*vy[i] + box.bz[i]*vz[i]);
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
        if (box) {
          vx[i] += box.bx[i]*pressure[i];
          vy[i] += box.by[i]*pressure[i];
          vz[i] += box.bz[i]*pressure[i];
          box.react(i, pressure[i]);
        }
      }
    }
  }

  function kick(p, dt) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected a finite non-negative time step');
    if (p.x.length !== count || p.y.length !== count || p.z.length !== count ||
        p.vx.length !== count || p.vy.length !== count || p.vz.length !== count) {
      throw new RangeError('Expected one position and velocity per particle');
    }
    if (count === 0) return;
    search(p, project ? gradient : dt * gradient);
    if (count === 1 || dt === 0) return;
    // Limit the explicit viscosity impulse when PBF uses larger time steps.
    impulses(p, project ? viscosity * Math.min(dt, 0.25 * h / sound) : viscosity, dt);
    if (method === 'pbf') constrain(p, dt);
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(p.vx[i]) || !Number.isFinite(p.vy[i]) || !Number.isFinite(p.vz[i])) {
        throw new RangeError('Fluid velocity is outside the supported range');
      }
    }
  }
  // Accumulate dρ/dt in the same units as the Wendland sum. Ordered
  // pair sums ensure the derivative agrees with the density estimate.
  function rates({ x, y, z, vx, vy, vz }, out) {
    out.fill(0);
    let k = 0;
    for (let i = 0; i < count; i++) {
      for (; k < ends[i]; k++) {
        const j = neighbour[k];
        const change = factor[k] * ((x[i]-x[j])*(vx[i]-vx[j]) +
          (y[i]-y[j])*(vy[i]-vy[j]) + (z[i]-z[j])*(vz[i]-vz[j]));
        out[i] -= change;
        out[j] -= change;
      }
      if (box) out[i] -= box.bx[i]*vx[i] + box.by[i]*vy[i] + box.bz[i]*vz[i];
    }
  }

  function measure(p) {
    search(p, gradient);
    const rate = values(), densities = values();
    rates(p, rate);
    let maxCompression = 0, maxCompressionRate = 0;
    for (let i = 0; i < count; i++) {
      rate[i] /= rest;
      densities[i] = rho0 * density[i] / rest;
      if (!Number.isFinite(rate[i]) || !Number.isFinite(densities[i])) {
        throw new RangeError('Unrepresentable density or rate');
      }
      maxCompression = Math.max(maxCompression, density[i] / rest - 1);
      if (density[i] >= 0.98 * rest) maxCompressionRate = Math.max(maxCompressionRate, rate[i]);
    }
    return { densities, compressionRate: rate, maxCompression, maxCompressionRate };
  }

  // DFSPH uses two solves on the density Jacobian. Assemble both directions
  // of each pair for projected successive over-relaxation. The multiplier
  // is non-negative so a free surface can expand without tensile instability.
  const offset = method === 'dfsph' && new Int32Array(count + 1);
  const cursor = method === 'dfsph' && new Int32Array(count);
  let adjacent = new Uint16Array(0), gx, gy, gz;
  function rows({ x, y, z }) {
    const size = 2 * ends[count-1];
    if (size > adjacent.length) {
      adjacent = new Uint16Array(size + count);
      gx = new Float64Array(adjacent.length);
      gy = new Float64Array(adjacent.length);
      gz = new Float64Array(adjacent.length);
    }
    offset.fill(0);
    let k = 0;
    for (let i = 0; i < count; i++) {
      offset[i+1] += ends[i] - k;
      for (; k < ends[i]; k++) offset[neighbour[k]+1]++;
    }
    for (let i = 0; i < count; i++) {
      offset[i+1] += offset[i];
      cursor[i] = offset[i];
    }
    k = 0;
    for (let i = 0; i < count; i++) {
      for (; k < ends[i]; k++) {
        const j = neighbour[k], a = cursor[i]++, b = cursor[j]++;
        adjacent[a] = j;
        adjacent[b] = i;
        gx[a] = factor[k] * (x[i]-x[j]);
        gy[a] = factor[k] * (y[i]-y[j]);
        gz[a] = factor[k] * (z[i]-z[j]);
        gx[b] = -gx[a];
        gy[b] = -gy[a];
        gz[b] = -gz[a];
      }
    }
    for (let i = 0; i < count; i++) {
      let a = 0, b = 0, c = 0, sum = 0;
      for (let j = offset[i]; j < offset[i+1]; j++) {
        a += gx[j];
        b += gy[j];
        c += gz[j];
        sum += gx[j] ** 2 + gy[j] ** 2 + gz[j] ** 2;
      }
      if (box) { a += box.bx[i]; b += box.by[i]; c += box.bz[i]; }
      ux[i] = a; uy[i] = b; uz[i] = c;
      norm[i] = sum + a*a + b*b + c*c;
    }
  }

  // dt > 0 corrects predicted density before drift. dt = 0 corrects
  // compressive divergence on supported particles at the new positions.
  function solve(p, dt, walls, tolerance, maxIterations) {
    const { vx, vy, vz } = p;
    if (!dt) search(p, gradient);
    rows(p);
    lambda.fill(0);
    const limit = tolerance * rest / (dt || 1);
    for (let i = 0; i < count; i++) {
      // Bound the correction of existing overlap for a tiny final step.
      const delta = density[i] - rest;
      pressure[i] = dt ? delta / (delta > 0 ? Math.max(dt, 0.25*h/sound) : dt) : 0;
      if (!dt && density[i] < 0.98 * rest) norm[i] = 0;
    }
    walls();
    for (let pass = 0; pass <= maxIterations; pass++) {
      rates(p, predicted);
      let error = 0;
      for (let i = 0; i < count; i++) {
        if (!norm[i]) continue;
        const violation = pressure[i] + predicted[i];
        error = Math.max(error, lambda[i] > 0 ? Math.abs(violation) : violation);
      }
      if (error <= limit || pass === maxIterations) {
        return { passes: pass, residual: error * (dt || 1) / rest };
      }
      // Two ordinary sweeps settle isolated contacts and the active set.
      // Relax subsequent sweeps in a fixed order to speed up propagation
      // through the liquid. See the tank checks in docs/particle-fluid.md.
      const omega = pass < 2 ? 1 : 1.6;
      for (let i = 0; i < count; i++) {
        if (!norm[i]) continue;
        let r = pressure[i] - ux[i]*vx[i] - uy[i]*vy[i] - uz[i]*vz[i];
        for (let k = offset[i]; k < offset[i+1]; k++) {
          const j = adjacent[k];
          r += gx[k]*vx[j] + gy[k]*vy[j] + gz[k]*vz[j];
        }
        const next = Math.max(0, lambda[i] + omega * r / norm[i]);
        const change = next - lambda[i];
        if (change === 0) continue;
        lambda[i] = next;
        if (box) box.react(i, change);
        vx[i] += change * ux[i];
        vy[i] += change * uy[i];
        vz[i] += change * uz[i];
        for (let k = offset[i]; k < offset[i+1]; k++) {
          const j = adjacent[k];
          vx[j] -= change * gx[k];
          vy[j] -= change * gy[k];
          vz[j] -= change * gz[k];
        }
      }
      walls();
    }
  }

  return { kick, measure, solve };
}
