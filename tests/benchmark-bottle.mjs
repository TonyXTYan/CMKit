// Optional throughput measurement. Timing varies with the host and never gates npm test.
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createBottleFlip } from '@tonyxtyan/cmkit/bottle';

const args = process.argv.slice(2);
const [columns = 9, fill = 0.35, trials = 3] = args.map(Number);
if (args.length > 3 || args.some(s => !s.trim()) ||
    !Number.isSafeInteger(columns) || columns < 4 || columns > 24 || !(fill >= 0 && fill <= 1) ||
    !Number.isSafeInteger(trials) || trials < 1) {
  console.error('Usage: node tests/benchmark-bottle.mjs [columns] [fill] [trials]');
  process.exit(1);
}

const hz = 60, frames = 2 * hz, budget = 1000 / hz;
const times = [];
let particles;
// Trial zero warms the same code path, including copying the state for a consumer.
for (let trial = 0; trial <= trials; trial++) {
  const bottle = createBottleFlip({ columns, fill });
  for (let frame = 1; frame <= frames; frame++) {
    const start = performance.now();
    bottle.step();
    const state = bottle.snapshot();
    const ms = performance.now() - start;

    if (!(Math.abs(state.time - frame / hz) < 1e-9) || !Number.isFinite(state.body.angle)) {
      throw new Error(`Invalid state at trial ${trial}, frame ${frame}`);
    }
    particles = state.particles.x.length;
    if (trial) times.push(ms);
  }
}

times.sort((a, b) => a - b);
const n = times.length;
const percentile = p => times[Math.ceil(p * n / 100) - 1]; // nearest rank
const mean = times.reduce((sum, ms) => sum + ms, 0) / n;
const late = times.filter(ms => ms > budget).length;
console.log(`Node ${process.version} on ${process.platform} ${process.arch}, ${cpus()[0]?.model ?? 'unknown CPU'}`);
console.log(`${columns} columns, fill ${fill}, ${particles} particles, 1 warm-up then ${trials} × ${frames} frames`);
console.log('Step and snapshot only. Initialisation and rendering excluded.');
console.log(`Milliseconds per frame, mean ${mean.toFixed(3)}, p50 ${percentile(50).toFixed(3)}, ` +
  `p95 ${percentile(95).toFixed(3)}, p99 ${percentile(99).toFixed(3)}, max ${times.at(-1).toFixed(3)}`);
console.log(`Mean throughput ${(1000 / mean).toFixed(1)} frames/s, ${late}/${n} frames over ` +
  `the ${hz} Hz budget of ${budget.toFixed(3)} ms`);
