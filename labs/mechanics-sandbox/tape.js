// The last seconds of the sandbox, to go back to. A mark is the whole world as it was, a few times each second, and the way between two marks is stepped again: the same
// steps from the same state go the same way. While a hand pulls, the way depends on the hand, so there the marks are closer and nothing is stepped again.
import { freeze, thaw } from './move.js';

export function tape(make, { every = 0.25, held = 0.05, long = 20 } = {}) {
  let marks = [], dirty = true, short = null;
  return {
    get from() { return marks[0]?.time ?? 0; }, get to() { return marks.at(-1)?.time ?? 0; }, get marks() { return marks.length; },
    /** The time that `at` should have reached when it ran out of milliseconds, or else null. */
    get short() { return short; },
    clear() { marks = []; dirty = true; },
    /** The marks, to put back later when the tape has been used for something else. */
    out() { return { marks: [...marks], dirty }; },
    put(it) { marks = [...it.marks]; dirty = it.dirty; },
    /** Something was changed by hand: what comes now doesn't follow from the last mark. */
    changed() { dirty = true; },
    /** Take a mark if it is time for one, before a step. `now` takes one whatever the time. */
    note(world, now = false) {
      const last = marks.at(-1), pulled = world.hands.length > 0;
      if (!now && !dirty && last && world.time - last.time < (pulled || last.pulled ? held : every) - 1e-9) return;
      marks = marks.filter(it => it.time < world.time - 1e-9);
      marks.push(Object.assign(freeze(world), { pulled }));
      dirty = false;
      while (marks.length > 2 && marks[1].time < world.time - long) marks.shift();
    },
    /** What came after a time is no more, once the world goes on from there. */
    cut(time) { marks = marks.filter(it => it.time <= time + 1e-9); dirty = true; },
    /** The world as it was at a time. `step` takes one step of it, for at most `most` milliseconds. */
    at(time, step, most = 30) {
      const mark = marks.findLast(it => it.time <= time + 1e-9) ?? marks[0], next = marks[marks.indexOf(mark) + 1];
      short = null;
      if (mark.pulled) return thaw(next && next.time - time < time - mark.time ? next : mark, make);
      const world = thaw(mark, make), begun = performance.now(), end = Math.min(time, (next?.time ?? Infinity) - world.dt);
      while (world.time + world.dt / 2 < end && performance.now() - begun < most) step(world);
      if (world.time + world.dt / 2 < end) short = end;
      return world;
    },
  };
}
