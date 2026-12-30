import { invertedOscillator } from '../../js/inverted-oscillator.js';

const byId = id => document.getElementById(id);
const svg = document.querySelector('.stage svg');
const [plane, hill] = ['.plane', '.hill'].map(name => svg.querySelector(name));
const inputs = ['position', 'speed', 'force', 'time'].map(byId);
const [position, speed, force, time] = inputs;
const query = new URLSearchParams(location.search);
const link = () => new URLSearchParams(inputs.map(input => [input.id, input.value])).toString();
const still = matchMedia('(prefers-reduced-motion: reduce)');
const reach = 2; // both plots run from −2 to 2
const end = Number(time.max);

// Count the launch in twentieths, so that decimal inputs on the edge add exactly.
const units = 20;
const ticks = input => Math.round(input.valueAsNumber * units);

let model, track, size, frame = 0;

function launch() {
  const run = invertedOscillator(ticks(position), ticks(speed), 1, ticks(force));
  const at = t => {
    const s = run.at(t);
    return { x: s.x / units, v: s.v / units, push: -s.force / units };
  };
  model = { ...run, growing: run.growing / units, bound: run.bound / units, at };
  const caught = Math.min(run.captureTime, end);
  const points = (from, to) => Array.from({ length: 201 }, (_, i) => at(from + (to - from) * i / 200));
  // The last point under push is the one where the path meets the centre line.
  track = { pushed: caught > 0 ? points(0, caught) : [], coasting: caught < end ? points(caught, end) : [] };
}

function measure() {
  const width = Math.max(280, svg.clientWidth);
  const small = width < 520;
  const left = 44, right = width - 20;
  const hillTop = 34, hillBottom = small ? 140 : 165;
  const top = hillBottom + 38, bottom = top + Math.min(290, width * 0.72);
  size = {
    width, height: bottom + 44, left, right, hillTop, hillBottom, top, bottom,
    X: x => left + (x + reach) * (right - left) / (2 * reach),
    Y: v => bottom - (v + reach) * (bottom - top) / (2 * reach),
    // Height on the hill is the potential energy −x²/2, in joules, down to −2 J.
    H: x => hillTop + 22 + x * x / 2 * (hillBottom - hillTop - 30) / 2,
    x: px => (px - left) * 2 * reach / (right - left) - reach,
    v: py => (bottom - py) * 2 * reach / (bottom - top) - reach,
  };
  svg.setAttribute('viewBox', `0 0 ${width} ${size.height}`);
  const cover = (rect, y, y2) => Object.entries({ x: left, y, width: right - left, height: y2 - y }).forEach(it => rect.setAttribute(...it));
  cover(hill, hillTop, hillBottom);
  cover(plane, top, bottom);
}

const out = s => Math.abs(s.x) > reach || Math.abs(s.v) > reach;
const side = value => value > 0 ? 'right' : 'left';

function arrow(x, y, length, colour) {
  const tip = x + length, head = Math.sign(length) * Math.min(9, Math.abs(length));
  return `<path d="M${x} ${y} H${tip}" stroke="${colour}" stroke-width="3"/>
    <path d="M${tip} ${y} l${-head} -5 v10 Z" fill="${colour}"/>`;
}

