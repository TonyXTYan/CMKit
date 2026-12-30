// Where the light of the lamps in a planar world goes. The drawing uses it, and so does a scene with a light cell.
import { pointOf } from '../../js/planar.js';
import { traceRay } from '../../js/light-rays.js';

/** Wavelengths in nanometres that stand for white light. */
export const WHITE = Array.from({ length: 28 }, (_, i) => 405 + i * (680 - 405) / 27);
/** What a body is for light. */
export const matter = body => body.given.glass ? { n: body.given.glass, abbe: body.given.abbe } : body.given.mirror ? { mirror: true } : null;
/** The water of a tank as something that light can enter. */
const wetShape = pool => {
  const p = [pool.x0, pool.bottom - 1, pool.x1, pool.bottom - 1, pool.x1, pool.level, pool.x0, pool.level];
  return { given: { glass: 1.333, abbe: 56 }, x: 0, y: 0, parts: [{ kind: 'poly', wp: p, wn: [0, -1, 1, 0, 0, 1, -1, 0] }] };
};
const inTheWay = world => [...world.pools.map(wetShape), ...world.bodies.filter(b => !b.given.dark)];
/** Where a lamp stands and points. One that sits on a body goes with it. */
export function lampAt(lamp, world) {
  if (lamp.body === undefined || lamp.body === null) return { x: lamp.at[0], y: lamp.at[1], angle: lamp.angle };
  const body = world.find(lamp.body), [x, y] = pointOf(body, lamp.at);
  return { x, y, angle: lamp.angle + body.a };
}
export function lightOf(world) {
  const shapes = inTheWay(world);
  return world.lamps.filter(lamp => !lamp.waits || world.time > 0).flatMap(lamp => {
    const from = lampAt(lamp, world), rays = lamp.nanometres ? [lamp.nanometres] : WHITE;
    return rays.map(nanometres => ({ nanometres, white: !lamp.nanometres, pieces: traceRay({ ...from, nanometres }, shapes, matter, { range: 60, faintest: lamp.nanometres ? 0.004 : 0.03, most: lamp.nanometres ? 300 : 60 }) }));
  });
}
/** The share of all the light of the lamps that ends on a body, from 0 to 1. White lamps count with one yellow ray. */
export function lightOn(world, body) {
  const shapes = inTheWay(world);
  const sum = world.lamps.reduce((total, lamp) => total + traceRay({ ...lampAt(lamp, world), nanometres: lamp.nanometres ?? 589.3 }, shapes, matter, { range: 60, faintest: 0.01, most: 40 }).reduce((all, it) => all + (it.ends === body ? it.power : 0), 0), 0);
  return world.lamps.length ? sum / world.lamps.length : 0;
}
