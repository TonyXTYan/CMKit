// The panel that the labs share: the sizes of the picture, what a link may say, and a copy in another kit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { canvases, fitCanvas, readCanvas } from '../js/lab-panel/canvas.js';
import { looks } from '../js/lab-panel/looks.js';
import { FILES } from '../js/lab-panel/take.mjs';
import { planarWorld } from '../js/planar.js';
import { fitView } from '../labs/mechanics-sandbox/draw.js';
import { scenes, starting } from '../labs/mechanics-sandbox/scenes.js';

const folder = fileURLToPath(new URL('../js/lab-panel/', import.meta.url));
const rooms = [[1100, 700], [296, 390], [2400, 400], [200, 1600]];

test('a picture keeps its proportions and stays in its room', () => {
  for (const [w, h] of rooms) {
    assert.deepEqual(fitCanvas('auto', [w, h]), { size: [w, h], zoom: 1 });
    for (const choice of [...Object.keys(canvases).slice(1), '1280x720', '200x4000']) {
      const { size, zoom } = fitCanvas(choice, [w, h]), [a, b] = choice.split('x').map(Number), shown = size.map(it => it * zoom);
      assert.ok(shown[0] <= w + 0.5 && shown[1] <= h + 0.5, `${choice} in ${w}x${h}`);
      assert.ok(Math.abs(size[0] - size[1] * a / b) <= 0.5 * (1 + a / b), choice); // but for whole pixels
      if (zoom === 1 && Object.hasOwn(canvases, choice)) assert.ok(w - shown[0] < 1 || h - shown[1] < 1, `${choice} fills ${w}x${h}`);
    }
  }
  assert.deepEqual(fitCanvas('640x360', [1100, 700]), { size: [640, 360], zoom: 1 }); // one that has room isn't made larger
});

test('a link says a canvas or nothing', () => {
  for (const good of [...Object.keys(canvases), '200x200', '1920x1080', '4000x4000']) assert.equal(readCanvas(good), good);
  for (const bad of [null, undefined, '', 'own', 'toString', '100x500', '4001x500', '1e3x500', '640x360x2', '-640x360', '640.5x360']) assert.equal(readCanvas(bad), null, String(bad));
});

test('every scene is in view whole on every canvas', () => {
  for (const scene of scenes) {
    const p = starting(scene), box = scene.view(p, scene.first?.(p) ?? 0);
    for (const size of [[2400, 400], [300, 1200], [296, 390], [1500, 900], [500, 500]]) {
      const view = fitView(box, ...size), half = size.map(it => it / 2 / view.scale + 1e-9);
      assert.ok(view.x - half[0] <= box.x[0] && view.x + half[0] >= box.x[1] && view.y - half[1] <= box.y[0] && view.y + half[1] >= box.y[1], `${scene.id} ${size}`);
      assert.ok(Math.min(half[0] * 2 - (box.x[1] - box.x[0]), half[1] * 2 - (box.y[1] - box.y[0])) < 1e-6, `${scene.id} fills ${size}`);
    }
    assert.ok(planarWorld(scene.build(p, scene.first?.(p) ?? 0)).bodies.length, scene.id);
  }
});

test('the shared files know nothing of a lab, and each is taken along', () => {
  for (const name of FILES.filter(it => it.endsWith('.js'))) {
    const text = readFileSync(join(folder, name), 'utf8');
    for (const [, from] of text.matchAll(/from '([^']+)'/g)) assert.ok(FILES.includes(from.replace('./', '')), `${name} takes ${from}`);
    assert.doesNotMatch(text, /velocity|gravity|pendulum|planar/i, name);
  }
  assert.deepEqual(Object.keys(looks), ['chalk', 'toys', 'brass', 'plain']);
});

test('a copy in another kit is checked against its pin', () => {
  const copy = mkdtempSync(join(tmpdir(), 'panel-'));
  try {
    const from = join(copy, 'kit'), to = join(copy, 'other'), git = (...rest) => execFileSync('git', ['-C', from, ...rest], { encoding: 'utf8' }).trim();
    execFileSync('mkdir', ['-p', join(from, 'js/lab-panel'), to]);
    for (const name of FILES) writeFileSync(join(from, 'js/lab-panel', name), readFileSync(join(folder, name)));
    execFileSync('git', ['init', '-q', from]);
    git('add', '.');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'files');
    writeFileSync(join(to, 'take.mjs'), readFileSync(join(folder, 'take.mjs')));
    execFileSync('node', [join(to, 'take.mjs'), from, git('rev-parse', 'HEAD')]);
    execFileSync('node', [join(to, 'take.mjs'), '--check']);
    writeFileSync(join(to, 'panel.js'), '// changed by hand');
    assert.throws(() => execFileSync('node', [join(to, 'take.mjs'), '--check'], { stdio: 'pipe' }), /panel\.js/);
  } finally { rmSync(copy, { recursive: true }); }
});
