import { gallery } from '../../js/lab-panel/gallery.js';
import { ICONS, labPanel } from '../../js/lab-panel/panel.js';
import { planarWorld, pointOf, localPoint } from '../../js/planar.js';
import { draw, fitView, keepUp } from './draw.js';
import { apart, twins } from './everything.js';
import { LARGEST, read, sound, write } from './file.js';
import { looks, mix } from './looks.js';
import { endAt as endNear, endsOf, freeze, gripOf, shifted, thaw, together, turnedAbout } from './move.js';
import { show as number } from './practice.js';
import { cornerOf, gripAt, nudgeOnto, outlineOn, radiusOf, sizeIn, stepAt, toGrid, turned, turnedTo } from './snap.js';
import { groups, sceneOf, scenes, shuffled, starting } from './scenes.js';
import { tape } from './tape.js';

const byId = id => document.getElementById(id), { abs, hypot, max, min, PI } = Math;
const canvas = byId('world'), graph = byId('graph'), query = new URLSearchParams(location.search);
const root = document.querySelector('.demo'), theme = () => looks[panel.style][document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];
/** The theme of the picture. Rays of light are shown in a dark room, whatever the page. */
const lighting = it => it.group === 'Light' || it.dim ? looks[panel.style].dark : theme();
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let panel, scene, p = {}, world, view, home, fits, size = [800, 500], keep = {}, before = 0, owed = 0;
let running = false, picked = null, tool = 'grab', made = 'wood', gauge = null, found, edited = false, own = '', past = [], told = false;
let record = [], pointer = [0, 0], draft = null, streak = 0, scored = false, echo = null;
let weigh = null; // keeps the mass that is shown at what it is now
let ends = null, measured = 0, scrub = null; // the ends on the ground, how far the gauge has seen, and what was there when somebody began to go back in time
const film = tape(planarWorld);
const showing = { velocity: false, forces: false, snap: false };

// --- the scene ----------------------------------------------------------------------------------------------------------
const guessOf = () => { const value = byId('guess').valueAsNumber; return Number.isFinite(value) ? value : null; };
const playedGuess = () => max(0, guessOf() ?? scene.first?.(p) ?? 0);
function load(id, numbers) {
  scene = sceneOf(id) ?? scenes[0];
  p = { ...starting(scene), ...numbers };
  byId('guess').value = '';
  edited = false;
  own = '';
  past = [];
  sliders();
  words();
  begin();
  running = scene.group === 'Wild' && !calm;
  buttons();
}
/** Start the scene over, with the numbers and the guess as they stand. */
function begin(from = null) {
  world = from ? thaw(from, planarWorld) : planarWorld(scene.build(p, playedGuess()));
  keep = {};
  ends = scrub = wanted = null; // a time that was asked for just before belongs to what was here
  measured = 0;
  if (!from) film.clear();
  record = [];
  found = undefined;
  told = scored = false;
  echo = null;
  byId('felt').hidden = true;
  owed = 0;
  gauge = !from && scene.measure && !scene.tries ? scene.measure(p) : null;
  if (!from) past = [];
  pick(null);
  home = scene.view(p, playedGuess());
  fit();
  byId('verdict').hidden = true;
  byId('working').open = false;
  panel.buttons.undo.disabled = !past.length;
  world.onBreak = broke;
}
const broke = () => { keep.broke = world.time; ends = null; };
/** Put another world in the place of this one, with the same things in it: what was picked stays picked, and trails go on. */
function swap(next) {
  const was = world.bodies, same = was.length === next.bodies.length, held = same ? was.indexOf(picked) : -1;
  for (const key of ['trails', 'waves']) if (keep[key]) keep[key] = new Map([...keep[key]].map(([it, value]) => [key === 'trails' ? same && next.bodies[was.indexOf(it)] : next.pools[world.pools.indexOf(it)], value]).filter(([it]) => it));
  world = next;
  world.onBreak = broke;
  ends = null;
  if (held >= 0) picked = world.bodies[held]; else if (picked) pick(null);
}
function words() {
  const problem = Boolean(scene.ask);
  panel.called(scene.name);
  byId('ask').hidden = !problem; // the name of a scene to play with is above it already
  byId('ask').textContent = scene.ask ?? '';
  byId('words').textContent = scene.words ?? '';
  byId('guessing').hidden = !problem;
  byId('unit').textContent = scene.unit ?? '';
  byId('guess').placeholder = scene.tries ? number(scene.first(p), 2) : '';
  byId('shuffle').hidden = !Object.keys(scene.sliders ?? {}).length;
  byId('working').hidden = !scene.why;
  byId('nudge').hidden = !scene.nudge;
  canvas.setAttribute('aria-label', `${scene.name}. ${scene.ask ?? scene.words ?? ''}`);
  why();
}
const why = () => { if (scene.why) byId('why').replaceChildren(...scene.why(p).map(line => Object.assign(document.createElement('p'), { textContent: line }))); };
function sliders() {
  byId('sliders').replaceChildren(...Object.entries(scene.sliders ?? {}).map(([key, [name, unit, low, high, step]]) => control(`p-${key}`, name, unit, low, high, step, p[key], value => {
    p[key] = value;
    why();
    running = scene.group === 'Wild' && running;
    begin();
    words();
    buttons();
  })));
}
function control(id, name, unit, low, high, step, value, change) {
  const box = document.createElement('div'), label = document.createElement('label'), out = document.createElement('output'), input = document.createElement('input');
  const digits = max(0, -Math.floor(Math.log10(step) + 1e-9));
  const tell = () => { out.value = `${Number(input.value).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit ? unit === '°' ? '°' : ` ${unit}` : ''}`; };
  box.className = 'control';
  label.htmlFor = input.id = id;
  label.textContent = name;
  Object.assign(input, { type: 'range', min: low, max: high, step, value });
  input.oninput = () => { tell(); change(input.valueAsNumber); };
  tell();
  box.append(label, out, input);
  return box;
}

// --- time ---------------------------------------------------------------------------------------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  const passed = min(0.05, (now - before) / 1000);
  before = now;
  if (wanted !== null) { goTo(wanted); wanted = null; } else if (scrub?.short) catchUp();
  if (running && !waits()) {
    owed += passed * (scene.pace ?? 1) * min(panel.speed, echo && !echo.done ? 0.2 : Infinity); // slowly while a nudge spreads
    const begun = performance.now();
    while (owed >= world.dt) {
      tick();
      owed -= world.dt;
      if (performance.now() - begun > 22) { owed = 0; break; } // too much for this computer: the world runs slower, and no less exactly
    }
    keepUp(keep, world, passed);
    follow();
    measureUp();
    listen();
    if (over()) { running = false; buttons(); }
  }
  if (act?.kind === 'hold' && act.moved && !running) drag(...whereIs(pointer)); // what hangs together may need a few goes to follow
  weigh?.();
  keepLink(now);
  panel.clock(scrub?.short ?? world.time, film.marks ? film.from : world.time, scrub ? film.to : world.time);
  paint();
}
/** The time stands still while something that carries others is moved. */
const waits = () => Boolean(act?.moved) && ['set', 'turn'].includes(act.kind);
let wanted = null; // the time that the slider asks for, which the next frame shows
const seek = time => { wanted = time; };
/** Go to another time of the last seconds. Whatever came after it is still there, until the world goes on from here. */
function goTo(time) {
  if (!film.marks) return;
  if (running) { running = false; buttons(); }
  if (!scrub) {
    film.note(world, true);
    scrub = { record, trails: new Map([...keep.trails ?? []].map(([body, trail]) => [world.bodies.indexOf(body), trail])), count: world.bodies.length };
    echo = null;
    byId('felt').hidden = true;
  }
  if (act) { letGo(); act = draft = null; } // what another finger holds is of another time
  pack(); // a link made of the time that is left would tell of a future that no longer comes
  swap(film.at(time, onward));
  scrub.short = film.short;
  inspect(); // it may have had other numbers then
  then();
}
/** The trails and the graph of the time that is shown. */
function then() {
  ends = null;
  follow();
  const seen = world.time + 1e-9;
  record = scrub.record.filter(it => it.at(-1) <= seen);
  keep.trails = new Map(world.bodies.length === scrub.count ? [...scrub.trails].map(([i, trail]) => [world.bodies[i], trail.filter(it => it[2] <= seen)]) : []);
}
const onward = it => { it.step(it.dt); scene.each?.(it, p); };
/** Where a heavy scene took too long to step again within one frame, it goes on in the next ones. */
function catchUp() {
  for (const begun = performance.now(); world.time + world.dt / 2 < scrub.short && performance.now() - begun < 30;) onward(world);
  if (world.time + world.dt / 2 >= scrub.short) scrub.short = null;
  then();
}
/** Whatever is done next is done at the time that was asked for, so that has to be there first. */
function arrive() {
  if (wanted !== null) { goTo(wanted); wanted = null; }
  while (scrub?.short) catchUp();
}
/** From here on the world goes its own way again. */
function goOn() {
  while (scrub?.short) catchUp();
  if (scrub) { film.cut(world.time); scrub = null; }
  film.note(world);
}
function tick() {
  goOn();
  world.step(world.dt);
  scene.each?.(world, p);
  if (echo) { echo.twin.step(world.dt); scene.each?.(echo.twin, p); }
  if (world.bodies.some(b => !Number.isFinite(b.x))) { undo(); return; }
  if (gauge && found === undefined && world.time > measured) { // a gauge adds things up, so it sees every moment once
    measured = world.time;
    found = gauge(world);
    if (found !== undefined) judge();
  }
  if (scene.tries && !told && world.time > (scene.after ?? 1.5)) { told = true; judge(); }
}
/** A problem stops by itself, once, when the answer is known and there is nothing more to see. */
function over() {
  if (!scene.ask || edited || keep.over || !(told || found !== undefined)) return false;
  keep.since ??= world.time;
  const out = b => X(b.x1) < 0 || X(b.x0) > size[0] || Y(b.y0) < 0 || Y(b.y1) > size[1];
  const free = world.bodies.filter(b => !b.still && !b.given.unseen);
  keep.over = scene.rests ? world.time - keep.since > scene.rests : free.length > 0 && free.every(out);
  return keep.over;
}
/**
 * Who feels a nudge? The world is built twice as it is now. One of the two gets the nudge and goes on in the picture, the other goes on
 * unseen, and whatever is a millimetre away from its twin has been reached.
 */
