import { addScaled, ball, bounds, duration, finite, inStep, snap, sub, unit } from './contact-utils.js';
import { sweepSegment } from './contacts.js';

const axisNormal = (d, axis, sign) => Array.from({ length: d }, (_, i) => i === axis ? sign : 0);

/** Contact with a solid, stationary axis-aligned box. The normal points out of the box. */
export function boxContact(a, box) {
  const d = ball(a);
  bounds(box, d);
  const { min, max } = box;
  const point = a.x.map((x, i) => Math.max(min[i], Math.min(max[i], x)));
  const delta = sub(a.x, point);
  const gap = snap(Math.hypot(...delta), a.r);
  if (gap > a.r) return null;
  if (gap > 0) return { point, normal: unit(delta), depth: a.r - gap };

  // Centre inside or on the surface. Move out through the nearest face,
  // breaking ties by axis order and then preferring the lower face.
  let distance = Infinity;
  let normal;
  for (let i = 0; i < d; i++) {
    for (const sign of [-1, 1]) {
      const face = sign < 0 ? min[i] : max[i];
      const offset = sign * (face - a.x[i]);
      if (offset < distance) {
        distance = offset;
        normal = axisNormal(d, i, sign);
      }
    }
  }
  return { point: addScaled(a.x, normal, distance), normal, depth: finite(a.r + distance) };
}

// In 2D the perimeter consists of four segments. In 3D each of the three
// directions has four parallel edges, with the other coordinates fixed.
function* edges({ min, max }) {
  const d = min.length;
  const corners = d === 2 ? [[min], [max]] : [[min, min], [min, max], [max, min], [max, max]];
  for (let i = 0; i < d; i++) {
    for (const corner of corners) {
      const start = [...min];
      for (const [offset, side] of corner.entries()) {
        const j = (i + offset + 1) % d;
        start[j] = side[j];
      }
      const end = [...start];
      end[i] = max[i];
      yield { start, end };
    }
  }
}

/** First contact with a solid box over [0, dt], including its rounded radius offset at corners. */
export function sweepBox(a, box, dt) {
  duration(dt);
  const d = ball(a, true);
  const initial = boxContact(a, box);
  if (initial) return { ...initial, time: 0 };

  // A face hit within its rectangle is necessarily first. At all earlier
  // times the gap along this axis alone exceeds the ball's radius.
  if (d === 3) {
    const { min, max } = box;
    for (let i = 0; i < d; i++) {
      const speed = Math.abs(a.v[i]);
      if (speed === 0) continue;
      const sign = -Math.sign(a.v[i]);
      const face = sign < 0 ? min[i] : max[i];
      const time = inStep((sign * (a.x[i] - face) - a.r) / speed, dt);
      if (time === null || time < 0) continue;
      const point = addScaled(a.x, a.v, time);
      point[i] = face;
      if (point.every((x, j) => min[j] <= x && x <= max[j])) {
        return { point, normal: axisNormal(d, i, sign), depth: 0, time };
      }
    }
  }

  // Segment sweeps also cover their endpoints. A slab test against a box
  // enlarged by r alone would report false positives near the vertices.
  let first = null;
  for (const edge of edges(box)) {
    const hit = sweepSegment(a, edge, dt);
    if (hit && (!first || hit.time < first.time)) first = hit;
  }
  return first;
}