function scene(now) {
  const { left, right, top, bottom, hillTop, hillBottom, width, height, X, Y, H } = size;
  const start = { x: position.valueAsNumber, v: speed.valueAsNumber };
  const slope = Array.from({ length: 81 }, (_, i) => (i - 40) / 20).map(x => X(x) + ',' + H(x)).join(' ');
  const path = points => points.map(s => X(s.x) + ',' + Y(s.v)).join(' ');
  const limit = 2 * model.bound;
  const line = v => `M${X(-2)} ${Y(v + 2)} L${X(2)} ${Y(v - 2)}`;
  const tilt = Math.atan2(Y(-2) - Y(2), X(2) - X(-2)) * 180 / Math.PI;
  const centre = { x: X(now.x), y: H(now.x) - 11 };
  const newton = Math.max(28, (right - left) / 12);
  // The spring's push outwards is x newtons for 1 kg and 1 s⁻¹.
  const forces = Math.abs(now.x) > reach ? '' :
    (Math.abs(now.x) < 0.02 ? '' : arrow(centre.x, centre.y, now.x * newton, 'var(--soft)')) +
    (now.push ? arrow(centre.x, centre.y - 19, now.push * newton, 'var(--mark)') : '');
  byId('scene').innerHTML = `
    <defs>
      <clipPath id="ground"><rect x="${left}" y="0" width="${right - left}" height="${hillBottom}"/></clipPath>
      <clipPath id="phase"><rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}"/></clipPath>
    </defs>
    <text x="${left}" y="22" style="fill:var(--mark)">Push ${Math.abs(now.push).toFixed(2)} N</text>
    <text x="${right}" y="22" text-anchor="end">Spring ${Math.abs(now.x).toFixed(2)} N outwards</text>
    <g clip-path="url(#ground)">
      <polygon points="${X(-2)},${hillBottom} ${slope} ${X(2)},${hillBottom}" fill="var(--line)" opacity=".55"/>
      <polyline points="${slope}" fill="none" stroke="var(--edge)" stroke-width="2"/>
      <circle cx="${X(start.x)}" cy="${H(start.x) - 11}" r="11" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3"/>
      ${forces}
      <circle cx="${centre.x}" cy="${centre.y}" r="10" fill="var(--mark)" stroke="var(--well)" stroke-width="1.5"/>
    </g>
    <text x="${left}" y="${top - 10}">Velocity (m/s)</text>
    <text x="${(left + right) / 2}" y="${height - 5}" text-anchor="middle">Position (m)</text>
    ${[-2, -1, 0, 1, 2].map(a => `
      <path d="M${X(a)} ${top} V${bottom} M${left} ${Y(a)} H${right}" stroke="var(--${a === 0 ? 'edge' : 'line'})"/>
      <text x="${X(a)}" y="${bottom + 18}" text-anchor="middle">${String(a).replace('-', '−')}</text>
      <text x="${left - 10}" y="${Y(a) + 5}" text-anchor="end">${String(a).replace('-', '−')}</text>`).join('')}
    <g clip-path="url(#phase)">
      <path d="${line(limit)} L${X(2)} ${Y(-2 - limit)} L${X(-2)} ${Y(2 - limit)} Z" fill="var(--wave)" opacity=".13"/>
      <path d="${line(limit)} ${line(-limit)}" fill="none" stroke="var(--wave)" stroke-width="2" stroke-dasharray="7 5"/>
      <path d="${line(0)}" stroke="var(--wave)" stroke-width="1.6"/>
      <text transform="translate(${X(-1.55)} ${Y(1.55)}) rotate(${tilt})" x="6" y="-7">Coasts to the top</text>
      <text x="${X(1.95)}" y="${top + 20}" text-anchor="end">Runs away</text>
      <text x="${X(-1.95)}" y="${bottom - 10}">Runs away</text>
      <polyline points="${path(track.coasting)}" fill="none" stroke="var(--wave)" stroke-width="4"/>
      <polyline points="${path(track.pushed)}" fill="none" stroke="var(--mark)" stroke-width="3"/>
      <circle cx="${X(start.x)}" cy="${Y(start.v)}" r="9" fill="none" stroke="var(--ink)" stroke-width="2"/>
      <circle cx="${X(now.x)}" cy="${Y(now.v)}" r="5.5" fill="var(--mark)" stroke="var(--well)" stroke-width="1.5"/>
    </g>`;
  // The handles lie over the drawing and stay in place while it is redrawn, so a finger keeps hold of them.
  byId('mass').setAttribute('cx', Math.min(right, Math.max(left, centre.x)));
  byId('mass').setAttribute('cy', Math.min(hillBottom, centre.y));
  byId('launch').setAttribute('cx', X(start.x));
  byId('launch').setAttribute('cy', Y(start.v));
}

const words = {
  boundary: ['On the edge', 'The strongest push holds the growing part where it is. It can’t bring the mass back.'],
  escaping: ['It can’t be caught', 'Even the strongest push can’t stop the growing part, so the mass runs away.'],
  recoverable: ['It can be caught', 'A full push brings the mass to the centre line of the strip. There the push stops, and the mass coasts towards the top of the hill.'],
};
const verdict = () => model.status !== 'recoverable' || model.growing !== 0 ? words[model.status] :
  position.valueAsNumber === 0 ? ['Balanced at the top', 'It starts at rest on the top of the hill, so nothing moves it.'] :
  ['No push needed', 'It moves uphill at just the speed that the climb takes away, and coasts towards the top.'];