function nudge() {
  arrive();
  const free = world.bodies.filter(b => !b.still && !b.given.unseen), body = picked && !picked.still ? picked : free[Math.floor(Math.random() * free.length)];
  if (!body) { byId('felt').hidden = false; byId('felt').textContent = 'Nothing here can move. Add something, or start over.'; return; }
  const index = world.bodies.indexOf(body), [next, twin] = twins(world, planarWorld, index);
  swap(next);
  if (picked) pick(picked);
  if (scrub) { film.cut(world.time); scrub = null; }
  film.changed();
  echo = { twin, index, from: world.time, reached: new Map([[index, world.time]]), all: free.length };
  if (!running) play();
  listen();
}
const called = body => body.given.part ? `the ${body.given.part.replace(/ \d+$/, '')}` : 'one part';
function listen() {
  if (!echo) return;
  const { twin, reached, all, from, index } = echo;
  if (twin.bodies.length !== world.bodies.length) { echo = null; byId('felt').hidden = true; return; }
  world.bodies.forEach((b, i) => { if (!b.still && !reached.has(i) && apart(b, twin.bodies[i]) > 1e-3) { reached.set(i, world.time); echo.last = [i, world.time - from]; } });
  const some = reached.size - 1, [last, after] = echo.last ?? [], done = echo.done = reached.size >= all;
  byId('felt').hidden = false;
  byId('felt').textContent = `A nudge to ${called(world.bodies[index])}. ${all < 2 ? 'There is nothing else that can move' : done ? `All ${all - 1} others have felt it` : `${some} of ${all - 1} others have felt it`}${last === undefined ? '.' : `, ${called(world.bodies[last])} last, after ${number(after, 2)} s.`}`;
  if (done && world.time - from - after > 1.5 || world.time - from > 8) echo = null;
}
/** The rims of what was reached: bright at first, then fainter. */
const lit = () => echo && new Map([...echo.reached].map(([i, at]) => [world.bodies[i], max(0, 1 - (world.time - at) / 0.6)]));
function follow() {
  const body = world.bodies[scene.follow];
  if (!body || edited) return;
  // The picture goes along with it, however fast it is, and leaves what the hand has moved as it is.
  if (keep.led) { view.x += body.x - keep.led[0]; view.y += body.y - keep.led[1]; }
  keep.led = [body.x, body.y];
}

// --- the guess and the answer -------------------------------------------------------------------------------------------
function judge() {
  if (edited) return;
  const right = scene.answer(p), guess = guessOf(), measured = scene.tries ? scene.measure(p)() : found;
  const box = byId('verdict'), off = guess === null ? null : abs(guess - right) / (abs(right) || 1);
  const unit = scene.unit && scene.unit !== '°' && scene.unit !== '%' ? ` ${scene.unit}` : scene.unit ?? '';
  const agree = abs(measured - right) <= 3 * max(scene.off, 1e-3) * (abs(right) || 1); // the tests see to that everywhere, but nobody should be praised if it ever fails
  let head = !agree ? 'The sandbox and the formula disagree here' : guess === null ? 'Next time, guess first' : scene.whole ? guess === right ? 'Spot on' : 'Not this time' : off < 0.01 ? 'Spot on' : off < 0.05 ? 'Very close' : off < 0.15 ? 'Close' : off < 0.5 ? 'In the right region' : 'A long way off';
  if (!agree) scored = true; // it doesn't count
  if (!scored && guess !== null) { streak = scene.whole ? guess === right ? streak + 1 : 0 : off < 0.05 ? streak + 1 : 0; scored = true; }
  if (agree && streak > 1 && guess !== null) head += `, ${streak} in a row`;
  const title = Object.assign(document.createElement('b'), { textContent: head });
  const list = document.createElement('dl');
  const line = (name, value) => list.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }));
  if (guess !== null) line('You', `${number(guess)}${unit}${!scene.whole && off >= 0.005 ? ` (${off < 10 ? `${guess > right ? '+' : '−'}${number(100 * off, 2)} %` : 'far off'})` : ''}`);
  line('Sandbox', `${number(measured, 4)}${unit}`);
  line('Formula', `${number(right, 4)}${unit}`);
  box.replaceChildren(title);
  if (scene.judge) box.append(Object.assign(document.createElement('p'), { textContent: scene.judge(p, playedGuess()) }));
  box.append(list);
  if (scene.gap) box.append(Object.assign(document.createElement('p'), { textContent: scene.gap }));
  box.style.color = '';
  title.style.color = off === null || !agree ? '' : off < 0.05 ? 'var(--good)' : off > 0.5 ? 'var(--bad)' : '';
  box.hidden = false;
}

// --- picture ------------------------------------------------------------------------------------------------------------
const fit = () => { view = fits = fitView(home, ...size); };
/** The picture has another size. It shows the same middle at the same share of its size as before, so that a zoom stays as it was. Nothing in the world changes. */
function resized() {
  const was = fits;
  size = panel.size;
  if (!home) return;
  fits = fitView(home, ...size);
  view = { ...view, scale: view.scale * fits.scale / was.scale };
  paint();
}
/** As sharp as the screen, but never more than 12 million pixels: phones refuse a canvas of more than about 16. */
function ready(c, w, h, ratio = min(2.5, devicePixelRatio || 1, Math.sqrt(12e6 / (w * h)))) {
  if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
    c.width = Math.round(w * ratio);
    c.height = Math.round(h * ratio);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}
function marks() {
  if (edited) return [];
  const list = scene.marks?.(p, world, playedGuess()) ?? [], guess = guessOf();
  if (guess !== null && scene.flag) list.push(scene.flag(p, guess));
  return list;
}
function paint() {
  const [w, h] = size, c = ready(canvas, w, h);
  draw(c, world, { view, width: w, height: h, theme: lighting(scene), show: showing, picked, over: !aim?.end && act?.kind !== 'none' && aim?.body !== picked && world.bodies.includes(aim?.body) ? aim.body : null, keep, marks: marks(), look: pointer, lit: lit() });
  if (draft) sketch(c); else mark(c);
  handles(c);
  aside();
  if (!graph.hidden) plot();
  if (picked) reading();
}
/** So many pixels of the screen, in metres. A finger is as thick on a picture that is shown smaller. */
const near = pixels => pixels / (view.scale * panel.zoom);
const X = x => size[0] / 2 + (x - view.x) * view.scale, Y = y => size[1] / 2 - (y - view.y) * view.scale;
const whereIs = ([px, py]) => [view.x + (px - size[0] / 2) / view.scale, view.y - (py - size[1] / 2) / view.scale];
/** Where in the picture a pointer is. A picture larger than its room is shown smaller. */
const spot = event => [event.offsetX / panel.zoom, event.offsetY / panel.zoom], place = event => whereIs(spot(event));

