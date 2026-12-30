// The looks of the sandbox: those that the labs share, in js/lab-panel/looks.js, with the colours of what only mechanics draws. An arrow means the
// same in every scene, a rope and a wire are drawn in their own colours, and `beam` is white light on paper, which is white already.
import { looks as shared } from '../../js/lab-panel/looks.js';
export { hex, mix } from '../../js/lab-panel/looks.js';
const { atan2, cos, hypot, max, min, sin } = Math;

const its = {
  chalk: {
    dark: { water: '#6fb7ea', velocity: '#8fd8ff', force: '#ffc06a', total: '#ff8d92', pull: '#ff9a94', press: '#93c8ff' },
    light: { water: '#3f94d8', velocity: '#0b6494', force: '#ad4e00', total: '#6b1a6b', pull: '#bd2f33', press: '#1c5fbd', beam: '#d99a00' },
  },
  toys: {
    dark: { cord: '#fff1cf', wire: '#e9edfb', water: '#2f9bff', velocity: '#7fe3ff', force: '#ffc45c', total: '#ff8496', pull: '#ff8a8a', press: '#8cc4ff' },
    light: { cord: '#fff1cf', wire: '#e9edfb', water: '#1f8fe8', velocity: '#0a5a96', force: '#9c3d00', total: '#6b1a6b', pull: '#b81f2c', press: '#1553b0', beam: '#ffb700' },
  },
  brass: {
    dark: { cord: '#dcc394', wire: '#cfd3d8', twist: '#7d6238', water: '#4d9fc4', velocity: '#8ed4ea', force: '#ffc35a', total: '#ff8a74', pull: '#ff8f78', press: '#8fc3f0' },
    light: { cord: '#e0c795', wire: '#d5d9dd', twist: '#7d6238', water: '#3f94bd', velocity: '#0a6288', force: '#8d4300', total: '#5a0f54', pull: '#a92a1c', press: '#1f5596', beam: '#f0a800' },
  },
  plain: {
    dark: { water: '#3b8fd6', velocity: '#63c8ea', force: '#ffb35c', total: '#ff5d73', pull: '#ff7d7d', press: '#6fb1ff' },
    light: { water: '#3b8fd6', velocity: '#086788', force: '#b3560a', total: '#6b1a6b', pull: '#c43a3a', press: '#2166c2', beam: '#e0a100' },
  },
};
export const looks = Object.fromEntries(Object.entries(shared).map(([name, look]) => [name, { ...look, dark: { ...look.dark, ...its[name].dark }, light: { ...look.light, ...its[name].light } }]));

/** The angle on the screen of the longest edge of a polygon [x0, y0, x1, y1, ...], and half its size across that edge. */
export function lie(points) {
  let best = 0, along = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length, dx = points[j] - points[i], dy = points[j + 1] - points[i + 1], d = hypot(dx, dy);
    if (d > 1.001 * best) { best = d; along = atan2(dy, dx); }
  }
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < points.length; i += 2) { const q = points[i] * -sin(along) + points[i + 1] * cos(along); low = min(low, q); high = max(high, q); }
  return { along, half: (high - low) / 2 };
}