const signed = value => (value.toFixed(2) === '-0.00' ? '0.00' : value.toFixed(2)).replace('-', '−');

function draw() {
  const t = time.valueAsNumber, now = model.at(t);
  scene(now);
  inputs.forEach((input, i) => {
    input.parentElement.querySelector('output').value = signed(input.valueAsNumber) + [' m', ' m/s', ' N', ' s'][i];
  });
  byId('growth').textContent = signed(model.growing);
  byId('bound').textContent = model.bound.toFixed(3);
  byId('capture').textContent = Number.isFinite(model.captureTime) ? model.captureTime.toFixed(3) + ' s' : 'Never';
  const [heading, why] = verdict();
  if (byId('state').textContent !== heading) byId('state').textContent = heading;
  byId('why').textContent = why;
  byId('current').textContent = `Now at ${signed(now.x)} m, moving at ${signed(now.v)} m/s. ` +
    (now.push ? `Pushing ${side(now.push)}.` : 'No push.') + (out(now) ? ' It has left the plot.' : '');
  byId('play').textContent = frame ? 'Pause' : t === 0 ? 'Launch' : t >= end || out(now) ? 'Launch again' : 'Carry on';
}

function pause() {
  cancelAnimationFrame(frame);
  frame = 0;
}
function play() {
  pause();
  if (time.valueAsNumber >= end || out(model.at(time.valueAsNumber))) time.value = 0;
  const from = time.valueAsNumber;
  let began;
  const tick = now => {
    began ??= now;
    const t = Math.min(end, from + (now - began) / 1000);
    time.value = t;
    // One frame is drawn after the mass leaves the plot, and then the run is over.
    frame = t >= end || out(model.at(time.valueAsNumber)) ? 0 : requestAnimationFrame(tick);
    draw();
  };
  frame = requestAnimationFrame(tick);
  draw();
}

function set() {
  pause();
  time.value = 0;
  launch();
  draw();
}

for (const input of inputs) {
  if (query.has(input.id)) input.value = query.get(input.id);
  input.oninput = input === time ? () => { pause(); draw(); } : set;
}
for (const button of document.querySelectorAll('[data-launch]')) {
  button.onclick = () => {
    [position.value, speed.value, force.value] = button.dataset.launch.split(' ');
    set();
    if (!still.matches) play();
  };
}
byId('play').onclick = () => {
  if (frame) { pause(); draw(); } else play();
};

// A press or a drag in the upper picture sets the position alone, and in the lower plot the velocity too.
let held = null;
function place(event) {
  const box = svg.getBoundingClientRect(), scale = size.width / box.width;
  position.value = size.x((event.clientX - box.left) * scale - held.dx);
  if (held.both) speed.value = size.v((event.clientY - box.top) * scale - held.dy);
  set();
}
svg.addEventListener('pointerdown', event => {
  const grip = event.target.closest('.grip'), both = event.target === plane || grip?.id === 'launch';
  if (event.button || held || !(grip || both || event.target === hill)) return;
  held = { id: event.pointerId, both, dx: 0, dy: 0 };
  if (grip) {
    // Take hold of the mass where it is. The launch then starts from there.
    const box = svg.getBoundingClientRect(), scale = size.width / box.width;
    held.dx = (event.clientX - box.left) * scale - Number(grip.getAttribute('cx'));
    held.dy = (event.clientY - box.top) * scale - Number(grip.getAttribute('cy'));
  }
  svg.setPointerCapture(event.pointerId);
  place(event);
});
svg.addEventListener('pointermove', event => { if (held?.id === event.pointerId) place(event); });
svg.addEventListener('pointerup', event => {
  if (held?.id !== event.pointerId) return;
  held = null;
  if (!still.matches) play();
});
svg.addEventListener('pointercancel', event => { if (held?.id === event.pointerId) held = null; });

launch();
new ResizeObserver(() => { measure(); draw(); }).observe(svg.parentElement);
measure();
draw();
dispatchEvent(new CustomEvent('lab-ready', { detail: { link } }));