// --- graphs -------------------------------------------------------------------------------------------------------------
// For something that turns about a fixed pin or rod the natural coordinate is its angle, for anything else where it is.
function coordinate(body) {
  const joint = world.joints.find(j => (j.kind === 'pin' || j.kind === 'rod') && (j.a === world.ground && j.b === body || j.b === world.ground && j.a === body));
  if (joint) {
    const [x, y] = pointOf(world.ground, joint.a === world.ground ? joint.la : joint.lb), dx = body.x - x, dy = body.y - y, d2 = dx * dx + dy * dy;
    if (d2 > 1e-8) return { q: Math.atan2(dx, -dy), v: (dx * body.vy - dy * body.vx) / d2, name: 'angle (rad)', rate: 'rate (rad/s)', turns: true };
  }
  const upright = abs(body.vx) < 1e-6 && world.springs.some(s => s.a === body || s.b === body);
  return upright ? { q: body.y, v: body.vy, name: 'height (m)', rate: 'velocity (m/s)' } : { q: body.x, v: body.vx, name: 'x (m)', rate: 'velocity (m/s)' };
}
const subject = () => picked ?? world.bodies.find(b => !b.still);
function measureUp() {
  if (graph.hidden) return;
  const kind = byId('which').value, body = subject();
  if (kind !== 'energy' && !body) return;
  if (kind === 'energy') record.push([world.time, world.energy()]);
  else record.push(kind === 'phase' ? [world.bodies.indexOf(body), coordinate(body)] : [world.time, kind === 'speed' ? hypot(body.vx, body.vy) : body.y]);
  record.at(-1).push(world.time);
  if (record.length > (kind === 'phase' ? 1500 : 600)) record.shift();
}
function plot() {
  const kind = byId('which').value, w = max(220, graph.parentElement.clientWidth), h = 190, c = ready(graph, w, h), t = theme(), pad = [46, 12, 24, 22];
  const ink = n => mix(t.colours[n], t.ink, t.glow === 'lighter' ? 0 : 0.3);
  c.clearRect(0, 0, w, h);
  c.font = `12px ${t.font}`;
  const inner = [pad[0], pad[1], w - 10, h - pad[2]];
  if (record.length < 2) { c.fillStyle = t.soft; c.textAlign = 'center'; c.fillText('Press Play', w / 2, h / 2); return; }
  let lines, x0, x1, xs;
  if (kind === 'energy') {
    const has = key => record.some(([, e]) => abs(e[key]) > 1e-9);
    lines = [['motion', 0], ['gravity', 1], ['springs', 3], ['water', 6], ['gas', 4], ['total', null]].filter(([key]) => key === 'total' || has(key)).map(([key, colour]) => {
      const base = key === 'total' || key === 'motion' ? 0 : record[0][1][key]; // only changes of the others mean anything
      const first = key === 'total' ? record[0][1].total - record[0][1].motion : base;
      return { name: key, colour: colour === null ? t.ink : ink(colour), ys: record.map(([, e]) => e[key] - first) };
    });
    xs = record.map(r => r[0]);
  } else if (kind === 'phase') {
    const { name, rate } = record.at(-1)[1];
    lines = [{ name: rate, colour: ink(1), ys: record.map(r => r[1].v) }];
    xs = record.map(r => r[1].q);
    lines[0].across = name;
  } else { lines = [{ name: kind === 'speed' ? 'speed (m/s)' : 'height (m)', colour: ink(1), ys: record.map(r => r[1]) }]; xs = record.map(r => r[0]); }
  x0 = min(...xs);
  x1 = max(...xs);
  let y0 = min(...lines.flatMap(l => l.ys)), y1 = max(...lines.flatMap(l => l.ys));
  if (kind === 'phase') { const a = max(abs(y0), abs(y1), 1e-3); [y0, y1] = [-a, a]; }
  if (!(x1 - x0 > 1e-6)) { x0 -= 0.5; x1 += 0.5; }
  if (!(y1 - y0 > 1e-6)) { y0 -= 0.5; y1 += 0.5; }
  const px = x => inner[0] + (x - x0) / (x1 - x0) * (inner[2] - inner[0]), py = y => inner[3] - (y - y0) / (y1 - y0) * (inner[3] - inner[1]);
  c.strokeStyle = t.line;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(inner[0], inner[1]); c.lineTo(inner[0], inner[3]); c.lineTo(inner[2], inner[3]);
  if (y0 < 0 && y1 > 0) { c.moveTo(inner[0], py(0)); c.lineTo(inner[2], py(0)); }
  c.stroke();
  c.fillStyle = t.soft;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  c.fillText(number(y1, 2), inner[0] - 5, inner[1] + 5);
  c.fillText(number(y0, 2), inner[0] - 5, inner[3] - 3);
  c.textBaseline = 'alphabetic';
  c.fillText(kind === 'phase' ? lines[0].across : 'time (s)', inner[2], h - 7);
  c.textAlign = 'left';
  c.fillText(number(x0, 3), inner[0], h - 7);
  let at = inner[0] + 8;
  for (const line of lines) {
    c.strokeStyle = c.fillStyle = line.colour;
    c.lineWidth = line.name === 'total' ? 2.5 : 1.7;
    c.beginPath();
    line.ys.forEach((y, i) => {
      const jump = kind === 'phase' && (record[i][0] !== record[i - 1]?.[0] || abs(xs[i] - xs[i - 1]) > PI);
      c[i && !jump ? 'lineTo' : 'moveTo'](px(xs[i]), py(y));
    });
    c.stroke();
    if (kind === 'phase') { c.beginPath(); c.arc(px(xs.at(-1)), py(line.ys.at(-1)), 4, 0, 7); c.fill(); }
    c.fillText(line.name, at, inner[1] + 2);
    at += c.measureText(line.name).width + 12;
  }
}
function reading() {
  const b = picked, v = hypot(b.vx, b.vy);
  byId('reading').textContent = b.still ? '' : `${number(b.m)} kg, ${number(v)} m/s, ${number(b.w)} rad/s, moving with ${number(b.m * v * v / 2 + b.inertia * b.w ** 2 / 2)} J.`;
}

