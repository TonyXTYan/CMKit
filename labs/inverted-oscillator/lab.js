import { forcedOscillator, invertedOscillator } from '../../js/inverted-oscillator.js';

const byId = id => document.getElementById(id);
const [yard, plane, length, help, slow] = ['yard', 'plane', 'length', 'help', 'slow'].map(byId);
const demo = document.querySelector('.demo');
const query = new URLSearchParams(location.search);
const link = () => new URLSearchParams({ length: length.value, help: Number(help.checked), slow: Number(slow.checked) }).toString();

// Everything on the stage is measured in lengths of the pole, so a short pole looks the same and only runs faster.
// For a small tilt the top of a light pole obeys x″ = λ²(x − h), with λ² = g / length and the cart at h.
const g = 9.81;
const reach = 1.2; // how far the cart goes either way
const tooFar = 0.9; // the lean, as (x − h), at which the pole is let go
const ahead = 0.88; // as far as the cart may get in front of the cat, so that it never tips the pole itself
const topSpeed = 7; // lengths a second
const step = 1 / 240;

let pace, game, frame = 0, before = 0, auto = false, target = 0, keys = 0, best = {};
try { best = JSON.parse(localStorage.getItem('cmkit-cat') ?? '{}') ?? {}; } catch { /* a page without storage keeps no records */ }

function fresh() {
  pace = Math.sqrt(g / length.valueAsNumber);
  target = 0;
  game = { on: false, time: 0, x: 0, v: 0, cart: 0, trail: [], lostAt: null, next: 1.5, gusts: 0, wind: 0, blown: -9, over: null };
}
const tipping = () => game.x + game.v / pace;

function blow(way = Math.random() < 0.5 ? -1 : 1) {
  const strength = Math.min(0.16 + 0.025 * game.gusts, 0.6);
  game.v += way * strength * pace;
  game.wind = way * strength;
  game.blown = game.time;
  game.gusts++;
}

function advance(dt) {
  if (game.over) {
    // The pole swings down to the floor. A cat lands on its feet.
    const fall = game.over;
    if (fall.angle < Math.PI / 2) {
      fall.spin += pace * pace * Math.sin(fall.angle) * dt;
      fall.angle = Math.min(Math.PI / 2, fall.angle + fall.spin * dt);
    } else fall.rest += dt;
    return;
  }
  game.time += dt;
  if (game.time > game.next) {
    blow();
    game.next = game.time + Math.max(1, 2.6 - 0.1 * game.gusts) * (0.8 + 0.4 * Math.random());
  }
  if (auto) target = 2 * tipping(); // twice as far out as the tipping point brings it back at the rate that it would run away
  else if (keys) target = game.cart + keys * topSpeed * dt * 0.23;
  target = Math.max(-reach, Math.min(reach, target));
  target = Math.max(game.x - ahead, Math.min(game.x + ahead, target));
  game.cart += Math.max(-topSpeed * dt, Math.min(topSpeed * dt, target - game.cart));
  const next = forcedOscillator(game.x, game.v, pace, pace * pace * game.cart, dt);
  game.x = next.x;
  game.v = next.v;
  const { status } = invertedOscillator(game.x, game.v, pace, pace * pace * reach);
  if (status === 'recoverable') game.lostAt = null;
  else game.lostAt ??= game.time;
  if (Math.abs(game.x - game.cart) > tooFar) end();
}

function end() {
  const lean = game.x - game.cart;
  game.over = { side: Math.sign(lean), angle: Math.asin(tooFar), spin: Math.max(0.3, Math.sign(lean) * game.v), rest: 0 };
  const lasted = game.time.toFixed(1), key = length.value;
  const record = !auto && game.time > (best[key] ?? 0);
  if (record) {
    best[key] = Number(lasted);
    try { localStorage.setItem('cmkit-cat', JSON.stringify(best)); } catch { /* no storage */ }
  }
  const early = game.lostAt === null ? 0 : game.time - game.lostAt;
  say(`${lasted} seconds${record ? ', your best' : ''}`, game.lostAt === null && Math.abs(game.v / pace) >= ahead ?
    'The cat was moving too fast to be stopped by any lean of the pole.' : game.lostAt === null ?
    'You could still have saved it. The cart was within reach of the right spot, but it got there late.' :
    `The cat was lost ${early.toFixed(2)} s before it fell. The tipping point had passed the end of the rail, and from then on no move could save it.`);
}

