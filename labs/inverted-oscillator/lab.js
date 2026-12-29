import { invertedOscillator } from '../../js/inverted-oscillator.js';

const byId = id => document.getElementById(id);
const svg = document.querySelector('.stage svg');
const inputs = [...document.querySelectorAll('.panel input')];
const query = new URLSearchParams(location.search);
const link = () => new URLSearchParams(inputs.map(input => [input.id, input.value])).toString();

function draw() {
  const [x, v, force, t] = inputs.map(input => input.valueAsNumber);
  // Express the launch in twentieths so decimal inputs on the edge add exactly.
  const units = 20;
  const ticks = value => Math.round(value * units);
  const model = invertedOscillator(ticks(x), ticks(v), 1, ticks(force));
  const { status, captureTime, growing, bound } = model;
  function point(time) {
    const s = model.at(time);
    return { x: s.x / units, v: s.v / units };
  }
  const now = point(t);
  const width = Math.max(280, svg.clientWidth), height = Math.min(width, 490);
  const left = 40, right = width - 20, top = 40, bottom = height - 46;
  const X = x => left + (x + 2) * (right - left) / 4;
  const Y = v => bottom - (v + 2) * (bottom - top) / 4;
  const marker = s => `cx="${X(s.x)}" cy="${Y(s.v)}"`;
  const track = Array.from({ length: 251 }, (_, i) => point(i / 50));
  const path = track.map(s => X(s.x) + ',' + Y(s.v)).join(' ');
  const limit = 2 * bound / units;
  const line = v => `M${X(-2)} ${Y(v + 2)} L${X(2)} ${Y(v - 2)}`;
  const offscreen = Math.abs(now.x) > 2 || Math.abs(now.v) > 2;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = `
    <defs><clipPath id="phase"><rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}"/></clipPath></defs>
    <text x="${left}" y="24">Velocity (m/s)</text>
    <text x="${(left + right) / 2}" y="${height - 6}" text-anchor="middle">Position (m)</text>
    ${[-2,-1,0,1,2].map(a => `
      <path d="M${X(a)} ${top} V${bottom} M${left} ${Y(a)} H${right}" stroke="var(--${a === 0 ? 'edge' : 'line'})"/>
      <text x="${X(a)}" y="${bottom + 18}" text-anchor="middle">${a}</text>
      <text x="${left - 10}" y="${Y(a) + 5}" text-anchor="end">${a}</text>`).join('')}
    <g clip-path="url(#phase)">
      <path d="${line(limit)} L${X(2)} ${Y(-2 - limit)} L${X(-2)} ${Y(2 - limit)} Z" fill="var(--wave)" opacity=".13"/>
      <path d="${line(limit)} ${line(-limit)}" fill="none" stroke="var(--wave)" stroke-width="2" stroke-dasharray="7 5"/>
      <path d="${line(0)}" stroke="var(--wave)" stroke-width="1.6"/>
      <path d="M${X(-0.5)} ${top} V${bottom} M${X(0.5)} ${top} V${bottom}" stroke="var(--soft)" stroke-dasharray="2 4"/>
      <polyline points="${path}" fill="none" stroke="var(--mark)" stroke-width="3"/>
      <circle ${marker({ x, v })} r="8" fill="none" stroke="var(--ink)" stroke-width="2"/>
      <circle ${marker(now)} r="5" fill="var(--mark)" stroke="var(--paper)" stroke-width="1.5"/>
    </g>`;
  inputs.forEach((input, i) => {
    input.parentElement.querySelector('output').value = input.valueAsNumber.toFixed(2) + [' m', ' m/s', ' N', ' s'][i];
  });
  byId('growth').textContent = (growing / units).toFixed(3);
  byId('bound').textContent = (bound / units).toFixed(3);
  byId('capture').textContent = Number.isFinite(captureTime) ? captureTime.toFixed(3) + ' s' : 'Never';
  const [heading, explanation] = status === 'boundary' ?
    ['On the boundary', 'The strongest opposing force can hold the growing component fixed. It cannot bring the mass to the stable line.'] :
    status === 'escaping' ? ['Out of reach', 'Even at full force, the growing component increases in magnitude.'] :
    ['Recoverable', 'Full force brings the mass to the centre line. Once there, it coasts towards the origin.'];
  byId('state').textContent = heading;
  byId('why').textContent = explanation;
  const motion = offscreen ? 'Outside the plot. ' : '';
  const limitNote = Math.abs(now.x) > 0.5 ? ' Beyond ±0.5 m.' : ' Within ±0.5 m.';
  byId('current').textContent = `${motion}At ${t.toFixed(2)} s, x = ${now.x.toFixed(3)} m and v = ${now.v.toFixed(3)} m/s.${limitNote}`;
}

for (const input of inputs) {
  if (query.has(input.id)) input.value = query.get(input.id);
  input.oninput = draw;
}
byId('rest').onclick = () => { byId('speed').value = 0; draw(); };
byId('growing').onclick = () => { byId('speed').value = byId('position').value; draw(); };
byId('edge').onclick = () => {
  byId('position').value = byId('speed').value = 0.5;
  byId('force').value = 1;
  draw();
};
byId('reset').onclick = () => { inputs.forEach(input => input.value = input.defaultValue); draw(); };
new ResizeObserver(draw).observe(svg.parentElement);
draw();
dispatchEvent(new CustomEvent('lab-ready', { detail: { link } }));
