// All scenes in the order of the gallery. A scene is plain data and small functions, so another page can use it too.
import { practice } from './practice.js';
import { more } from './practice-more.js';
import { wild } from './wild.js';

// Problems of one group stand together.
const problems = [...practice, ...more], order = [...new Set(problems.map(it => it.group))];
export const scenes = [...wild, ...order.flatMap(group => problems.filter(it => it.group === group))];
export const groups = [...new Set(scenes.map(it => it.group))];
export const sceneOf = id => scenes.find(it => it.id === id);
/** The numbers of a scene as they start, or drawn afresh. */
export const starting = scene => Object.fromEntries(Object.entries(scene.sliders ?? {}).map(([key, it]) => [key, it[5]]));
export const shuffled = (scene, random = Math.random) => Object.fromEntries(Object.entries(scene.sliders ?? {}).map(([key, [, , low, high, step]]) => [key, Number((low + step * Math.floor(random() * ((high - low) / step + 1 - 1e-9))).toFixed(6))]));