// --- things picked and changed ------------------------------------------------------------------------------------------
const stuff = {
  wood: { name: 'Wood', density: 600, friction: 0.4, bounce: 0.3, colour: 0 }, steel: { name: 'Steel', density: 7800, friction: 0.3, bounce: 0.5, colour: 7 },
  rubber: { name: 'Rubber', density: 1100, friction: 0.9, bounce: 0.85, colour: 3 }, ice: { name: 'Ice', density: 917, friction: 0.02, bounce: 0.1, colour: '#cfeaf5' },
  glass: { name: 'Glass', density: 2500, friction: 0.3, bounce: 0.3, colour: 1, glass: 1.52, abbe: 45 }, cat: { name: 'Cat', density: 900, friction: 0.6, bounce: 0.4, colour: 0, face: 'cat' },
};
function save() {
  while (scrub?.short) catchUp();
  past.push(freeze(world));
  if (past.length > 40) past.shift();
  panel.buttons.undo.disabled = false;
}
function undo() {
  const last = past.pop();
  if (!last) return;
  if (last.of) {
    take({ ...last.of, world: last });
    back(last.whole);
    return;
  }
  const rest = past;
  begin(last);
  film.cut(last.time);
  past = rest;
  panel.buttons.undo.disabled = !past.length;
  touched(false);
}
/** All that a scene has gathered while it ran, to put back when somebody returns to it: its last seconds, its trails and its graph too. Nothing touches the old world meanwhile. */
const gathered = () => ({ world, keep, scrub, record, echo, picked, view: { ...view }, size, kind: byId('which').value, film: film.out(), judged: { gauge, found, told, scored, streak, measured } });
function back(it) {
  ({ world, keep, scrub, echo } = it);
  film.put(it.film);
  if (`${it.size}` === `${size}`) view = it.view;
  byId('which').value = it.kind;
  graph.hidden = !it.kind;
  pick(it.picked);
  record = it.record;
  ({ gauge, found, told, scored, streak, measured } = it.judged); // a problem goes on where it was, and counts as it would have
  if (!edited && (told || found !== undefined)) judge();
  listen();
}
/** Put another state in the place of this one, of another scene too: from a file, or when that is undone. What can be undone stays. */
function take(it) {
  if (act) { letGo(); act = draft = null; } // what a finger holds or draws belongs to what was here
  const rest = past, start = !it.edited && !it.world.time; // a problem at its start is still one to be solved
  scene = it.scene;
  p = { ...it.numbers };
  byId('guess').value = it.guess ?? '';
  own = '';
  sliders();
  words();
  begin(start ? null : it.world);
  if (start) world.bodies.forEach((b, i) => { b.given.trail = it.world.all.bodies[i]?.trail; }); // the one thing that can be set without changing the scene
  else scored = true; // what was begun elsewhere doesn't count
  film.clear();
  edited = it.edited;
  if (!start && !edited && world.bodies[scene.follow]) { // the picture has come along with it
    const { x, y } = planarWorld(scene.build(p, playedGuess())).bodies[scene.follow];
    keep.led = [x, y];
    follow();
  }
  running = Boolean(it.running);
  past = rest;
  panel.buttons.undo.disabled = !past.length;
  pack();
  buttons();
}
function touched(keeps = true) {
  edited = true;
  gauge = null;
  echo = ends = null;
  if (scrub) { film.cut(world.time); scrub = null; }
  film.changed();
  byId('verdict').hidden = true;
  if (keeps) panel.buttons.undo.disabled = !past.length;
  pack();
}
/** Change what is written about a body and build it again in its place, with everything that is fixed to it. */
function rewrite(body, change) {
  save();
  const now = freeze(world), at = world.bodies.indexOf(body);
  change(now.all.bodies[at], now.all);
  swap(thaw({ ...now, forces: null }, planarWorld));
  touched();
  pick(world.bodies[at] ?? null);
}
function pick(body) {
  picked = body && !body.given.unseen ? body : null;
  record = [];
  turns = !picked || picked.moves || open(picked) || picked.still && (it => it.stuck || it.stiff)(together(world, picked)) ? null : { zero: picked.a };
  tidy();
  inspect();
  if (picked) { panel.show(byId('thing')); reading(); } else byId('reading').textContent = '';
}
/** The numbers of what is picked. The world may be another one by the time a slider moves, so they all go by `picked`. */
function inspect() {
  const box = byId('thing'), body = picked;
  weigh = null;
  box.hidden = !picked;
  if (!picked) { box.replaceChildren(); return; }
  const title = Object.assign(document.createElement('h3'), { textContent: body.given.face === 'cat' ? 'This cat' : body.given.face === 'duck' ? 'This duck' : body.given.teeth ? `This wheel, ${body.given.teeth} teeth` : 'This piece' });
  const parts = [title];
  const button = (words, act, on) => { const it = Object.assign(document.createElement('button'), { textContent: words, onclick: act }); if (on !== undefined) it.setAttribute('aria-pressed', on); return it; };
  // A slider that changes the body at once. One drag of it is one step to undo.
  const tune = (id, name, low, high, value, act) => {
    let held = false;
    const it = control(id, name, '', low, high, 0.01, value, to => { if (!held) { save(); touched(); held = true; } act(to); pack(); });
    // A drag that ends where it began gives no `change`, so the next one starts afresh by itself.
    for (const start of ['pointerdown', 'change']) it.querySelector('input').addEventListener(start, () => { held = false; });
    return it;
  };
  if (!body.still) {
    const log = Math.log10(body.m);
    parts.push(control('t-mass', 'Mass', 'kg', Number((log - 2).toFixed(2)), Number((log + 2).toFixed(2)), 0.01, log, () => {}));
    const slide = parts.at(-1), input = slide.querySelector('input'), out = slide.querySelector('output');
    const tell = () => { out.value = `${number(10 ** input.valueAsNumber)} kg`; };
    let taken = false;
    input.oninput = () => { taken = true; tell(); };
    input.addEventListener('pointerdown', () => { taken = true; }); // it stays under the finger
    for (const end of ['pointerup', 'pointercancel', 'blur']) input.addEventListener(end, () => { taken = false; }); // a drag that ends where it began gives no `change`
    input.onchange = () => { taken = false; rewrite(picked, it => { it.inertia *= 10 ** input.valueAsNumber / it.mass; it.mass = 10 ** input.valueAsNumber; }); };
    tell();
    weigh = () => { // rockets, snowballs and raindrops change their mass on the way
      const now = Math.log10(picked?.m);
      if (taken || !Number.isFinite(now) || abs(now - input.valueAsNumber) < 0.006) return;
      if (now < Number(input.min)) input.min = now; else if (now > Number(input.max)) input.max = now;
      input.value = now;
      tell();
    };
  }
  for (const [key, name, low, high] of [['friction', 'Friction', 0, 1.2], ['bounce', 'Bounce', 0, 1]]) {
    parts.push(tune(`t-${key}`, name, low, high, body[key] ?? 0, value => { picked[key] = picked.given[key] = value; }));
  }
  const row = Object.assign(document.createElement('div'), { className: 'row ticks' });
  const clear = body.given.glass;
  if (!body.parts.some(part => part.kind === 'half' || part.kind === 'arc')) row.append(button(clear ? 'Not glass' : 'Glass', () => rewrite(picked, it => { if (clear) { delete it.glass; delete it.abbe; } else { it.glass = 1.52; it.abbe = 45; } })), button('Trail', () => { if (picked.given.trail) { delete picked.given.trail; keep.trails?.delete(picked); } else picked.given.trail = true; pick(picked); }, Boolean(body.given.trail)));
  parts.push(row);
  if (clear) parts.push(tune('t-index', 'Refractive index', 1, 2.5, clear, value => { picked.given.glass = value; }));
  box.replaceChildren(...parts);
}
/** The buttons for what is picked, over the picture. */
const piece = Object.assign(document.createElement('div'), { className: 'piece', hidden: true });
piece.setAttribute('role', 'group');
piece.setAttribute('aria-label', 'This piece');
document.querySelector('.stage').append(piece);
function tidy() {
  piece.hidden = !picked;
  if (!picked) { piece.replaceChildren(); return; }
  const button = (words, title, act) => { const it = Object.assign(document.createElement('button'), { type: 'button', textContent: words, title, onclick: () => act(picked) }); return it; };
  const ground = picked.moves || open(picked);
  piece.replaceChildren(...ground ? [] : [button(picked.still ? 'Let it move' : 'Nail it down', '', body => rewrite(body, it => { if (body.still) { delete it.fixed; it.density ??= 600; it.friction ??= 0.4; } else it.fixed = true; }))],
    ...ground ? [] : [button('Copy', '', copy)], button('Remove', 'Delete', erase), button('Done', 'Esc', () => pick(null)));
}
let side = '';
/** They stand where the picked thing is not. */
function aside() {
  if (!picked) return;
  const low = Y((picked.y0 + picked.y1) / 2) < 0.4 * size[1] ? 'low' : '';
  if (low !== side) piece.classList.toggle('low', (side = low) === 'low');
}
function erase(thing) {
  save();
  world.remove(thing);
  if (picked === thing) pick(null);
  touched();
}
function copy(body) {
  save();
  const it = structuredClone(world.describe().bodies[world.bodies.indexOf(body)]);
  delete it.name;
  const size = step(), aside = [0.3 * (body.x1 - body.x0) + 0.1, 1.1 * min(2, body.y1 - body.y0)].map(v => size ? Math.ceil(v / size) * size : v);
  it.at = [it.at[0] + aside[0], it.at[1] + aside[1]];
  if (!body.still) it.v = [0, 0];
  const made = world.addBody(it);
  touched();
  pick(made);
}
/** Whatever lies near a point that isn't a body: a spring, rope, rod, pin or lamp. */
function linkAt(x, y) {
  const reach = near(9);
  const off = ([ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return hypot(x - ax - t * dx, y - ay - t * dy); };
  const lamp = world.lamps.find(it => { const at = it.body === undefined || it.body === null ? it.at : pointOf(world.find(it.body), it.at); return hypot(x - at[0], y - at[1]) < 3 * reach; });
  if (lamp) return lamp;
  return [...world.joints.filter(j => j.kind === 'pin' || j.kind === 'weld').map(j => [hypot(x - pointOf(j.b, j.lb)[0], y - pointOf(j.b, j.lb)[1]), j]),
    ...world.springs.map(s => [off(pointOf(s.a, s.la), pointOf(s.b, s.lb)), s]), ...world.joints.filter(j => j.kind === 'rod').map(j => [off(pointOf(j.a, j.la), pointOf(j.b, j.lb)), j]),
    ...world.joints.filter(j => j.kind === 'rope').flatMap(j => j.spans.map(s => [off(s.p, s.q), j]))].filter(it => it[0] < reach).sort((a, b) => a[0] - b[0])[0]?.[1];
}

// --- tools --------------------------------------------------------------------------------------------------------------
const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const tools = {
  grab: ['Grab', '<path d="M8 12V6.5a1.5 1.5 0 013 0V11m0-5.5a1.5 1.5 0 013 0V11m0-4a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-.5a6 6 0 01-4.7-2.3L4 14.500a1.500 1.500 0 012.300-1.900L8 14"/>', 'Drag anything: things, ramps and tanks, and the pivots and ends that hold the rest. Click one for its numbers and a knob to turn it. Drag the background to move the picture, scroll or pinch to zoom.'],
  ball: ['Ball', '<circle cx="12" cy="12" r="7.500"/>', 'Press where the middle goes and drag out to the rim.'],
  box: ['Box', '<rect x="4.500" y="7" width="15" height="10" rx="1"/>', 'Drag from one corner to the other.'],
  shape: ['Shape', '<path d="M5 16l3-10 6 3 5-2-2 11z"/>', 'Draw an outline by hand. It closes by itself.'],
  spring: ['Spring', '<path d="M12 3v2l-4 2 8 3-8 3 8 3-4 2v3"/>', 'Drag from one thing to another. Open ground holds it too.'],
  rod: ['Rod', '<path d="M6.500 17.500l11-11"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/>', 'Drag from one thing to another. A rod keeps its length.'],
  rope: ['Rope', '<path d="M5 4c0 6 5 4 6 8s-3 8 8 8"/>', 'Drag from one thing to another. A rope only pulls.'],
  pin: ['Pin', '<circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>', 'Click on one thing to pin it to the ground, or where two overlap to pin them together.'],
  motor: ['Motor', '<path d="M19 12a7 7 0 11-2.300-5.200M17 3v4h-4"/>', 'Click on a pinned thing to drive it. Click again to turn it round, and once more to stop.'],
  water: ['Water', '<path d="M4 9c2.700-3 5.300 3 8 0s5.300 3 8 0M4 15c2.700-3 5.300 3 8 0s5.300 3 8 0"/>', 'Drag a tank of water. Its walls come with it.'],
  light: ['Light', '<path d="M4 9h7v6H4zM11 12h9M17 8.500l3 3.500-3 3.500"/>', 'Press where the lamp goes and drag the way it shines. Glass and water bend its light.'],
  rub: ['Remove', '<path d="M6 7h12M10 7V5h4v2M8 7l1 12h6l1-12"/>', 'Click on what should go.'],
};
byId('tools').innerHTML = Object.entries(tools).map(([key, [name, path]]) => `<button data-tool="${key}" aria-pressed="${key === tool}">${icon(path)}${name}</button>`).join('');
byId('made').innerHTML = Object.entries(stuff).map(([key, { name }]) => `<option value="${key}">${name}</option>`).join('');
byId('snap').innerHTML = `${ICONS.snap}Snap`;
byId('made').onchange = event => { made = event.target.value; };
byId('tools').onclick = event => { const to = event.target.closest('[data-tool]')?.dataset.tool; if (to) use(to); };
// --- snapping -----------------------------------------------------------------------------------------------------------
const SNAP = 'cmkit-sandbox-snap';
function snapping(yes) {
  showing.snap = yes;
  byId('snap').setAttribute('aria-pressed', yes);
  landAgain();
}
byId('snap').onclick = () => {
  snapping(!showing.snap);
  try { localStorage.setItem(SNAP, showing.snap ? 'on' : ''); } catch { /* it lasts for this page */ }
  byId('hint').textContent = showing.snap ? 'What you build now lands on the grid, and so does what you move while the time stands still. Hold Alt for the opposite.' : tools[tool][2];
};
try { snapping(localStorage.getItem(SNAP) === 'on'); } catch { /* no storage here */ }
let other = false; // Alt is down
/** Alt goes down or up, with the pointer at rest too. What is being drawn follows at once. */
function turnAbout(event) {
  if (other === event.altKey) return;
  other = event.altKey;
  landAgain();
}
/** What is being drawn follows when snapping goes on or off, or the picture is zoomed, on the way. A click stays one. */
function landAgain() {
  if (!draft || !act?.moved) return;
  const at = whereIs(pointer);
  draft.to = land(at, draft.from);
  draft.off = movable(...at) ?? null;
}
for (const type of ['keydown', 'keyup']) addEventListener(type, turnAbout);
addEventListener('blur', () => turnAbout({ altKey: false }));
/** How far apart the places to snap to are, or 0 for no snapping. */
const step = () => showing.snap !== other ? stepAt(view.scale) : 0;
/** Whether a body is open ground, a wall or a floor without an end. */
const open = body => body.parts.some(part => part.kind === 'half');
/** The middle of a thing, or null for open ground, which has none. */
const middleOf = body => open(body) ? null : [body.x, body.y];
/** Where what is being drawn would start or end for a pointer at [x, y]. */
function land(at, from = null) {
  const size = step();
  if (!size || tool === 'shape' || tool === 'grab' || tool === 'rub' || tool === 'motor') return at;
  if (tool === 'pin') { const body = lying(...at).at(-1); return body ? gripAt(at, size, near(10), middleOf(body), (x, y) => lying(...at).every(b => hits(b, x, y, 0))) : toGrid(at, size); }
  if (['spring', 'rod', 'rope'].includes(tool)) { const body = movable(...at); return gripAt(at, size, near(10), body ? middleOf(body) : null, (x, y) => body ? hits(body, x, y, 0) : !movable(x, y)); }
  if (!from) return toGrid(at, size);
  return tool === 'box' || tool === 'water' ? cornerOf(from, at, size) : tool === 'light' ? turnedTo(from, at) : at;
}
function use(name) {
  tool = name;
  draft = null;
  for (const button of document.querySelectorAll('[data-tool]')) button.setAttribute('aria-pressed', button.dataset.tool === tool);
  byId('hint').textContent = tools[tool][2];
  if (view) point();
}
const material = () => Object.fromEntries(Object.entries(stuff[made]).filter(([key]) => key !== 'name'));
function sketch(c) {
  const t = lighting(scene), { from, to, points } = draft, grid = step();
  c.strokeStyle = t.ink;
  c.lineWidth = 2;
  c.setLineDash([6, 5]);
  c.beginPath();
  if (tool === 'ball') c.arc(X(from[0]), Y(from[1]), (grid ? radiusOf(from, to, grid) : hypot(to[0] - from[0], to[1] - from[1])) * view.scale, 0, 7);
  else if (tool === 'box' || tool === 'water') c.rect(X(min(from[0], to[0])), Y(max(from[1], to[1])), abs(to[0] - from[0]) * view.scale, abs(to[1] - from[1]) * view.scale);
  else if (tool === 'shape') points.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](X(q[0]), Y(q[1])));
  else { c.moveTo(X(from[0]), Y(from[1])); c.lineTo(X(to[0]), Y(to[1])); }
  c.stroke();
  c.setLineDash([]);
  if (!grid || tool === 'shape') return;
  c.font = `600 14px ${t.font}`;
  c.textAlign = 'left';
  c.textBaseline = 'bottom';
  c.lineWidth = 4;
  c.strokeStyle = t.paper;
  c.fillStyle = t.ink;
  const words = sizeIn(tool, from, to, grid), at = [min(pointer[0] + 14, size[0] - 90), max(pointer[1] - 10, 18)];
  c.strokeText(words, ...at);
  c.fillText(words, ...at);
}
/** What can be taken hold of besides the things themselves: the end on the ground under the pointer, and the knob that turns what is picked. */
function handles(c) {
  const t = lighting(scene), end = act?.kind === 'set' ? act.end && act.moved && endsOf(world).find(it => it.list === act.end.list && it.index === act.end.index && it.key === act.end.key) : aim?.end, top = knob();
  c.save();
  c.strokeStyle = t.ink;
  c.lineWidth = 2.5;
  if (tool === 'grab' && !running) for (const { kind, at } of ends ??= endsOf(world)) if (!['slide', 'gas'].includes(kind)) { // where the time stands still there is a dot on each
    c.beginPath();
    c.arc(X(at[0]), Y(at[1]), 4, 0, 7);
    c.fillStyle = t.paper;
    c.fill();
    c.lineWidth = 1.5;
    c.stroke();
  }
  c.lineWidth = 2.5;
  if (end) { c.beginPath(); c.arc(X(end.at[0]), Y(end.at[1]), 10, 0, 7); c.stroke(); }
  if (top) {
    const [x, y] = [X(top[0]), Y(top[1])], a = Math.atan2(y - Y(picked.y), x - X(picked.x));
    c.lineWidth = 1.5;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.moveTo(X(picked.x), Y(picked.y));
    c.lineTo(x - 11 * Math.cos(a), y - 11 * Math.sin(a));
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.arc(x, y, 11, 0, 7);
    c.fillStyle = act?.kind === 'turn' ? t.ink : t.paper;
    c.fill();
    c.stroke();
    // An arrow that goes round.
    c.strokeStyle = c.fillStyle = act?.kind === 'turn' ? t.paper : t.ink;
    c.beginPath();
    c.arc(x, y, 5, -0.4, 4.3);
    c.stroke();
    c.beginPath();
    c.moveTo(x + 8, y - 3.5); c.lineTo(x + 2, y - 3); c.lineTo(x + 5.5, y + 1.5);
    c.fill();
  }
  c.restore();
}
/** A ring where the next press would start. */
function mark(c) {
  if (!step() || ['grab', 'rub', 'motor', 'shape'].includes(tool) || !hovering) return;
  const [x, y] = land(whereIs(pointer));
  c.strokeStyle = lighting(scene).ink;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(X(x), Y(y), 5, 0, 7);
  c.stroke();
}
const lying = (x, y) => world.bodies.filter(b => !b.given.unseen && !b.ghost && hits(b, x, y, 0));
const movable = (x, y, slack = 6) => { const near6 = near(slack); return world.bodies.findLast(b => !b.given.unseen && !b.still && hits(b, x, y, 0)) ?? world.bodies.findLast(b => !b.given.unseen && !(b.still && b.ghost) && hits(b, x, y, near6)); };
const hits = (b, x, y, slack) => world.at(x, y) === b || (() => { const others = world.bodies; world.bodies = [b]; const hit = world.at(x, y, slack); world.bodies = others; return hit === b; })();
const endAt = (x, y, body = movable(x, y)) => { if (!body) return { at: [x, y] }; const [a, b] = localPoint(body, x, y); return { body, at: [a + body.centre[0], b + body.centre[1]] }; };
/** Fewer corners on a line drawn by hand (Douglas and Peucker). */
function simpler(points, tolerance) {
  if (points.length < 3) return points;
  const [[ax, ay], [bx, by]] = [points[0], points.at(-1)], size = hypot(bx - ax, by - ay);
  let far = 0, at = 0;
  points.forEach(([x, y], i) => { const d = size > 1e-9 ? abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / size : hypot(x - ax, y - ay); if (d > far) { far = d; at = i; } });
  return far > tolerance ? [...simpler(points.slice(0, at + 1), tolerance).slice(0, -1), ...simpler(points.slice(at), tolerance)] : [points[0], points.at(-1)];
}
function finish() {
  const { from, to, points, on } = draft, d = hypot(to[0] - from[0], to[1] - from[1]), least = near(8), size = step();
  const last = draft.off;
  draft = null;
  let body = null;
  const adding = act => { save(); try { act(); touched(); } catch (error) { undo(); byId('hint').textContent = `That one doesn’t work: ${error.message}.`; } };
  if (tool === 'ball') adding(() => { body = world.addBody({ shape: { disc: size ? radiusOf(from, to, size) : max(d, 2 * least) }, at: from, ...material() }); });
  else if (tool === 'box' && d > least) adding(() => { body = world.addBody({ shape: { box: [max(least, abs(to[0] - from[0])), max(least, abs(to[1] - from[1]))] }, at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], ...material() }); });
  else if (tool === 'shape' && points.length > 3) {
    const rough = simpler([...points, points[0]], size ? 0.5 * size : near(3)).slice(0, -1), polygon = size ? outlineOn(rough, size) : rough;
    if (!polygon.length) { byId('hint').textContent = 'That outline is too small for the grid. Zoom in, or draw a larger one.'; return; }
    adding(() => { body = world.addBody({ shape: { polygon }, at: [0, 0], ...material() }); });
  }
  else if (tool === 'water' && (size ? min(abs(to[0] - from[0]), abs(to[1] - from[1])) > 0.5 * size : d > 3 * least)) adding(() => {
    const x = [min(from[0], to[0]), max(from[0], to[0])], y = [min(from[1], to[1]), max(from[1], to[1])], w = x[1] - x[0], h = y[1] - y[0], wide = max(0.05, 0.03 * w);
    for (const [at, box] of [[[x[0] - wide / 2, y[0] + 0.6 * h], [wide, 1.2 * h]], [[x[1] + wide / 2, y[0] + 0.6 * h], [wide, 1.2 * h]], [[(x[0] + x[1]) / 2, y[0] - wide / 2], [w + 2 * wide, wide]]]) world.addBody({ shape: { box }, at, fixed: true, friction: 0.4 });
    world.addPool({ x, bottom: y[0], level: y[1] });
  });
  else if (tool === 'light' && d > least) adding(() => { world.lamps.push({ at: from, angle: Math.atan2(to[1] - from[1], to[0] - from[0]) }); });
  else if (['spring', 'rod', 'rope'].includes(tool) && d > least) {
    const a = endAt(...from, on), b = endAt(...to, last);
    if (a.body === b.body) { byId('hint').textContent = 'Both ends are on the same thing. Try from one to another.'; return; }
    adding(() => {
      if (tool === 'spring') { const m = min(a.body?.m || Infinity, b.body?.m || Infinity); world.addSpring({ a, b, k: Number.isFinite(m) ? 60 * m : 100, damping: Number.isFinite(m) ? 0.4 * m : 1 }); } else if (tool === 'rod') world.addJoint({ kind: 'rod', a, b });
      else world.addJoint({ kind: 'rope', through: [a, b] });
    });
  }
  if (body) pick(body);
}
function press(x, y) {
  const under = lying(x, y);
  if (tool === 'rub') {
    const link = linkAt(x, y), body = movable(x, y);
    if (world.lamps.includes(link)) { save(); world.lamps = world.lamps.filter(it => it !== link); touched(); } else if (link || body) erase(link ?? body);
  } else if (tool === 'pin') {
    const top = under.at(-1);
    if (!top) { byId('hint').textContent = 'Click on something to pin it.'; return; }
    save();
    world.addJoint({ kind: 'pin', a: under.length > 1 ? { body: under.at(-2) } : {}, b: { body: top }, at: land([x, y]) });
    touched();
  } else if (tool === 'motor') {
    const body = under.findLast(b => !b.still);
    if (!body) return;
    save();
    const motor = world.motors.find(it => it.body === body), was = motor?.speed ?? 0;
    if (motor) world.motors = world.motors.filter(it => it !== motor);
    if (was >= 0) world.addMotor({ body, speed: was ? -was : 4, torque: 40 * max(0.2, body.inertia) + 2 * body.m });
    touched();
  }
}

