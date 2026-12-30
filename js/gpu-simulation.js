// Serialise access to a stateful solver. A failed submission can leave only
// part of a batch applied, so require a new instance after such an error.
export function gpuSimulation(ctx, advance, snapshot) {
  let ticks = 0, busy = false, closed = false;
  async function run(operation) {
    if (closed) throw new Error('GPU simulation has been destroyed');
    if (busy) throw new Error('Await the previous GPU operation');
    busy = true;
    try {
      return await operation();
    } catch (error) {
      closed = true;
      throw error;
    } finally {
      busy = false;
    }
  }
  async function step(count = 1) {
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(ticks + count)) {
      throw new RangeError('Expected a non-negative, safe number of ticks');
    }
    return run(async () => {
      if (count) await advance(count, ticks);
      ticks += count;
    });
  }
  function destroy() {
    if (busy) throw new Error('Await the current operation before destroying the simulation');
    closed = true;
    ctx.destroy();
  }
  return { step, snapshot: () => run(() => snapshot(ticks)), destroy };
}
