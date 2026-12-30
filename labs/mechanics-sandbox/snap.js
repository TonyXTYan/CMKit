// Snapping to the grid of the sandbox. Plain sums on places in metres, so that the tests need no page.
const { abs, atan2, cos, hypot, max, PI, round, sin } = Math;

const DECADES = [0.01, 0.1, 1, 10, 100, 1000];
/** The distance of the lines of the grid at so many pixels to the metre: a power of ten, so that sizes can be read off. */
export const cellAt = scale => DECADES.find(it => it * scale > 34) ?? 1e4;
/** The distance of the places that things snap to: a tenth, a fifth or half of that, and at least 12 pixels. */
export function stepAt(scale) {
  const cell = cellAt(scale), parts = [10, 5, 2].find(n => cell * scale / n >= 12) ?? 1;
  return cell / parts;
}
// Rounded once more, so that 3 × 0.1 is 0.3 and links stay short.
const on = (v, step) => Number((round(v / step) * step).toPrecision(12)) + 0;
export const toGrid = ([x, y], step) => [on(x, step), on(y, step)];
/** The radius of a ball that was drawn from its middle to `to`: whole and half steps, so that its width is in whole ones. */
export const radiusOf = (from, to, step) => max(0.5, round(2 * hypot(to[0] - from[0], to[1] - from[1]) / step) / 2) * step;
/** The other corner of a box, on the grid and at least one step away both ways. */
export const cornerOf = (from, to, step) => toGrid(to, step).map((v, i) => abs(v - from[i]) > step / 2 ? v : on(from[i] + (to[i] < from[i] ? -step : step), step));
/** A direction in steps of 15°. */
export const turned = angle => round(angle / (PI / 12)) * PI / 12;
/** `to`, turned about `from` until the direction is one of those. */
export function turnedTo(from, to) {
  const angle = turned(atan2(to[1] - from[1], to[0] - from[0])), d = hypot(to[0] - from[0], to[1] - from[1]);
  return [from[0] + d * cos(angle), from[1] + d * sin(angle)];
}
/** Where a rope, spring, rod or pin takes hold when the pointer is at `at`: the middle of the thing there if it is near, or else the grid as
 *  long as that is still on the thing, or else just there. `centre` is null on open ground, and `holds` says whether a place is on the thing, or
 *  on every thing that a pin goes through. */
export function gripAt(at, step, near, centre = null, holds = () => true) {
  if (centre && hypot(at[0] - centre[0], at[1] - centre[1]) < near && holds(...centre)) return [...centre];
  const grid = toGrid(at, step);
  return holds(...grid) ? grid : at;
}
/** The corners of an outline on the grid, without those that fall together or lie on a straight line. */
export function outlineOn(points, step) {
  let list = points.map(p => toGrid(p, step));
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  for (let before = 0; before !== list.length;) {
    before = list.length;
    list = list.filter((p, i) => { const q = list[(i + 1) % list.length]; return p[0] !== q[0] || p[1] !== q[1]; });
    const i = list.findIndex((p, k) => abs(turn(list.at(k - 1), p, list[(k + 1) % list.length])) < 1e-6 * step * step);
    if (i >= 0) list.splice(i, 1);
  }
  return list.length > 2 ? list : [];
}
/** How far to move a thing so that it stands on the grid: a disc by its middle, anything else by the lower left corner of the box around it. */
export function nudgeOnto(body, step) {
  const disc = body.parts.length === 1 && body.parts[0].kind === 'disc', at = disc ? [body.x, body.y] : [body.x0, body.y0];
  return toGrid(at, step).map((v, i) => v - at[i]);
}
/** The size of what is being drawn, in words. */
export const sizeIn = (kind, from, to, step) => {
  const say = v => Number(v.toPrecision(3)).toString().replace('-', '−');
  if (kind === 'ball') return `radius ${say(radiusOf(from, to, step))} m`;
  if (kind === 'box' || kind === 'water') return `${say(abs(to[0] - from[0]))} × ${say(abs(to[1] - from[1]))} m`;
  if (kind === 'light') return `${say(round(atan2(to[1] - from[1], to[0] - from[0]) * 180 / PI))}°`;
  return `${say(hypot(to[0] - from[0], to[1] - from[1]))} m`;
};
