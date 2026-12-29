// Optional headless benchmark. Use the same module from Node or a browser tab.
import { createBottleFlip3D } from '../js/bottle3d.js';

const hz = 60, frames = 2 * hz;
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

async function idleDisplay() {
  const intervals = [];
  let previous = await nextFrame();
  const start = performance.now();
  for (let i = 0; i < hz; i++) {
    const now = await nextFrame();
    intervals.push(now - previous);
    previous = now;
  }
  const rate = 1000 * hz / (performance.now() - start);
  intervals.sort((a, b) => a - b);
  return { rate, period: intervals[Math.floor(hz / 2)] };
}

/** Measure step and snapshot, excluding setup, compilation and rendering. */
export async function benchmark({ columns = 7, fill = 0.35, trials = 2, wasm, report = console.log } = {}) {
  if (!Number.isSafeInteger(trials) || trials < 1) throw new RangeError('Expected a positive trial count');
  const display = typeof requestAnimationFrame === 'function' ? await idleDisplay() : null;
  const methods = [['JS SPH', { method: 'sph' }], ['JS PBF', { method: 'pbf' }]];
  if (wasm) methods.push(['C/Wasm SPH', { method: 'sph', wasm }], ['C/Wasm PBF', { method: 'pbf', wasm }]);
  for (const [name, options] of methods) {
    const times = [];
    let particles, elapsed = 0, missed = 0;
    // Trial zero warms the same two-second throw, including snapshot copies.
    for (let trial = 0; trial <= trials; trial++) {
      const sim = createBottleFlip3D({ columns, fill, ...options });
      let previous = display ? await nextFrame() : 0;
      const start = performance.now();
      for (let frame = 1; frame <= frames; frame++) {
        const begin = performance.now();
        sim.step();
        const state = sim.snapshot();
        const ms = performance.now() - begin;
        if (trial) times.push(ms);
        particles = state.particles.x.length;
        const { position, omega, orientation } = state.body;
        if (!(Math.abs(state.time - frame / hz) < 1e-9) || !position.every(Number.isFinite) ||
            !omega.every(Number.isFinite) || !orientation.every(Number.isFinite)) {
          throw new Error(`Invalid ${name} state at trial ${trial}, frame ${frame}`);
        }
        if (display) {
          // Include the wait after the last step. Estimate skipped refreshes
          // from RAF timestamps relative to the median idle display period.
          const now = await nextFrame();
          if (trial) missed += Math.max(0, Math.round((now - previous) / display.period) - 1);
          previous = now;
        }
      }
      if (trial) elapsed += performance.now() - start;
    }
    times.sort((a, b) => a - b);
    const n = times.length;
    const mean = times.reduce((sum, t) => sum + t, 0) / n;
    const percentile = p => times[Math.ceil(p * n / 100) - 1].toFixed(3);
    const late = times.filter(t => t > 1000 / hz).length;
    const scheduling = display
      ? `idle ${display.rate.toFixed(1)} Hz, RAF ${(1000 * n / elapsed).toFixed(1)} Hz, ~${missed} missed refreshes`
      : 'uncapped';
    report(`${name}, ${columns} columns, fill ${fill}, ${particles} particles, ${trials} × ${frames} frames | ` +
      `ms mean ${mean.toFixed(3)}, p50 ${percentile(50)}, p95 ${percentile(95)}, ` +
      `p99 ${percentile(99)}, max ${percentile(100)}, ${(1000 / mean).toFixed(1)} compute fps, ` +
      `${late}/${n} over 16.67 ms | ${scheduling}`);
  }
}

if (typeof process !== 'undefined' && process.versions?.node && process.argv[1]) {
  const { pathToFileURL } = await import('node:url');
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    if (args.length > 4 || args.some(s => !s.trim())) {
      throw new Error('Usage: node tests/benchmark-bottle3d.mjs [columns] [fill] [trials] [wasmPath]');
    }
    const [columns, fill, trials] = args.slice(0, 3).map(Number);
    let wasm;
    if (args[3]) {
      const { readFile } = await import('node:fs/promises');
      wasm = await WebAssembly.compile(await readFile(args[3]));
    }
    await benchmark({ columns, fill, trials, wasm });
  }
}
