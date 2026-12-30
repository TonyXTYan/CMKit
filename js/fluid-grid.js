// Cell-centred pressure, velocities on faces (MAC). All fields are row-major,
// x fastest. On periodic seams the final face is a copy of face zero.
import { finite, positive, integer } from './fluid-values.js';

export function grid2D({ nx, ny, width = 1, height = 1, periodic = [false, false] }, minRows = 3) {
  const n = integer(nx, 3) * integer(ny, minRows);
  if (n > 2 ** 22 || !Array.isArray(periodic) || periodic.length !== 2 ||
      typeof periodic[0] !== 'boolean' || typeof periodic[1] !== 'boolean') {
    throw new RangeError('Invalid grid size or periodicity');
  }
  const [px, py] = periodic;
  const dx = positive(positive(width) / nx), dy = positive(positive(height) / ny);
  positive(1 / (dx * dx));
  positive(1 / (dy * dy));
  // The stencils use at most one index outside the domain.
  const cell = (i, j) => {
    if (i < 0 || i >= nx) {
      if (!px) return -1;
      i = i < 0 ? nx - 1 : 0;
    }
    if (j < 0 || j >= ny) {
      if (!py) return -1;
      j = j < 0 ? ny - 1 : 0;
    }
    return i + nx*j;
  };
  return { nx, ny, n, dx, dy, px, py, cell, nu: n + ny, nv: n + nx };
}

export function field2D({ n, nu, nv }) {
  return { u: new Float64Array(nu), v: new Float64Array(nv), dye: new Float64Array(n) };
}

// On unobstructed rectangles with closed y ends the Neumann pressure
// matrix separates. Diagonalise x in a real orthonormal Fourier or cosine
// basis, then factor the independent tridiagonal y problems once. The zero
// mode has one free constant. Pin its first value and centre the solution
// after the inverse transform. Dense transforms suit modest row lengths.
function rectangleSolver({ nx, ny, n, px }, xx, yy) {
  const basis = new Float64Array(nx*nx);
  const inverse = new Float64Array(n), work = new Float64Array(n);
  for (let k = 0; k < nx; k++) {
    const frequency = px ? 2*Math.PI*Math.min(k, nx-k)/nx : Math.PI*k/nx;
    const scale = Math.sqrt((k === 0 || (px && 2*k === nx) ? 1 : 2) / nx);
    const lambda = 4 * xx * Math.sin(frequency/2) ** 2;
    for (let i = 0; i < nx; i++) {
      const phase = frequency * (px ? i : i+0.5);
      basis[k*nx+i] = scale * (px && 2*k > nx ? Math.sin(phase) : Math.cos(phase));
    }
    let previous = 0;
    for (let j = 0; j < ny; j++) {
      const diagonal = lambda + (j === 0 || j === ny-1 ? yy : 2*yy);
      previous = (k === 0 && j === 0) ? 0 : positive(1 / (diagonal - yy*yy*previous));
      inverse[j*nx+k] = previous;
    }
  }
  return (rhs, phi) => {
    for (let j = 0; j < n; j += nx) {
      for (let k = 0; k < nx; k++) {
        let sum = j === 0 ? 0 : yy * work[j-nx+k];
        for (let i = 0; i < nx; i++) sum += basis[k*nx+i] * rhs[j+i];
        work[j+k] = sum * inverse[j+k];
      }
    }
    for (let j = n-nx; j >= 0; j -= nx) {
      for (let k = 0; k < nx; k++) {
        if (j+nx < n) work[j+k] += yy * inverse[j+k] * work[j+nx+k];
        const value = work[j+k];
        for (let i = 0; i < nx; i++) phi[j+i] += basis[k*nx+i] * value;
      }
    }
  };
}