function say(heading, why) {
  byId('state').textContent = heading;
  byId('why').textContent = why;
}
function buttons() {
  byId('go').textContent = game.over ? 'Try again' : frame ? 'Pause' : game.time ? 'Carry on' : 'Start';
  byId('auto').setAttribute('aria-pressed', auto);
  byId('gust').disabled = !frame || Boolean(game.over);
}

function loop(now) {
  // A tab that was away for a while carries on from where it was.
  let left = Math.min(0.05, (now - before) / 1000) * (slow.checked ? 0.35 : 1);
  before = now;
  for (; left > 0; left -= step) advance(Math.min(step, left));
  if (!game.over) {
    game.trail.push([game.x, game.v / pace]);
    if (game.trail.length > 150) game.trail.shift();
  }
  frame = game.over?.rest > 0.4 ? 0 : requestAnimationFrame(loop);
  draw();
  if (!frame) halt(); else if (game.over) buttons();
}
function run() {
  if (game.over) fresh();
  if (!game.time) {
    game.v = (Math.random() < 0.5 ? -1 : 1) * 0.06 * pace;
    say(auto ? 'It keeps the cart past the tipping point' : 'Keep the cat up', auto ? 'Its rule is short: go twice as far out as the tipping point. Press Your turn to take over.' :
      'If the cat leans right, go further right than the cat. Get the cart past the tipping point.');
  }
  cancelAnimationFrame(frame);
  before = performance.now();
  frame = requestAnimationFrame(loop);
  yard.style.touchAction = 'none'; // a finger moves the cart while the game runs, and scrolls the page when it doesn't
  buttons();
}
function halt() {
  cancelAnimationFrame(frame);
  frame = 0;
  from = null;
  yard.style.touchAction = '';
  buttons();
}

function fit(canvas, width, height) {
  const ratio = Math.min(3, devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
  }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, width, height);
  c.lineCap = c.lineJoin = 'round';
  return c;
}
let colour = {};
const paints = () => {
  const style = getComputedStyle(demo);
  colour = Object.fromEntries(['wave', 'mark', 'lost', 'ink', 'text', 'soft', 'line', 'edge', 'well', 'sans'].map(name => [name, style.getPropertyValue('--' + name).trim()]));
};

let room;
function measure() {
  const width = Math.max(280, yard.parentElement.clientWidth);
  const unit = Math.min((width / 2 - 26) / (reach + 0.06), 300);
  room = { width, unit, middle: width / 2, floor: unit * 1.14 + 84, height: unit * 1.14 + 138 };
}

/** The cat, sitting with its paws at the origin and one unit tall. It faces the way it looks. */
function cat(c, size, { look = 0, worry = 0, tail = 0, standing = false }) {
  c.save();
  c.scale(size, size);
  c.fillStyle = c.strokeStyle = colour.mark;
  c.lineWidth = 0.11;
  c.beginPath(); // the tail
  c.moveTo(-0.22, -0.12);
  c.quadraticCurveTo(-0.72, -0.05 - 0.1 * tail, -0.62 - 0.12 * tail, -0.55 - 0.12 * worry);
  c.stroke();
  c.beginPath(); // the body
  if (standing) c.ellipse(-0.05, -0.36, 0.4, 0.2, 0, 0, 7); else c.ellipse(0, -0.28, 0.27, 0.3, 0, 0, 7);
  c.fill();
  if (standing) for (const at of [-0.34, -0.18, 0.12, 0.28]) { c.beginPath(); c.moveTo(at, -0.3); c.lineTo(at, -0.05); c.stroke(); }
  else for (const at of [-0.12, 0.12]) { c.beginPath(); c.ellipse(at, -0.05, 0.1, 0.06, 0, 0, 7); c.fill(); }
  c.translate(standing ? 0.36 : 0.04 * look, standing ? -0.62 : -0.7);
  c.beginPath(); // the head and its ears
  c.ellipse(0, 0, 0.29, 0.25, 0, 0, 7);
  c.fill();
  for (const way of [-1, 1]) {
    c.beginPath();
    c.moveTo(way * 0.27, -0.05);
    c.lineTo(way * (0.27 + 0.1 * worry), -0.42 + 0.2 * worry);
    c.lineTo(way * 0.06, -0.22);
    c.fill();
  }
  c.fillStyle = c.strokeStyle = colour.well;
  for (const way of [-1, 1]) {
    c.beginPath();
    c.ellipse(way * 0.115 + 0.05 * look, -0.02, 0.04 + 0.03 * worry, 0.05 + 0.04 * worry, 0, 0, 7);
    c.fill();
  }
  c.lineWidth = 0.03;
  c.beginPath(); // the mouth opens as it gets worried
  if (worry > 0.6) c.ellipse(0.05 * look, 0.13, 0.04, 0.05, 0, 0, 7); else { c.moveTo(-0.06 + 0.05 * look, 0.1); c.quadraticCurveTo(-0.03 + 0.05 * look, 0.15, 0.05 * look, 0.1); c.quadraticCurveTo(0.03 + 0.05 * look, 0.15, 0.06 + 0.05 * look, 0.1); }
  c.stroke();
  c.restore();
}