// --- pointers -----------------------------------------------------------------------------------------------------------
const fingers = new Map();
let act = null, touching = false, aim = null; // `aim` is what a press would take hold of
/** What a hand takes hold of at a place: a lamp, an end on the ground, or a body. Open ground gives nothing, and then the picture moves. */
function under(x, y) {
  const lamp = linkAt(x, y), body = movable(x, y, touching ? 14 : 6);
  if (world.lamps.includes(lamp)) return { kind: 'lamp', lamp, body };
  // The axle in the middle of a wheel leaves most of the wheel to turn it by.
  const wheel = body && !body.still && body.parts.every(part => part.kind === 'disc') ? 0.35 * (body.x1 - body.x0) : Infinity;
  const end = endNear(ends ??= endsOf(world), [x, y], min(near(touching ? 18 : 10), wheel));
  if (end && !(body && !body.still && hypot(body.x - end.at[0], body.y - end.at[1]) > wheel)) return { kind: 'set', end, body };
  if (!body || open(body)) return null;
  return body.still ? { kind: 'set', body } : { kind: 'hold', body };
}
/** The knob that turns what is picked, in metres, or null where there is nothing to turn. */
function knob() {
  if (!picked || tool !== 'grab' || !turns) return null;
  const reach = hypot(picked.x1 - picked.x0, picked.y1 - picked.y0) / 2, long = min(reach, 0.3 * min(...size) / view.scale) + near(30);
  return [picked.x - long * Math.sin(picked.a - turns.zero), picked.y + long * Math.cos(picked.a - turns.zero)];
}
let turns = null; // for what is picked: where its knob started
canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('pointerdown', event => {
  if (event.button > 2) return;
  canvas.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, spot(event));
  if (fingers.size === 2) { letGo(); draft = null; act = { kind: 'pinch', apart: spread(), middle: middle(), view: { ...view } }; return; }
  if (fingers.size > 2) return;
  arrive();
  const [x, y] = place(event), top = knob();
  touching = event.pointerType === 'touch';
  pointer = spot(event);
  other = event.altKey;
  hovering = true;
  act = { kind: 'press', x, y, at: pointer, moved: false };
  if (event.button) Object.assign(act, { kind: 'pan', view: { ...view }, quiet: true }); // the right or middle button moves the picture with every tool
  else if (tool === 'grab') {
    if (top && hypot(x - top[0], y - top[1]) < near(touching ? 24 : 14)) Object.assign(act, { kind: 'turn', body: picked });
    else {
      const it = aim = under(x, y);
      if (!it) Object.assign(act, { kind: 'pan', body: movable(x, y) ?? null, view: { ...view } }); // open ground has numbers too
      else Object.assign(act, it, it.kind === 'lamp' ? { end: hypot(x - it.lamp.at[0], y - it.lamp.at[1]) > near(12) } : it.kind === 'hold' ? { local: localPoint(it.body, x, y) } : {});
    }
  } else if (!['pin', 'rub', 'motor'].includes(tool)) { act.kind = 'draw'; const from = land([x, y]); draft = { from, to: from, points: [[x, y]], on: movable(x, y) ?? null, off: null }; }
  point();
});
/** The pointer says what it would do. */
function point() {
  const top = knob(), at = whereIs(pointer);
  if (!act) aim = tool === 'grab' && hovering && !(top && hypot(at[0] - top[0], at[1] - top[1]) < near(14)) ? under(...at) : null;
  canvas.style.cursor = act && act.kind !== 'draw' && act.kind !== 'press' ? 'grabbing' : tool !== 'grab' ? 'crosshair' : aim || top && hypot(at[0] - top[0], at[1] - top[1]) < near(14) ? 'grab' : 'default';
}
let hovering = false;
const spread = () => { const [a, b] = [...fingers.values()]; return hypot(a[0] - b[0], a[1] - b[1]); };
const middle = () => { const [a, b] = [...fingers.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
canvas.addEventListener('pointermove', event => {
  pointer = spot(event);
  other = event.altKey;
  hovering = true;
  if (!act) { touching = event.pointerType === 'touch'; point(); }
  if (!act || !fingers.has(event.pointerId)) return;
  fingers.set(event.pointerId, pointer);
  if (act.kind === 'pinch') {
    if (fingers.size < 2) return;
    const m = middle(), was = act.view, scale = max(2, min(4000, was.scale * spread() / act.apart));
    const wx = was.x + (act.middle[0] - size[0] / 2) / was.scale, wy = was.y - (act.middle[1] - size[1] / 2) / was.scale;
    view = { scale, x: wx - (m[0] - size[0] / 2) / scale, y: wy + (m[1] - size[1] / 2) / scale };
    return;
  }
  const [x, y] = place(event);
  if (!act.moved && hypot(pointer[0] - act.at[0], pointer[1] - act.at[1]) < 4 / panel.zoom) return;
  if (!act.moved) { act.moved = true; if (act.kind === 'hold') hold(); if (act.kind === 'lamp') { save(); touched(); world.held = true; } if (act.kind === 'set' || act.kind === 'turn') carry(); }
  if (act.kind === 'pan') view = { ...act.view, x: act.view.x - (pointer[0] - act.at[0]) / view.scale, y: act.view.y + (pointer[1] - act.at[1]) / view.scale };
  else if (act.kind === 'lamp') { const { lamp } = act; const size = step(), angle = Math.atan2(y - lamp.at[1], x - lamp.at[0]); if (act.end || event.shiftKey) lamp.angle = size ? turned(angle) : angle; else lamp.at = size ? toGrid([x, y], size) : [x, y]; } else if (act.kind === 'draw') { landAgain(); if (tool === 'shape') draft.points.push([x, y]); } else if (act.kind === 'hold') drag(x, y); else if (act.kind === 'set') set(x, y); else if (act.kind === 'turn') turn(x, y);
});
function hold() {
  film.changed();
  if (!edited || !running) { save(); touched(); } // a grip changes the course of things, so the problem no longer measures
  act.hand = { ...gripOf(world, act.body, act.local), x: act.x, y: act.y, stiff: 14 };
  if (running) world.hands.push(act.hand);
}
function drag(x, y) {
  const { hand, body } = act;
  hand.x = x;
  hand.y = y;
  if (running) { if (!world.hands.includes(hand)) world.hands.push(hand); return; }
  // While the time stands still a thing goes where it is put, and what is joined to it follows.
  world.hands = [];
  const [px, py] = pointOf(body, act.local), grid = step(), dx = x - px, dy = y - py;
  const [mx, my] = grid ? nudgeOnto({ parts: body.parts, x: body.x + dx, y: body.y + dy, x0: body.x0 + dx, y0: body.y0 + dy }, grid) : [0, 0];
  if (hypot(dx + mx, dy + my) < 1e-9 || act.stays?.[0] === x && act.stays[1] === y) return;
  const was = world.bodies.map(b => [b.x, b.y, b.a]), far = hypot(dx + mx, dy + my), left = world.pull(body, act.local, [x + mx, y + my]);
  act.stays = left > far * 0.999 ? [x, y] : null; // it can come no nearer
  world.bodies.forEach((b, i) => { if (!b.still && (b.x !== was[i][0] || b.y !== was[i][1] || b.a !== was[i][2])) b.vx = b.vy = b.w = 0; });
  if (left > far * 0.999 && far > near(20) && !act.told) { act.told = true; byId('hint').textContent = 'What it is joined to holds it there. Drag a pivot to move it all.'; }
}
/** Take hold of something that stands still, or of the knob. The time waits until it is let go. */
function carry() {
  const loose = act.kind === 'turn' && !act.body.still, now = freeze(world);
  if (!loose) act.group = together(world, act.end ?? act.body, now.all);
  if (act.group?.stuck) { byId('hint').textContent = act.group.stuck; act.kind = 'none'; return; }
  save();
  act.from = past.at(-1);
  touched(false);
  if (loose) { act.local = localPoint(act.body, ...knob()); act.joined = world.joints.some(j => j.places?.some(p => p.body === act.body) || j.a === act.body || j.b === act.body); return; }
}
/** Try the world with something moved from where it was. If that would tear a joint, it stays where it still held. */
function attempt(all) {
  const next = thaw(act.from, planarWorld, all), index = world.bodies.indexOf(act.body);
  if (next.settle() > 1e-6) { byId('hint').textContent = 'What is joined to it can’t reach any further.'; return; }
  const edits = edited;
  swap(next);
  edited = edits;
  act.body = world.bodies[index];
  aim = null;
}
function set(x, y) {
  let dx = x - act.x, dy = y - act.y;
  const grid = step(), { end } = act;
  if (grid && end) [dx, dy] = toGrid([end.at[0] + dx, end.at[1] + dy], grid).map((v, i) => v - end.at[i]);
  else if (grid) { const b = act.start ??= { parts: act.body.parts, x: act.body.x, y: act.body.y, x0: act.body.x0, y0: act.body.y0 }, by = nudgeOnto({ parts: b.parts, x: b.x + dx, y: b.y + dy, x0: b.x0 + dx, y0: b.y0 + dy }, grid); dx += by[0]; dy += by[1]; }
  attempt(shifted(act.from.all, act.group, [dx, dy]));
}
function turn(x, y) {
  const { body } = act, grid = step(), raw = Math.atan2(y - body.y, x - body.x) - PI / 2 + turns.zero, angle = grid ? turned(raw) : raw;
  if (body.still) { attempt(turnedAbout(act.from.all, act.group, [body.x, body.y], angle - (act.first ??= body.a))); return; }
  if (act.joined) { const d = hypot(...act.local), a = grid ? angle - turns.zero + PI / 2 : Math.atan2(y - body.y, x - body.x); world.pull(body, act.local, grid ? [body.x + d * Math.cos(a), body.y + d * Math.sin(a)] : [x, y]); } else { body.a = angle; world.changed(); world.settle(); }
  body.w = 0;
}
function letGo() { if (act?.hand) world.hands = world.hands.filter(it => it !== act.hand); }
function lift(event) {
  if (!fingers.delete(event.pointerId)) return;
  if (!act) return;
  if (act.kind === 'pinch') { if (!fingers.size) act = null; return; }
  letGo();
  if (act.moved && (['lamp', 'set', 'turn'].includes(act.kind) || act.hand && !running)) { film.changed(); pack(); } // the link has where it ended
  if (event.type === 'pointerup') {
    if (act.kind === 'draw') { if (act.moved || tool === 'ball') finish(); } else if (act.kind === 'press') press(act.x, act.y);
    else if (!act.moved && !act.quiet && act.kind !== 'lamp' && act.kind !== 'turn') pick(act.body ?? null);
  }
  if (act.kind === 'draw') draft = null;
  act = null;
  point();
}
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointerleave', () => { hovering = false; if (!act) aim = null; });
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const [px, py] = spot(event), [x, y] = place(event), scale = max(2, min(4000, view.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015))));
  view = { scale, x: x - (px - size[0] / 2) / scale, y: y + (py - size[1] / 2) / scale };
  landAgain();
}, { passive: false });
canvas.addEventListener('dblclick', () => { if (tool === 'grab') fit(); });

