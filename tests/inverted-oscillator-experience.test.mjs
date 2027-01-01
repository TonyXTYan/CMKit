// Checks the native phase-plane drawing without running the game or a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lab = name => readFileSync(new URL(`../labs/inverted-oscillator/${name}`, import.meta.url), 'utf8');
const source = lab('lab.js');
const drawSource = source.slice(source.indexOf('function drawPlane() {'), source.indexOf('\nfunction draw() {'));
const run = new Function('plane', 'fit', 'getComputedStyle', 'game', 'pace', 'reach', 'colour', drawSource + '\ndrawPlane();');

function picture(width, font, game = { x: 0.4, v: 0.8, trail: [[0, 0], [0.4, 0.4]], lostAt: null }) {
  const texts = [], arcs = [], clips = [], sizes = [];
  const c = {
    textAlign: 'left', textBaseline: 'alphabetic', font: '', measureText: words => ({ width: words.length * font * .55 }),
    fillText(words, x, y) { texts.push({ words, x, y, align: this.textAlign, baseline: this.textBaseline }); },
    arc(x, y, r) { arcs.push([x, y, r]); },
    rect(...p) { clips.push(p); }, clip() {}, save() {}, restore() {},
    beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, stroke() {}, setLineDash() {},
  };
  run({ parentElement: { clientWidth: width } }, (_, w, h) => { sizes.push([w, h]); return c; },
    () => ({ fontSize: font + 'px' }), game, 2, 1.2,
    { wave: '#0b6080', mark: '#a05000', lost: '#a02010', line: '#ddd', text: '#111', sans: 'sans-serif' });
  return { texts, arcs, clips, sizes };
}
test('the plot labels real normalised coordinates and the caption is available to assistive technology', () => {
  const html = lab('lab.html');
  assert.match(html, /aria-describedby="phase-caption"/);
  assert.match(html, /Position <i>x<\/i>\/<i>L<\/i> across, velocity <i>v<\/i>\/\(λ<i>L<\/i>\) up/);
  assert.match(html, /Both are dimensionless/);
  assert.match(html, /ideal recoverable region/);
  for (const width of [160, 220, 320, 440, 600]) for (const font of [13, 17]) {
    const { texts, sizes, clips } = picture(width, font), [w, h] = sizes[0];
    assert.equal(w, width);
    assert.ok(clips.length > 0 && clips[0][2] > 0 && clips[0][3] > 0);
    for (const label of ['x/L', 'v/(λL)', '−1', '0', '1']) assert.ok(texts.some(t => t.words === label), label);
    for (const { words, x, y, align } of texts) {
      const textWidth = words.length * font * .55;
      const left = align === 'right' ? x - textWidth : align === 'center' ? x - textWidth / 2 : x;
      assert.ok(left >= 0 && left + textWidth <= w && y >= 0 && y <= h, JSON.stringify({ w, font, words, x, y, align }));
    }
  }
});
test('plotting uses equal scales, with upward v/λ and no mutation of the model', () => {
  const origin = { x: 0, v: 0, trail: [], lostAt: null }, point = { x: 0.4, v: 0.8, trail: [], lostAt: null };
  const snapshot = JSON.stringify(point);
  for (const width of [180, 320, 600]) {
    const a = picture(width, 14, origin).arcs.at(-1), b = picture(width, 14, point).arcs.at(-1);
    assert.ok(b[0] > a[0] && b[1] < a[1]);
    assert.ok(Math.abs((b[0] - a[0]) - (a[1] - b[1])) < 1e-10);
    assert.equal(JSON.stringify(point), snapshot);
  }
});
test('new and reset scenes offer the same concrete first action', () => {
  const html = lab('lab.html');
  const hint = 'Press Start or touch the picture, then move the cart with your mouse, finger or the arrow keys.';
  assert.ok(html.includes(hint) && source.includes(hint));
});
