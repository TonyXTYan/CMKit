// Optional WebAssembly SPH and PBF kernels. The caller compiles tests/bottle3d-fluid.c
// and supplies the resulting WebAssembly.Module. No loading or I/O in the solver.
const fields = ['x', 'y', 'z', 'vx', 'vy', 'vz'];

/** Return a synchronous fluid factory with reusable scratch memory for up to 2048 particles. */
export function createWasmFluid3D(module) {
  const { memory, particles, kick } = new WebAssembly.Instance(module).exports;
  return function createFluid(count, spacing, method = 'sph') {
    if (!Number.isInteger(count) || count < 0 || count > 2048 ||
        !Number.isFinite(spacing) || spacing <= 0) {
      throw new RangeError('Invalid WebAssembly particle count or spacing');
    }
    if (method !== 'sph' && method !== 'pbf') throw new RangeError('Expected sph or pbf');
    const project = method === 'pbf';
    if (project && kick.length !== 4) throw new RangeError('This WebAssembly module lacks PBF support');
    const views = fields.map((_, i) =>
      new Float64Array(memory.buffer, particles.value + 8 * count * i, count));

    return function step(p, dt) {
      if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Invalid time step');
      for (let i = 0; i < fields.length; i++) {
        const values = p[fields[i]];
        if (!(values instanceof Float64Array) || values.length !== count) {
          throw new RangeError('Expected a Float64Array of the particle count for each field');
        }
        views[i].set(values);
      }
      if (!kick(count, spacing, dt, project)) throw new RangeError('Unrepresentable fluid data or result');
      p.vx.set(views[3]);
      p.vy.set(views[4]);
      p.vz.set(views[5]);
    };
  };
}