function drawYard() {
  const { width, height, unit, middle, floor } = room;
  const c = fit(yard, width, height), X = x => middle + x * unit;
  const tip = tipping(), lost = game.lostAt !== null, fall = game.over;
  const small = width < 520;
  c.font = `${small ? 13 : 14}px ${colour.sans}`;

  // Streaks of wind, for the first half second of a gust.
  const since = game.time - game.blown;
  if (since < 0.55 && !fall) {
    const way = Math.sign(game.wind);
    c.strokeStyle = colour.wave;
    for (let i = 0; i < 9; i++) {
      const y = 46 + (i * 61 % (unit * 0.8)), start = middle - way * width / 2 + way * ((since / 0.55 * 1.5 + i * 0.13) % 1.5 - 0.25) * width;
      c.globalAlpha = 0.75 * (1 - since / 0.55);
      c.lineWidth = 1.5 + 5 * Math.abs(game.wind);
      c.beginPath();
      c.moveTo(start, y);
      c.lineTo(start - way * width * (0.1 + 0.2 * Math.abs(game.wind)), y);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  // The rail, with a stop at each end of the reach.
  c.strokeStyle = colour.edge;
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(X(-reach), floor + 16);
  c.lineTo(X(reach), floor + 16);
  for (const way of [-1, 1]) { c.moveTo(X(way * reach), floor + 6); c.lineTo(X(way * reach), floor + 26); }
  c.stroke();

  const lean = Math.max(-1, Math.min(1, game.x - game.cart));
  const angle = fall ? fall.side * fall.angle : Math.asin(lean);
  const cart = { x: X(game.cart), y: floor };
  const top = { x: cart.x + unit * Math.sin(angle), y: cart.y - unit * Math.cos(angle) };

  // The tipping point on the rail. Past the stop there is nothing left to do.
  if (help.checked && !fall) {
    const shown = Math.max(-reach - 0.05, Math.min(reach + 0.05, tip));
    c.strokeStyle = c.fillStyle = lost ? colour.lost : colour.wave;
    c.lineWidth = 1.5;
    c.setLineDash([4, 5]);
    c.beginPath();
    c.moveTo(X(shown), floor + 12);
    c.quadraticCurveTo(X(shown), floor - unit * 0.55, top.x, top.y);
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.moveTo(X(shown), floor + 19);
    c.lineTo(X(shown) - 9, floor + 34);
    c.lineTo(X(shown) + 9, floor + 34);
    c.fill();
    c.textAlign = 'center';
    const words = lost ? 'Out of reach' : 'Tipping point', half = c.measureText(words).width / 2 + 6;
    c.fillText(words, Math.max(half, Math.min(width - half, X(shown))), floor + 50);
  }

  c.strokeStyle = colour.text;
  c.lineWidth = Math.max(4, unit / 42);
  c.beginPath();
  c.moveTo(cart.x, cart.y);
  c.lineTo(top.x, top.y);
  c.stroke();

  // The cart, on two wheels.
  c.fillStyle = colour.ink;
  c.beginPath();
  c.rect(cart.x - 27, cart.y - 2, 54, 9);
  for (const at of [-17, 17]) { c.moveTo(cart.x + at + 5, cart.y + 10); c.arc(cart.x + at, cart.y + 10, 5, 0, 7); }
  c.fill();

  const size = Math.max(40, unit * 0.27), worry = fall ? 1 : Math.min(1, Math.abs(tip) / reach) ** 1.5;
  c.save();
  if (fall && fall.angle >= Math.PI / 2) {
    c.translate(Math.max(size * 0.7, Math.min(width - size * 0.7, top.x)), floor + 14);
    if (fall.side < 0) c.scale(-1, 1);
    cat(c, size, { standing: true, tail: 1 });
  } else {
    c.translate(top.x, top.y);
    c.rotate(angle * (fall ? 1 - fall.angle / Math.PI : 0.75));
    cat(c, size, { look: Math.sign(lean) * Math.min(1, Math.abs(lean) * 4), worry, tail: Math.max(-1, Math.min(1, -game.v / pace * 3)) });
  }
  c.restore();

  c.fillStyle = colour.ink;
  c.textAlign = 'left';
  c.font = `600 ${small ? 24 : 30}px ${colour.sans}`;
  c.fillText(game.time.toFixed(1) + ' s', 16, small ? 32 : 38);
  c.font = `${small ? 13 : 14}px ${colour.sans}`;
  c.fillStyle = colour.soft;
  c.textAlign = 'right';
  const record = best[length.value];
  c.fillText(record ? `Best at ${length.valueAsNumber.toFixed(1)} m: ${record.toFixed(1)} s` : auto ? 'Autopilot' : '', width - 16, small ? 28 : 32);
}

function drawPlane() {
  const width = Math.max(1, plane.parentElement.clientWidth), height = Math.max(154, Math.min(230, width * 0.66));
  const c = fit(plane, width, height);
  const font = Math.max(13, parseFloat(getComputedStyle(plane).fontSize) || 13);
  // Both coordinates are dimensionless: game.x = x/L and game.v/pace = v/(λL).
  // Leave room for labels so that text never shares the plotted data's space.
  c.font = `${font}px ${colour.sans}`;
  const left = Math.ceil(c.measureText('−0.25').width + 9), right = width - 10, top = font + 10, bottom = height - 2.2 * font - 7;
  if (right - left < 44 || bottom - top < 36) return;
  const middle = (left + right) / 2, centre = (top + bottom) / 2, scale = (right - left) / 3.8;
  const X = x => middle + x * scale, Y = v => centre - v * scale;
  c.font = `${font}px ${colour.sans}`;
  c.save();
  c.beginPath(); c.rect(left, top, right - left, bottom - top); c.clip();
  // The ideal recoverable strip is |x/L + v/(λL)| < 1.2.
  const far = 4;
  c.fillStyle = c.strokeStyle = colour.wave;
  c.globalAlpha = 0.14;
  c.beginPath();
  c.moveTo(X(-far), Y(far + reach)); c.lineTo(X(far), Y(reach - far)); c.lineTo(X(far), Y(-far - reach)); c.lineTo(X(-far), Y(far - reach));
  c.fill();
  c.globalAlpha = 1;
  c.lineWidth = 1.5;
  c.setLineDash([7, 5]);
  c.beginPath();
  for (const edge of [-reach, reach]) { c.moveTo(X(-far), Y(far + edge)); c.lineTo(X(far), Y(edge - far)); }
  c.stroke();
  c.setLineDash([]);

  c.strokeStyle = colour.line;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(left, Y(0)); c.lineTo(right, Y(0)); c.moveTo(X(0), top); c.lineTo(X(0), bottom);
  c.stroke();
  const lost = game.lostAt !== null;
  c.strokeStyle = c.fillStyle = lost ? colour.lost : colour.mark;
  c.lineWidth = 2.5;
  game.trail.forEach(([x, v], i) => {
    if (!i) return;
    c.globalAlpha = i / game.trail.length;
    c.beginPath();
    c.moveTo(X(game.trail[i - 1][0]), Y(game.trail[i - 1][1]));
    c.lineTo(X(x), Y(v));
    c.stroke();
  });
  c.globalAlpha = 1;
  c.beginPath();
  c.arc(X(game.x), Y(game.v / pace), 6, 0, 7);
  c.fill();
  c.fillStyle = colour.text;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'right';
  c.fillText('Lost', right - 6, top + font + 3);
  c.textAlign = 'left';
  c.fillText('Lost', left + 6, bottom - 7);
  c.restore();

  c.fillStyle = colour.text;
  c.strokeStyle = colour.line;
  c.font = `${font}px ${colour.sans}`;
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.fillText('v/(λL)', left, font + 2);
  c.textAlign = 'center';
  c.fillText('x/L', middle, height - 4);
  const tick = value => String(value).replace('-', '−');
  c.lineWidth = 1;
  for (const p of [-1, 0, 1]) {
    c.beginPath(); c.moveTo(X(p), bottom); c.lineTo(X(p), bottom + 4); c.stroke();
    c.fillText(tick(p), X(p), bottom + font + 4);
  }
  const yExtent = (bottom - top) / (2 * scale), yStep = yExtent >= 1.25 ? 1 : yExtent >= 0.65 ? 0.5 : 0.25;
  c.textAlign = 'right'; c.textBaseline = 'middle';
  for (const v of [-yStep, 0, yStep]) {
    const y = Y(v);
    if (y < top + font / 2 || y > bottom - font / 2) continue;
    c.beginPath(); c.moveTo(left - 4, y); c.lineTo(left, y); c.stroke();
    c.fillText(tick(v), left - 7, y);
  }
}

function draw() {
  length.parentElement.querySelector('output').value = length.valueAsNumber.toFixed(1) + ' m';
  drawYard();
  if (plane.offsetParent) drawPlane();
}

function reset() {
  halt();
  fresh();
  buttons();
  say('Keep the cat up', 'Press Start or touch the picture, then move the cart with your mouse, finger or the arrow keys. Try Watch it done well first if you like.');
  draw();
}

if (query.has('length')) length.value = query.get('length');
if (query.has('help')) help.checked = query.get('help') !== '0';
if (query.has('slow')) slow.checked = query.get('slow') === '1';
length.oninput = reset;
help.onchange = draw;
byId('go').onclick = () => { if (frame && !game.over) halt(); else run(); };
byId('auto').onclick = () => {
  auto = !auto;
  byId('auto').textContent = auto ? 'Your turn' : 'Watch it done well';
  reset();
  if (auto) run();
};
byId('gust').onclick = () => { if (frame && !game.over) blow(); };

// The cart follows the movement of the pointer, not its place, so it never jumps, and a mouse may leave the picture.
let from = null;
const across = event => event.clientX / yard.getBoundingClientRect().width * room.width / room.unit;
addEventListener('pointermove', event => {
  if (auto || !frame || game.over || event.pointerType !== 'mouse' && from?.id !== event.pointerId) return;
  const now = across(event);
  if (from) target = Math.max(-reach, Math.min(reach, target + now - from.x));
  from = { id: event.pointerId, x: now };
});
yard.addEventListener('pointerdown', event => {
  if (event.button || auto) return;
  from = { id: event.pointerId, x: across(event) };
  if (event.pointerType !== 'mouse') yard.setPointerCapture(event.pointerId);
  if (!frame) run();
});
for (const name of ['pointerup', 'pointercancel']) yard.addEventListener(name, event => { if (event.pointerType !== 'mouse') from = null; });
const ways = { ArrowLeft: -1, ArrowRight: 1 };
demo.addEventListener('keydown', event => {
  if (event.target.matches('input') || !(event.key in ways) || auto) return;
  event.preventDefault();
  keys = ways[event.key];
  if (!frame && !game.over) run();
});
addEventListener('keyup', event => { if (ways[event.key] === keys) keys = 0; });
addEventListener('blur', () => { keys = 0; });
document.addEventListener('visibilitychange', () => { if (document.hidden && frame) halt(); });

fresh();
paints();
new MutationObserver(() => { paints(); draw(); }).observe(document.documentElement, { attributes: true });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { paints(); draw(); });
new ResizeObserver(() => { measure(); draw(); }).observe(yard.parentElement);
measure();
reset();
document.fonts?.ready.then(draw);
dispatchEvent(new CustomEvent('lab-ready', { detail: { link } }));
