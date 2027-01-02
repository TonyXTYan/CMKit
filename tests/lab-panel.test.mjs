// The panel that the labs share: the sizes of the picture, what a link may say, and a copy in another kit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { canvases, fitCanvas, readCanvas } from '../js/lab-panel/canvas.js';
import { looks } from '../js/lab-panel/looks.js';
import { named, sharing } from '../js/lab-panel/share.js';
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

// A page of the kit brings the style sheets of tools/pages along, and Academic is the stronger one there. A rule of theirs that asks for nothing but classes that a lab has too would
// change the lab: `.kit` once was the column of the tools here and a card of the front page there. The rules for a lab that fills the screen are meant for every lab, and lab.js turns them on.
test('no style sheet of the pages styles a class of the panel or of a lab', () => {
  const bare = css => css.replace(/\/\*[\s\S]*?\*\//g, ''), named = text => [...text.matchAll(/\.([a-z][\w-]*)/g)].map(it => it[1]);
  const selectors = css => [...bare(css).matchAll(/([^{};]+)\{/g)].map(it => it[1].trim()).filter(it => it && !it.startsWith('@'));
  /** Each selector of a list by itself, and `:is(a, b) c` as `a c` and `b c`. */
  const each = text => {
    const open = /:(?:is|where)\(([^()]*)\)/.exec(text);
    if (open) return open[1].split(',').flatMap(one => each(text.slice(0, open.index) + one.trim() + text.slice(open.index + open[0].length)));
    return text.replace(/:not\([^()]*\)/g, '').split(',').map(it => it.trim());
  };
  const labs = readdirSync(join(folder, '../../labs'), { withFileTypes: true }).filter(it => it.isDirectory()).map(it => join(folder, '../../labs', it.name));
  const sources = [...readdirSync(folder).map(it => join(folder, it)), ...labs.flatMap(at => readdirSync(at).map(it => join(at, it)))].filter(it => /\.(js|css|html)$/.test(it)).map(it => readFileSync(it, 'utf8'));
  const own = new Set(sources.flatMap(text => [
    ...[...text.matchAll(/(?:className(?: =|:)|class=|classList\.\w+\()\s*["'`]([\w -]+)/g)].flatMap(it => it[1].split(' ')),
    ...(/^\s*(\/\*|<)/.test(text) ? selectors(/<style>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? (text.startsWith('<') ? '' : text)).flatMap(named) : []),
  ]));
  for (const name of ['lab-bench', 'lab-tools', 'panel', 'stage', 'bar', 'play', 'which', 'piece']) assert.ok(own.has(name), name);
  const pages = join(folder, '../../tools/pages'), found = [];
  for (const file of readdirSync(pages).filter(it => it.endsWith('.css'))) {
    for (const one of selectors(readFileSync(join(pages, file), 'utf8')).filter(it => !it.startsWith(':root[data-filled')).flatMap(each)) {
      const names = named(one).filter(it => it !== 'lab'); // the page's own name for the place where a lab stands
      if (names.length && !/#/.test(one) && names.every(it => own.has(it))) found.push(`${file}: ${one}`);
    }
  }
  assert.deepEqual(found, []);
});

test('a file is named after what it is and the time by the clock', () => {
  assert.equal(named('sandbox-pendulum', 'json', new Date(2027, 0, 5, 9, 7)), 'sandbox-pendulum-2027-01-05-0907.json');
});

test('low rows are for the Academic style and a mouse alone, and none is too low to press', () => {
  const sheets = ['js/lab-panel/panel.css', 'labs/mechanics-sandbox/lab.html'].map(file => readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8'));
  for (const sheet of sheets) {
    const fine = /@media \(pointer: fine\) \{\n((?: {2}.*\n)+)\}/.exec(sheet)[1];
    for (const line of fine.trimEnd().split('\n')) assert.match(line, /^ {2}\[data-look="academic"\] /);
    for (const [, high] of fine.matchAll(/min-height: (\d+)px/g)) assert.ok(Number(high) >= 20, high);
    assert.ok(!sheet.replace(fine, '').includes('academic"]'), 'nothing of it outside');
  }
  assert.ok(!/academic.*\.bar\b/.test(sheets[0]), 'the bar for the time stays as it is');
});

test('save and load stand at the top where a lab wants them there, and nowhere else then', async () => {
  const had = globalThis.document;
  const element = tag => ({ tag, children: [], append(...its) { this.children.push(...its); }, prepend(...its) { this.children.unshift(...its); }, addEventListener() {}, classList: { add() {}, remove() {} } });
  const words = it => [...(it.textContent ? [it.textContent] : []), ...it.children.flatMap(words)];
  globalThis.document = { createElement: element };
  try {
    const own = { link: () => '', save: () => '{}', open: () => {}, name: () => 'box', words: { save: 'Save', open: 'Load', opened: 'Opened' } };
    const usual = element('div'), part = element('div'), first = element('div');
    sharing(usual, element('div'), {}, () => {}, own);
    assert.deepEqual(words(usual), ['Share and save', 'Copy the link', 'Save the picture', 'Save', 'Load']);
    first.append(Object.assign(element('button'), { textContent: 'Load preset…' }));
    const saved = [], blob = name => ({ toBlob: done => done(name) });
    globalThis.labSave = (name, what) => { saved.push([name.slice(-3), what]); return true; };
    sharing(part, element('div'), blob('its own'), () => {}, { ...own, picture: () => blob('another') }, first);
    assert.deepEqual(words(first), ['Save', 'Load', 'Load preset…']);
    assert.deepEqual(words(part), ['Export', 'Copy the link', 'Save the picture']);
    await part.children[1].children[1].onclick();
    await usual.children[1].children[2].onclick();
    assert.deepEqual(saved[0], ['png', 'another']);
    assert.equal(saved[1][0], 'son');
  } finally { globalThis.document = had; delete globalThis.labSave; }
});
