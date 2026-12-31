// The looks of the sandbox: what is drawn is drawable, and what has to be read or told apart can be.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planarWorld } from '../js/planar.js';
import { draw, fitView, keepUp } from '../labs/mechanics-sandbox/draw.js';
import { hex, lie, looks, mix } from '../labs/mechanics-sandbox/looks.js';
import { scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const dressed = Object.entries(looks).flatMap(([name, look]) => ['dark', 'light'].map(mode => [`${name}, ${mode}`, look[mode], name, mode]));

// A canvas that draws nothing and refuses what a browser would refuse or silently leave out.
const COLOUR = /^(#[0-9a-f]{6}|rgb\([\d. ]+(\/ [\d.e-]+)?\))$/;
function strict() {
  let depth = 0;
  const gradient = { addColorStop: (at, colour) => { assert.ok(at >= 0 && at <= 1); assert.match(colour, COLOUR); } };
  const its = { measureText: () => ({ width: 10 }), createPattern: it => { assert.ok(it); return gradient; }, save: () => { depth++; }, restore: () => { assert.ok(--depth >= 0); }, depth: () => depth };
  for (const kind of ['Linear', 'Radial', 'Conic']) its[`create${kind}Gradient`] = (...given) => { assert.ok(given.every(Number.isFinite), `${kind} ${given}`); if (kind === 'Radial') assert.ok(given[2] >= 0 && given[5] >= 0); return gradient; };
  its.arc = (x, y, r, ...rest) => { assert.ok([x, y, r].every(Number.isFinite) && r >= 0, `arc ${[x, y, r]}`); assert.ok(rest.slice(0, 2).every(Number.isFinite)); };
  return new Proxy(its, {
    get: (all, key) => all[key] ?? ((...given) => { for (const it of given) if (typeof it === 'number') assert.ok(Number.isFinite(it), `${key} ${given}`); }),
    set: (all, key, value) => { if (/Style$/.test(key) && typeof value === 'string') assert.match(value, COLOUR); if (key === 'lineWidth') assert.ok(value > 0); all[key] = value; return true; },
  });
}
const frame = { width: 560, height: 350 };

for (const [title, theme] of dressed) test(`${title}: every scene can be drawn, with tiles or without`, () => {
  for (const tiles of [false, true]) {
    globalThis.OffscreenCanvas = tiles ? class { getContext() { return strict(); } } : undefined;
    for (const scene of scenes) {
      const p = starting(scene), world = planarWorld(scene.build(p, scene.first?.(p) ?? 0)), keep = {}, c = strict();
      for (let i = 0; i < 40; i++) { world.step(); scene.each?.(world, p); if (i % 8 === 0) keepUp(keep, world, 0.016); }
      const free = world.bodies.find(b => !b.still), more = { theme, keep, view: fitView(scene.view(p, 0), frame.width, frame.height), ...frame, marks: scene.marks?.(p, world, 0) ?? [] };
      draw(c, world, { ...more, show: { velocity: true, forces: true }, picked: free, lit: free ? [[free, 0.5]] : [] });
      assert.equal(c.depth(), 0, scene.id);
    }
  }
});

test('things are painted by depth, and a rod stops at the face that it holds', () => {
  const box = (at, colour, more) => ({ shape: { box: [1, 1] }, at, mass: 1, colour, ...more }), order = [];
  const world = planarWorld({ gravity: 0, bodies: [{ shape: { disc: 0.5 }, at: [0, 0], mass: 1, face: 'cat', colour: '#111111' }, box([0.3, 0], '#222222', { depth: 2 }), box([0, 0.3], '#444444')], joints: [{ kind: 'rod', a: { at: [0, 3] }, b: { body: 0 } }] });
  const its = { measureText: () => ({ width: 1 }), clip: rule => order.push(rule) };
  const c = new Proxy(its, { get: (all, key) => all[key] ?? (() => {}), set: (all, key, value) => { if (key === 'fillStyle' && /^#(1|2|4)\1{5}$/.test(value)) order.push(value[1]); all[key] = value; return true; } });
  draw(c, world, { theme: looks.plain.dark, view: { x: 0, y: 0, scale: 40 }, ...frame });
  assert.equal(order.filter((it, i) => it !== order[i - 1]).join(' '), '1 4 2 evenodd');
  assert.equal(order.filter(it => it === 'evenodd').length, 3); // the head and both ears
});

test('the words of a scene stay inside the picture, however narrow or low it is', () => {
  const world = planarWorld({ bodies: [{ shape: { disc: 0.1 }, at: [0, 0], mass: 1 }] });
  for (const [width, height] of [[900, 500], [240, 400], [110, 300], [240, 60]]) for (const [x, y] of [[0, 0], [-9, 9], [9, -9]]) for (const room of [undefined, 1]) {
    let size = 14, count = 0;
    const its = { measureText: words => ({ width: 0.5 * size * words.length }), fillText: (words, px, py) => { count++; const half = 0.25 * size * words.length; assert.ok(px - half >= 0 && px + half <= width && py - size / 2 >= 0 && py + size / 2 <= height, `${[width, height, x, y]}: ${words}`); } };
    const c = new Proxy(its, { get: (all, key) => all[key] ?? (() => {}), set: (all, key, value) => { if (key === 'font') size = Number(/([\d.]+)px/.exec(value)[1]); all[key] = value; return true; } });
    draw(c, world, { theme: looks.plain.dark, view: { x: 0, y: 0, scale: 40 }, width, height, marks: [{ kind: 'words', x, y, words: 'One turn of the last wheel takes 0.389 years', room }] });
    assert.equal(count, room ? 0 : width < 300 ? 2 : 1); // too small to read is left out
  }
});

// --- what can be read ---------------------------------------------------------------------------------------------------
const linear = colour => [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const light = colour => { const [r, g, b] = linear(colour); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** The contrast of two colours as WCAG has it: 4.5 is asked for words. */
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('the contrast is worked out right', () => { assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 1e-9); assert.ok(Math.abs(contrast('#777777', '#ffffff') - 4.48) < 0.01); });

for (const [title, theme] of dressed) test(`${title}: words and arrows stand out from the paper`, () => {
  for (const name of ['ink', 'soft', 'force', 'velocity', 'total', 'pull', 'press']) {
    const it = contrast(theme[name], theme.paper), least = title === 'plain, light' ? 4.4 : 4.5;
    assert.ok(it >= least, `${name} ${it.toFixed(2)}`);
  }
});

// Colour blindness, by the matrices of Machado, Oliveira and Fernandes (2009) for someone without red, green or blue cones. The distance is in Oklab, times 100.
const BLIND = {
  none: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  red: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  green: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  blue: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const seen = (colour, kind) => oklab(BLIND[kind].map(row => Math.max(0, row.reduce((sum, v, i) => sum + v * linear(colour)[i], 0))));
const apart = (a, b, kind) => 100 * Math.hypot(...seen(a, kind).map((v, i) => v - seen(b, kind)[i]));
for (const [title, theme] of dressed) test(`${title}: the arrows, and stretched and squeezed, can be told apart by everyone`, () => {
  for (const kind of Object.keys(BLIND)) for (const [a, b] of [['force', 'velocity'], ['force', 'total'], ['velocity', 'total'], ['pull', 'press']]) {
    const it = apart(theme[a], theme[b], kind);
    assert.ok(it > 7, `${a} and ${b} without ${kind}: ${it.toFixed(1)}`);
  }
});

test('the buttons and the panel of each look can be read', () => {
  const page = readFileSync(new URL('../js/lab-panel/panel.css', import.meta.url), 'utf8');
  for (const name of Object.keys(looks).filter(it => it !== 'plain')) {
    const rule = start => Object.fromEntries([...page.split('\n').find(line => line.startsWith(start)).matchAll(/--(\w+): (#[0-9a-f]{6})/g)].map(m => m.slice(1)));
    const dark = rule(`[data-style="${name}"] {`), day = { ...dark, ...rule(`[data-theme="light"] [data-style="${name}"] {`) };
    for (const its of [dark, day]) for (const words of ['ink', 'text', 'soft', 'accent']) for (const under of ['paper', 'sheet', 'well']) assert.ok(contrast(its[words], its[under]) >= 4.5, `${name}: ${words} on ${under} ${contrast(its[words], its[under]).toFixed(2)}`);
  }
});

test('small sums of the looks', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(hex('hsl(0 100% 50%)'), '#ff0000');
  assert.equal(hex('hsl(200 85% 66%)'), '#5fc1f2');
  assert.equal(hex('#123456'), '#123456');
  const { along, half } = lie([0, 0, 8, 6, 5, 10, -3, 4]); // a box 10 by 5 at a slope of 3 in 4
  assert.ok(Math.abs(Math.tan(along) - 0.75) < 1e-9 && Math.abs(half - 2.5) < 1e-9);
});

test('the water calms down, however uneven the frames are', () => {
  const scene = scenes.find(it => it.id === 'toybox'), high = [];
  for (const frames of [[1 / 60], [1 / 60, 1 / 60, 1 / 30], [1 / 120, 1 / 120, 1 / 60, 1 / 20]]) {
    const p = starting(scene), world = planarWorld(scene.build(p)), keep = {};
    let time = 0, highest = 0;
    for (let i = 0; time < 8; i++) {
      const passed = frames[i % frames.length];
      for (time += passed; world.time < time;) world.step();
      keepUp(keep, world, passed);
      const [{ h }] = keep.waves.values();
      highest = Math.max(highest, ...h);
      if (time > 3) assert.ok(h.every((it, k) => !k || k === h.length - 1 || Math.abs(h[k - 1] - 2 * it + h[k + 1]) < 0.004), `teeth after ${time.toFixed(1)} s`); // within 2 mm of the middle of its neighbours
    }
    const [{ h }] = keep.waves.values();
    assert.ok(h.every(it => Math.abs(it) < 0.01), 'nearly flat after 8 s');
    high.push(highest);
  }
  assert.ok(Math.min(...high) > 0.05 && Math.max(...high) / Math.min(...high) < 1.2, `the splash is as high on every computer: ${high}`);
});

test('a cup and a lake of water calm down too', () => {
  for (const wide of [0.005, 0.03, 0.2, 2, 50, 2000]) {
    const world = planarWorld({ pools: [{ x: [0, wide], bottom: -wide, level: 0 }], bodies: [{ shape: { disc: wide / 20 }, at: [wide / 3, 0], mass: 1 }] }), keep = {}, [pool] = world.pools, [body] = world.bodies;
    pool.inside = [{ body }]; // here it is only moved by hand, up and down for the first second
    let highest = 0, h;
    for (let i = 0; i < 600; i++) {
      Object.assign(body, { vx: 0, vy: i < 60 ? 3 * Math.sin(i / 5) : 0 });
      keepUp(keep, world, [1 / 60, 1 / 30, 1 / 20][i % 3]);
      h = keep.waves.get(pool).h;
      assert.ok(h.every(it => Math.abs(it) < 0.13), `${wide} m: ${h}`);
      highest = Math.max(highest, ...h);
    }
    const cell = wide / (h.length - 1), bend = Math.max(...h.slice(1, -1).map((it, k) => Math.abs(h[k] - 2 * it + h[k + 2])));
    assert.ok(highest > 0, `${wide} m: a splash`);
    assert.ok(bend < 0.02 * cell, `${wide} m: the surface bends by ${(bend / cell).toFixed(3)} from one cell to the next`);
  }
});