// For each fluid cell store its four neighbours. A solid neighbour has the
// same pressure (zero normal gradient). Every interior face belongs to the
// cell on its positive side. Its two cells then use exactly opposite fluxes.
export function projection2D(grid, fluid, tolerance, maxIterations, { allowDirect = true, freeSurface = false } = {}) {
  const { nx, ny, n, nu, nv, dx, dy, px, py, cell } = grid;
  const ax = 1 / dx, ay = 1 / dy;
  const xx = ax*ax, yy = ay*ay;
  const array = () => new Float64Array(n);
  const indices = () => new Int32Array(n);
  const ids = indices(), west = indices(), east = indices(), south = indices(), north = indices();
  const face = indices(), inverse = array();
  const openU = new Uint8Array(nu), openV = new Uint8Array(nv);
  const phi = array(), residual = array(), direction = array(), product = array();
  let count = 0;
  positive(tolerance);
  integer(maxIterations);
  for (let k = 0; k < n; k++) {
    if (!fluid[k]) continue;
    ids[count++] = k;
    const i = k % nx, j = (k-i) / nx;
    face[k] = k + j;
    const l = cell(i-1, j), r = cell(i+1, j), b = cell(i, j-1), t = cell(i, j+1);
    // In a marker domain an empty cell means air at zero pressure.
    // It contributes to the diagonal, with zero potential and search
    // direction. The outside of the rectangular tank is always solid.
    west[k] = fluid[l] || (freeSurface && l >= 0) ? l : k;
    east[k] = fluid[r] || (freeSurface && r >= 0) ? r : k;
    south[k] = fluid[b] || (freeSurface && b >= 0) ? b : k;
    north[k] = fluid[t] || (freeSurface && t >= 0) ? t : k;
    if (west[k] !== k) openU[face[k]] = 1;
    if (south[k] !== k) openV[k] = 1;
    if (!fluid[east[k]]) openU[face[k]+1-(i === nx-1 ? nx : 0)] = 1;
    if (!fluid[north[k]]) openV[k+nx-(j === ny-1 ? n : 0)] = 1;
    const diagonal = xx * ((west[k] !== k) + (east[k] !== k)) +
                     yy * ((south[k] !== k) + (north[k] !== k));
    if (diagonal > 0) inverse[k] = 1 / diagonal;
  }
  if (!count) throw new RangeError('The grid contains no fluid');
  const direct = allowDirect && !py && nx <= 128 && count === n && Math.max(dx/dy, dy/dx) <= 100
    ? rectangleSolver(grid, xx, yy) : null;
  if (px) for (let f = 0; f < nu; f += nx+1) openU[f+nx] = openU[f];
  if (py) openV.copyWithin(n, 0, nx);

  function seams({ u, v }) {
    if (px) for (let f = 0; f < nu; f += nx+1) u[f+nx] = u[f];
    if (py) v.copyWithin(n, 0, nx);
  }

  function divergence(u, v, k) {
    return (u[face[k]+1] - u[face[k]]) * ax + (v[k+nx] - v[k]) * ay;
  }

  function maxDivergence({ u, v }) {
    let error = 0;
    for (let m = 0; m < count; m++) error = Math.max(error, Math.abs(divergence(u, v, ids[m])));
    return finite(error);
  }

  // Solve −Δφ = −div u* by diagonally preconditioned conjugate gradients.
  // Zero initial potential. Each sealed component has compatible right-hand
  // side by telescoping face fluxes. Only pressure differences enter velocity.
  function project(state) {
    const { u, v } = state;
    seams(state);
    phi.fill(0);
    let rr = 0, error = 0, iterations = 0;
    for (let m = 0; m < count; m++) {
      const k = ids[m], r = -divergence(u, v, k);
      residual[k] = r;
      direction[k] = inverse[k] * r;
      rr += r * direction[k];
      error = Math.max(error, Math.abs(r));
    }
    if (direct && error > tolerance) {
      direct(residual, phi);
      iterations = 1;
    }
    while (!direct && error > tolerance) {
      if (++iterations > maxIterations) throw new RangeError('Pressure projection did not converge');
      let denominator = 0;
      for (let m = 0; m < count; m++) {
        const k = ids[m], p = direction[k];
        const a = xx * (2*p - direction[west[k]] - direction[east[k]]) +
                  yy * (2*p - direction[south[k]] - direction[north[k]]);
        product[k] = a;
        denominator += a*p;
      }
      const alpha = finite(rr / positive(denominator));
      let next = 0;
      error = 0;
      for (let m = 0; m < count; m++) {
        const k = ids[m];
        phi[k] += alpha * direction[k];
        const r = residual[k] -= alpha * product[k];
        error = Math.max(error, Math.abs(r));
        next += r*r * inverse[k];
      }
      if (error <= tolerance) break;
      const beta = finite(next / rr);
      for (let m = 0; m < count; m++) {
        const k = ids[m];
        direction[k] = inverse[k] * residual[k] + beta * direction[k];
      }
      rr = next;
    }
    let mean = 0;
    for (let m = 0; m < count; m++) {
      const k = ids[m];
      u[face[k]] -= ax * (phi[k] - phi[west[k]]);
      v[k] -= ay * (phi[k] - phi[south[k]]);
      // An air cell has no row to perform the correction on its lower faces.
      if (!fluid[east[k]]) u[face[k]+1-(k%nx === nx-1 ? nx : 0)] += ax*phi[k];
      if (!fluid[north[k]]) v[k+nx-(k >= n-nx ? n : 0)] += ay*phi[k];
      mean += phi[k];
    }
    if (!freeSurface || count === n) {
      mean /= count;
      for (let m = 0; m < count; m++) phi[ids[m]] -= mean;
    }
    seams(state);
    // Check the actual corrected velocities as well as the recursive residual.
    if (maxDivergence(state) > 2*tolerance) throw new RangeError('Unresolved grid divergence');
    return iterations;
  }

  return { project, maxDivergence, openU, openV, seams, phi, cells: ids.subarray(0, count),
    west, east, south, north, face };
}