// --- buttons ------------------------------------------------------------------------------------------------------------
const buttons = () => panel.playing(running);
function play() {
  arrive();
  if (!running && scene.tries && !edited && told && !scrub) begin(); // play the guess again
  running = !running;
  before = performance.now();
  buttons();
}
const again = () => { edited = false; own = ''; begin(); running = scene.group === 'Wild' && running; buttons(); };
const single = () => { arrive(); running = false; for (let i = 0; i < 10; i++) tick(); keepUp(keep, world, 0.01); measureUp(); buttons(); };
byId('nudge').onclick = nudge;
byId('shuffle').onclick = () => { p = shuffled(scene); byId('guess').value = ''; edited = false; own = ''; sliders(); running = false; begin(); words(); buttons(); };
byId('guess').oninput = () => { if (scene.tries && !edited) { running = false; begin(); buttons(); } };
byId('guess').onkeydown = event => { if (event.key === 'Enter' && !running) play(); };
for (const key of ['velocity', 'forces']) byId(`show-${key}`).onclick = event => { showing[key] = !showing[key]; event.target.setAttribute('aria-pressed', showing[key]); };
byId('which').onchange = event => { graph.hidden = !event.target.value; record = []; if (!graph.hidden) measureUp(); };
const go = way => { const i = scenes.indexOf(scene); load(scenes[(i + way + scenes.length) % scenes.length].id); };
root.addEventListener('keydown', event => {
  if (event.target.matches('input:not([type="range"]), select, summary') || event.ctrlKey || event.metaKey || event.altKey) return;
  if ((event.key === 'Delete' || event.key === 'Backspace') && picked) { event.preventDefault(); erase(picked); } else if (event.key === 'Escape') { draft = null; if (tool !== 'grab') use('grab'); else pick(null); }
});

// --- the gallery --------------------------------------------------------------------------------------------------------
function still(picture, it) {
  const q = starting(it), tried = it.first?.(q) ?? 0, small = planarWorld(it.build(q, tried)), c = picture.getContext('2d'), its = it.view(q, tried);
  draw(c, small, { view: fitView(its, 400, 250), width: 400, height: 250, theme: lighting(it), show: { grid: false } });
}
const all = gallery(byId('gallery'), { scenes, groups, still, now: () => scene, load: it => { load(it.id); canvas.focus({ preventScroll: true }); }, kind: it => it.group === 'Wild' ? 'To play with' : it.group });

// --- links --------------------------------------------------------------------------------------------------------------
// What was built by hand goes into the link too, squeezed. Too long a link breaks in some mail programs, so there is a limit.
// It has the very moment that is shown while the time stands still, and one of less than a second ago while it runs.
let changes = 0, packing = false, packed = {};
const pack = () => { changes++; };
/** Not on the way to another time, and nothing in a hand that time doesn't tell of. */
const settled = () => wanted === null && !scrub?.short && !(act?.moved && (['lamp', 'set', 'turn'].includes(act.kind) || act.kind === 'hold' && !running));
const fresh = now => settled() && packed.changes === changes && (packed.time === world.time || running && now - packed.at < 700);
async function keepLink(now) {
  if (!edited || packing || !settled() || now - (packed.at ?? -Infinity) < (running ? 500 : 100) || packed.changes === changes && packed.time === world.time) return;
  packing = true;
  const it = { changes, time: world.time, at: now }, plain = JSON.stringify({ ...freeze(world), forces: undefined, way: undefined }, (key, value) => typeof value === 'number' ? Number(value.toPrecision(7)) : value);
  let text = '';
  try {
    const bytes = new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    for (const byte of bytes) text += String.fromCharCode(byte);
    text = btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch { text = null; }
  own = text;
  packed = it;
  packing = false;
}
async function unpack(text) {
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const plain = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  if (plain.length > LARGEST) throw new Error('too large');
  const it = JSON.parse(plain);
  return sound(it.all ? it : { all: it, time: 0 }, scene, p); // the first links had only what is there
}
const link = () => new URLSearchParams({ scene: scene.id, ...Object.fromEntries(Object.entries(p).map(([key, value]) => [`n-${key}`, value])), ...panel.link(), ...(edited && own ? { own } : {}) }).toString();
const tooMuch = () => edited && (!fresh(performance.now()) ? 'One moment, and try again' : own === null ? 'This browser can’t pack what you built' : own.length > 7000 ? 'This one is too big for a link' : '');

// --- files --------------------------------------------------------------------------------------------------------------
let quiet = 0;
/** A few words over the picture, for a moment. */
function say(words) {
  const it = byId('news');
  it.textContent = words;
  it.classList.add('on');
  clearTimeout(quiet);
  quiet = setTimeout(() => it.classList.remove('on'), 4000);
}
/** Gives the visitor a file. A page inside another one may have its own way, `labSave`, which says whether the file was kept. */
async function give(name, text) {
  const blob = new Blob([text], { type: 'application/json' });
  if (globalThis.labSave) return globalThis.labSave(name, blob);
  const it = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(it);
  it.click();
  it.remove();
  setTimeout(() => URL.revokeObjectURL(it.href), 60000);
  return true;
}
/** All that there is, at the time that is asked for. */
const present = () => { arrive(); return { scene, numbers: { ...p }, guess: guessOf(), edited, running, world: freeze(world) }; };
byId('keep').onclick = async () => {
  const two = n => String(n).padStart(2, '0'), at = new Date(), day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}`;
  byId('keep').disabled = true;
  try { if (!await give(`sandbox-${scene.id}-${day}.json`, write(present()))) say('Nothing was saved.'); } catch { say('This scene couldn’t be saved.'); }
  byId('keep').disabled = false;
};
async function bring(file) {
  if (!file) return;
  let next;
  // A file that is wrong anywhere leaves what is here as it was.
  try {
    if (file.size > 4 * LARGEST) throw new Error('This file is too large for the sandbox.');
    next = read(await file.text());
  } catch (error) { say(/^This /.test(error.message) ? error.message : 'This file can’t be opened.'); return; }
  const { world: was, ...of } = present();
  past.push({ ...was, of, whole: gathered() });
  if (past.length > 40) past.shift();
  take(next);
  say('Opened. Undo brings back what was here.');
}
byId('bring').onclick = () => byId('file').click();
byId('file').onchange = event => { bring(event.target.files[0]); event.target.value = ''; };
const stage = canvas.parentElement, carries = event => [...event.dataTransfer?.types ?? []].includes('Files');
stage.addEventListener('dragover', event => { if (carries(event)) { event.preventDefault(); stage.classList.add('over'); } });
stage.addEventListener('dragleave', event => { if (!stage.contains(event.relatedTarget)) stage.classList.remove('over'); });
stage.addEventListener('drop', event => { stage.classList.remove('over'); if (carries(event)) { event.preventDefault(); bring(event.dataTransfer.files[0]); } });

// --- start --------------------------------------------------------------------------------------------------------------
panel = labPanel(root, {
  name: 'cmkit-sandbox', looks, also: [byId('gallery')],
  scenes: { open: all.open, previous: () => go(-1), next: () => go(1) },
  time: { play, again, step: single, undo, speed: () => {}, seek },
  keys: { g: () => byId('snap').click() },
  change: what => { if (what === 'size') { if (panel) resized(); } else paint(); },
});
size = panel.size;
use('grab');
{
  const wish = sceneOf(query.get('scene')), numbers = {};
  for (const [key, [, , low, high]] of Object.entries(wish?.sliders ?? {})) { const value = Number(query.get(`n-${key}`)); if (query.has(`n-${key}`) && value >= low && value <= high) numbers[key] = value; }
  load(wish?.id ?? scenes[0].id, numbers);
  if (query.get('own')) unpack(query.get('own')).then(it => { begin(it); film.clear(); edited = true; own = query.get('own'); running = false; buttons(); }).catch(() => { byId('hint').textContent = 'The link was cut off, so this is the scene as it starts.'; });
}
document.addEventListener('visibilitychange', () => { before = performance.now(); });
before = performance.now();
requestAnimationFrame(loop);
dispatchEvent(new CustomEvent('lab-ready', { detail: { link, why: tooMuch } }));
