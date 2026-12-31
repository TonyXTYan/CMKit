// Draws a planar world on a 2D canvas. It only reads the world, so any page, slide or still can use it.
import { pointOf, span } from '../../js/planar.js';
import { hex, lie, looks, mix } from './looks.js';
import { cellAt, stepAt } from './snap.js';
import { lampAt, lightOf, WHITE } from './shine.js';

const { abs, atan2, cos, hypot, max, min, PI, sin, sqrt } = Math;

/** The part of the world that fits in width × height pixels around the box x = [left, right], y = [bottom, top]. */
export function fitView({ x, y }, width, height) {
  const scale = min(width / (x[1] - x[0]), height / (y[1] - y[0]));
  return { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, scale };
}

// The colour of a wavelength in nanometres, as red, green and blue from 0 to 1: a fit by eye, not colorimetry.
export function hue(nm) {
  const hump = (c, w) => Math.exp(-(((nm - c) / w) ** 2));
  return [min(1, 1.05 * hump(615, 48) + 0.35 * hump(420, 22)), min(1, 1.02 * hump(540, 42)), min(1, 1.1 * hump(455, 32))];
}
const SUM = WHITE.reduce((sum, nm) => sum.map((v, i) => v + hue(nm)[i]), [0, 0, 0]);

/** A force in words, with three digits: 0.250 N, 38.4 N, 1.20 kN. */
export function newtons(force) {
  const i = max(-3, min(4, Math.floor(Math.log10(max(force, 1e-9)) / 3 + 1e-9))), of = k => (force / 1000 ** k).toPrecision(3), k = Number(of(i)) >= 1000 ? i + 1 : i;
  const text = Number(of(k)) >= 100 ? String(Math.round(force / 1000 ** k)) : of(k);
  return `${text} ${{ '-3': 'nN', '-2': 'µN', '-1': 'mN', 0: 'N', 1: 'kN', 2: 'MN', 3: 'GN', 4: 'TN' }[k] ?? 'N'}`;
}
/** How long the arrow of a hand is, in parts of the smaller side of the picture. Its square grows with the force, so that a gentle lift and a throw both fit; the weight of what it lifts is a tenth. */
export const pullLength = (force, weight) => min(0.6, 0.1 * sqrt(force / (weight || 1)));

/**
 * Draw the world. `view` is { x, y, scale } with the middle of the picture in metres and pixels per metre. `keep` holds what only the
 * picture needs from one frame to the next: trails, ripples and the pull of the hand. `lit` gives bodies a bright rim, from 0 to 1, and `over` is the one that the hand would take hold of. Everything else is optional.
 */
export function draw(c, world, { view, width, height, theme = looks.plain.dark, show = {}, picked = null, keep = {}, marks = [], look = [0, 0], lit = null, over = null }) {
  const { scale } = view, X = x => width / 2 + (x - view.x) * scale, Y = y => height / 2 - (y - view.y) * scale;
  const thin = max(1, min(3, scale * 0.012)), { skin } = theme, wire = theme.wire ?? theme.soft;
  const colour = (given, id) => typeof given.colour === 'string' ? hex(given.colour) : theme.colours[(given.colour ?? id) % theme.colours.length];
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.fillStyle = theme.paper;
  c.fillRect(0, 0, width, height);

  // A grid of metres, so that sizes can be read off.
  const cell = cellAt(scale);
  const frame = { width, height, scale, cell, left: view.x - width / 2 / scale, low: view.y - height / 2 / scale, grid: show.grid !== false };
  if (skin) skin.paper(c, theme, frame);
  else if (frame.grid) {
    c.strokeStyle = theme.grid;
    c.lineWidth = 1;
    c.beginPath();
    for (let x = Math.ceil((view.x - width / 2 / scale) / cell) * cell; X(x) < width; x += cell) { c.moveTo(Math.round(X(x)) + 0.5, 0); c.lineTo(Math.round(X(x)) + 0.5, height); }
    for (let y = Math.ceil((view.y - height / 2 / scale) / cell) * cell; Y(y) > 0; y += cell) { c.moveTo(0, Math.round(Y(y)) + 0.5); c.lineTo(width, Math.round(Y(y)) + 0.5); }
    c.stroke();
  }

  if (show.snap) { // the places to snap to
    c.strokeStyle = theme.ink;
    c.lineWidth = 1;
    for (const [step, alpha] of [[stepAt(scale), 0.13], [cell, 0.2]]) {
      c.globalAlpha = alpha;
      c.beginPath();
      for (let k = Math.ceil(frame.left / step); X(k * step) < width; k++) { const x = Math.round(X(k * step)) + 0.5; c.moveTo(x, 0); c.lineTo(x, height); }
      for (let k = Math.ceil(frame.low / step); Y(k * step) > 0; k++) { const y = Math.round(Y(k * step)) + 0.5; c.moveTo(0, y); c.lineTo(width, y); }
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  for (const [body, trail] of keep.trails ?? []) {
    c.strokeStyle = colour(body.given, body.id);
    c.lineWidth = max(1.5, thin);
    for (let i = 1; i < trail.length; i++) {
      c.globalAlpha = 0.75 * i / trail.length;
      c.beginPath();
      c.moveTo(X(trail[i - 1][0]), Y(trail[i - 1][1]));
      c.lineTo(X(trail[i][0]), Y(trail[i][1]));
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  for (const gas of world.gases) {
    // Hotter colours for more pressure, and dots that crowd together.
    const [ax, ay] = pointOf(gas.a, gas.la), [ux, uy] = gas.axis, half = (gas.given.wide ?? 0.4) / 2, t = min(1, max(0, Math.log(gas.pressure / gas.outside) / 2 + 0.15));
    const corner = (along, side) => [X(ax + ux * along - uy * side), Y(ay + uy * along + ux * side)];
    c.fillStyle = mix(theme.press, theme.pull, t);
    c.globalAlpha = 0.3;
    c.beginPath();
    for (const [i, [along, side]] of [[0, -half], [gas.length, -half], [gas.length, half], [0, half]].entries()) c[i ? 'lineTo' : 'moveTo'](...corner(along, side));
    c.fill();
    c.globalAlpha = 0.9;
    for (let i = 0; i < 60; i++) {
      const [x, y] = corner(gas.length * (0.05 + 0.9 * (i * 0.618034 % 1)), half * (1.8 * (i * 0.414214 % 1) - 0.9));
      c.beginPath();
      c.arc(x, y, 1.6, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  for (const joint of world.joints) if (joint.kind === 'press') {
    const { given, a, b } = joint, floor = given.floor ?? 0;
    c.fillStyle = theme.water;
    c.globalAlpha = 0.55;
    for (const [body, wide] of [[a, given.wideA], [b, given.wideB]]) if (wide) c.fillRect(X(body.x - wide / 2), Y(body.y0), wide * scale, (body.y0 - floor) * scale);
    if (given.wideA) c.fillRect(X(min(a.x + given.wideA / 2, b.x + given.wideB / 2)), Y(floor + 0.22), (abs(a.x - b.x) - (given.wideA + given.wideB) / 2) * scale, 0.22 * scale);
    c.globalAlpha = 1;
  }

  const order = world.bodies.map((b, i) => [b, (b.given.depth ?? (b.still ? 0 : 1)) * 1e4 + i + (b.given.soft && b.given.face ? 5e3 : 0)]).sort((a, b) => a[1] - b[1]).map(it => it[0]);
  if (theme.shadow) shadows(order);
  const rimmed = new Set();
  for (const body of order) paint(body);

  // Springs, ropes and rods lie over what they hold, but end at the edge of a face.
  const lines = [...world.joints.filter(j => j.kind === 'rope' || j.kind === 'rod' && !j.given.hidden), ...world.springs.filter(s => !s.given.hidden)];
  const faces = new Set(lines.flatMap(it => it.places ? it.places.map(q => q.body) : [it.a, it.b]).filter(b => b.given?.face));
  c.save();
  for (const body of faces) for (const part of [...body.parts, ...trimmings(body)]) {
    c.beginPath();
    c.rect(0, 0, width, height);
    add(part);
    c.clip('evenodd');
  }
  for (const it of lines) if (it.kind === 'rope') cord(it); else if (it.kind === 'rod') bar(it); else coil(it);
  c.restore();
  for (const joint of world.joints) if ((joint.kind === 'pin' || joint.kind === 'weld') && !joint.given.hidden) {
    const [x, y] = pointOf(joint.b, joint.lb);
    c.fillStyle = joint.kind === 'pin' ? theme.ink : theme.soft;
    c.strokeStyle = theme.paper;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(X(x), Y(y), max(2.5, min(6, 0.03 * scale)), 0, 7);
    c.fill();
    c.stroke();
  }

  for (const pool of world.pools) {
    const wave = keep.waves?.get(pool), n = wave?.h.length ?? 2;
    const top = i => Y(pool.level + (wave?.h[i] ?? 0)), at = i => X(pool.x0 + (pool.x1 - pool.x0) * i / (n - 1));
    c.fillStyle = theme.water;
    c.globalAlpha = 0.42;
    c.beginPath();
    c.moveTo(X(pool.x0), Y(pool.bottom));
    for (let i = 0; i < n; i++) c.lineTo(at(i), top(i));
    c.lineTo(X(pool.x1), Y(pool.bottom));
    c.fill();
    c.globalAlpha = 0.95;
    c.strokeStyle = mix(theme.water, '#ffffff', 0.4);
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < n; i++) c[i ? 'lineTo' : 'moveTo'](at(i), top(i));
    c.stroke();
    c.globalAlpha = 1;
  }

  skin?.over?.(c, theme, frame);

  if (world.lamps.length) {
    c.globalCompositeOperation = theme.glow;
    c.lineCap = 'butt';
    const rays = lightOf(world), many = WHITE.length;
    for (let i = 0; i < rays.length; i += rays[i].white ? many : 1) {
      const fan = rays.slice(i, i + (rays[i].white ? many : 1)), joined = rays[i].white ? together(fan) : 0;
      for (const it of fan[0].pieces.slice(0, joined)) ray(it, theme.glow === 'lighter' ? `rgb(255 255 255 / ${it.power})` : theme.beam, theme.glow === 'lighter' ? 3 : 1 + 3 * it.power);
      for (const { nanometres, white, pieces } of fan) {
        const rgb = hue(nanometres);
        for (const it of pieces.slice(joined)) {
          const share = white ? rgb.map((v, k) => min(1, 1.9 * v / SUM[k])) : rgb;
          const power = white ? it.power : sqrt(it.power); // so that a faint reflection can be seen
          ray(it, `rgb(${share.map((v, k) => Math.round(255 * (theme.glow === 'lighter' ? v * power : rgb[k] * 0.85))).join(' ')} / ${theme.glow === 'lighter' ? 1 : white ? min(1, 0.16 * power) : power})`, white ? 3 : 2.5);
        }
      }
    }
    c.globalCompositeOperation = 'source-over';
    c.lineCap = 'round';
    for (const lamp of world.lamps) {
      const { x, y, angle } = lampAt(lamp, world);
      c.save();
      c.translate(X(x), Y(y));
      c.rotate(-angle);
      c.fillStyle = theme.soft;
      c.fillRect(-26, -7, 26, 14);
      c.fillStyle = lamp.nanometres ? `rgb(${hue(lamp.nanometres).map(v => Math.round(255 * v)).join(' ')})` : '#ffffff';
      c.fillRect(-5, -5, 5, 10);
      c.restore();
    }
  }

  for (const hand of world.hands) {
    const [x, y] = pointOf(hand.body, hand.at);
    c.strokeStyle = theme.ink;
    c.lineWidth = 1.5;
    c.setLineDash([3, 5]);
    c.beginPath();
    c.moveTo(X(x), Y(y));
    c.lineTo(X(hand.x), Y(hand.y));
    c.stroke();
    c.setLineDash([]);
    if (hand.force) pull(hand, X(x), Y(y));
  }
  if (!world.hands.length) keep.pull = null;
  for (const [body, fresh] of lit ?? []) rim(body, fresh);
  if (over) { c.strokeStyle = theme.ink; c.globalAlpha = 0.75; c.lineWidth = 2.5; for (const part of over.parts) if (part.kind === 'disc' || part.kind === 'poly') { trace(part); c.stroke(); } c.globalAlpha = 1; }
  if (picked) outline(picked);
  if (show.velocity || show.forces) arrows();
  for (const mark of marks) sign(mark);
  c.restore();

  /** How many of the first pieces of a white beam are the same for all its colours, so that it is still white there. */
  function together(fan) {
    const near = (p, q) => ['x0', 'y0', 'x1', 'y1'].every(key => abs(p[key] - q[key]) * scale < (theme.glow === 'lighter' ? 0.6 : 4)); // on paper the colours add up to brown, so a narrow fan counts as white
    let n = 0;
    while (fan.every(({ pieces }) => pieces[n] && near(pieces[n], fan[0].pieces[n]))) n++;
    return n;
  }
  function ray(it, ink, wide) {
    c.strokeStyle = ink;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(X(it.x0), Y(it.y0));
    c.lineTo(X(it.x1), Y(it.y1));
    c.stroke();
  }
  function add(part, dx = 0, dy = 0) {
    if (part.kind === 'disc') { c.moveTo(X(part.wx) + part.r * scale + dx, Y(part.wy) + dy); c.arc(X(part.wx) + dx, Y(part.wy) + dy, part.r * scale, 0, 2 * PI, true); }
    else if (part.kind === 'poly') { for (let i = 0; i < part.wp.length; i += 2) c[i ? 'lineTo' : 'moveTo'](X(part.wp[i]) + dx, Y(part.wp[i + 1]) + dy); c.closePath(); }
  }
  function trace(part) { c.beginPath(); add(part); }
  /** All the shadows as one shape, so that they don't darken one another. */
  function shadows(list) {
    const [dx, dy, ink] = theme.shadow;
    c.beginPath();
    for (const body of list) {
      const { given } = body;
      if (given.unseen || given.glass || given.look === 'ring') continue;
      for (const part of body.parts) if (part.kind === 'disc') add(given.soft && !given.face ? { ...part, r: part.r * given.soft } : part, dx, dy); else if (part.kind === 'poly' && part.wp.length > 4) add(part, dx, dy);
    }
    c.fillStyle = ink;
    c.fill();
  }
  /** A solid part in the look's own paint. */
  function coat(body, part, main) {
    const about = part.kind === 'disc' ? { round: true, x: X(part.wx), y: Y(part.wy), r: part.r * scale, half: part.r * scale, along: -body.a } : box(part);
    skin.coat(c, theme, { trace: () => trace(part), main, turn: -body.a, still: body.still, ...about });
  }
  function box({ wp }) {
    const flat = wp.map((v, i) => i % 2 ? Y(v) : X(v)), xs = flat.filter((_, i) => i % 2 === 0), ys = flat.filter((_, i) => i % 2);
    const low = [min(...xs), min(...ys)], high = [max(...xs), max(...ys)];
    return { x: (low[0] + high[0]) / 2, y: (low[1] + high[1]) / 2, r: hypot(high[0] - low[0], high[1] - low[1]) / 2, ...lie(flat) };
  }
  /** A line with a darker one under it, where the look has that, so that it stands out from what lies behind. */
  function lined(path, ink, wide) {
    c.lineWidth = wide;
    if (theme.under) { c.strokeStyle = theme.under; c.lineWidth = wide + 2; path(); c.stroke(); c.lineWidth = wide; }
    c.strokeStyle = ink;
    path();
    c.stroke();
  }
  function paint(body) {
    const { given } = body, main = colour(given, body.id), glass = given.glass;
    if (given.unseen) return;
    if (given.look === 'ring') return hoop(body, main);
    if (given.teeth) return wheel(body, main);
    for (const part of body.parts) {
      if (part.kind === 'half') {
        const far = (width + height) / scale + hypot(view.x - body.x, view.y - body.y), tx = -part.wny, ty = part.wnx;
        const strip = thick => {
          c.beginPath();
          for (const [i, [along, deep]] of [[-far, 0], [far, 0], [far, -thick], [-far, -thick]].entries()) c[i ? 'lineTo' : 'moveTo'](X(body.x + tx * along + part.wnx * deep), Y(body.y + ty * along + part.wny * deep));
        };
        if (skin) skin.land(c, theme, { fill: () => strip(far), band: d => strip(d / scale), along: atan2(-ty, tx) });
        else { strip(far); c.fillStyle = theme.ground; c.fill(); }
        c.strokeStyle = theme.edge;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(X(body.x - far * tx), Y(body.y - far * ty));
        c.lineTo(X(body.x + far * tx), Y(body.y + far * ty));
        c.stroke();
      } else if (part.kind === 'arc' || part.wp?.length === 4) {
        lined(() => {
          c.beginPath();
          if (part.kind === 'arc') { const from = part.wfrom, to = from + part.sweep; c.arc(X(part.wx), Y(part.wy), part.r * scale, -from, -to, part.sweep > 0); }
          else { c.moveTo(X(part.wp[0]), Y(part.wp[1])); c.lineTo(X(part.wp[2]), Y(part.wp[3])); }
        }, given.colour === undefined ? theme.edge : main, max(3, 0.03 * scale));
      }
    }
    if (given.soft && !given.face) { // one of the many weights in something soft, drawn so large that they run together
      if (skin && !rimmed.has(main)) { // one edge round them all, under the first
        rimmed.add(main);
        c.beginPath();
        for (const it of world.bodies) if (it.given.soft && !it.given.face && colour(it.given, it.id) === main) add({ ...it.parts[0], r: it.given.soft * it.parts[0].r + 2.2 / scale });
        c.fillStyle = theme.board ? mix(main, '#ffffff', 0.25) : mix(main, theme.deep ?? theme.ink, 0.6);
        c.fill();
      }
      c.fillStyle = skin && !theme.deep ? mix(theme.paper, main, 0.4) : main;
      c.beginPath();
      add({ ...body.parts[0], r: given.soft * body.parts[0].r });
      c.fill();
      return;
    }
    const solid = body.parts.filter(p => p.kind === 'disc' || p.kind === 'poly' && p.wp.length > 4);
    if (!solid.length) return;
    if (given.face === 'cat') for (const ear of trimmings(body)) if (skin) coat(body, ear, main); else { trace(ear); c.fillStyle = main; c.fill(); } // behind the head
    const fill = body.still && given.colour === undefined ? theme.ground : main;
    const own = skin && !glass && !given.mirror && !given.stroke;
    c.fillStyle = c.strokeStyle = fill;
    c.globalAlpha = glass ? 0.28 : 1;
    if (own) for (const part of solid) coat(body, part, fill);
    else for (const part of solid) { trace(part); c.fill(); if (!glass && solid.length > 1) { c.lineWidth = 1; c.stroke(); } }
    c.globalAlpha = 1;
    if (glass || given.mirror) {
      c.strokeStyle = given.mirror ? theme.ink : mix(fill, '#ffffff', 0.35);
      c.lineWidth = given.mirror ? 3 : 1.5;
      for (const part of solid) { trace(part); c.stroke(); }
    } else if (!own && solid.length === 1) {
      c.strokeStyle = mix(fill, theme.shade, 0.35);
      c.lineWidth = given.stroke ?? max(1, thin);
      if (given.stroke) c.strokeStyle = fill;
      trace(solid[0]);
      c.stroke();
    }
    if (given.face === 'cat') cat(body, solid[0], main);
    else if (given.face === 'duck') duck(body);
    else if (solid.length === 1 && solid[0].kind === 'disc' && !body.still && !glass && !given.plain) {
      const { wx, wy, r } = solid[0]; // a mark, so that one sees it turn
      c.strokeStyle = mix(fill, theme.shade, 0.35);
      c.lineWidth = max(1.5, 0.1 * r * scale);
      c.beginPath();
      c.moveTo(X(wx + 0.25 * r * body.cos), Y(wy + 0.25 * r * body.sin));
      c.lineTo(X(wx + 0.75 * r * body.cos), Y(wy + 0.75 * r * body.sin));
      c.stroke();
    }
    if (given.label) {
      const over = skin && !theme.deep; // words over hatching get a rim of paper
      c.fillStyle = over || theme.shade === fill ? theme.ink : '#16141c';
      const size = max(10, min(18, 0.5 * (body.y1 - body.y0) * scale, 1.5 * (body.x1 - body.x0) * scale / given.label.length));
      c.font = `600 ${size}px ${theme.font}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (over) { c.strokeStyle = mix(theme.paper, fill, 0.3); c.lineWidth = 5; c.strokeText(given.label, X(body.x), Y(body.y)); }
      c.fillText(given.label, X(body.x), Y(body.y));
    }
  }
  function hoop(body, main) {
    const [{ wx, wy, r }] = body.parts;
    lined(() => { c.beginPath(); c.arc(X(wx), Y(wy), 0.92 * r * scale, 0, 7); }, main, 0.16 * r * scale);
    c.fillStyle = theme.ink;
    c.beginPath();
    c.arc(X(wx + 0.92 * r * body.cos), Y(wy + 0.92 * r * body.sin), max(2, 0.07 * r * scale), 0, 7);
    c.fill();
  }
  // Teeth as trapeziums half above and half below the rolling circle, with a gap opposite each tooth of its neighbour.
  function wheel(body, main) {
    const [{ wx, wy, r }] = body.parts, n = body.given.teeth, high = min(0.12 * r, 2.2 * r / n), start = body.a + (body.given.mesh ?? 0);
    const at = (angle, d) => [X(wx + d * cos(angle)), Y(wy + d * sin(angle))], one = 2 * PI / n;
    const holes = r * scale > 26 ? 5 : 0;
    const outline = () => {
      c.beginPath();
      for (let i = 0; i < n; i++) for (const [f, d] of [[-0.27, -1], [-0.13, 1], [0.13, 1], [0.27, -1]]) c.lineTo(...at(start + (i + f) * one, r + d * high / 1.1));
      c.closePath();
      for (let i = 0; i < holes; i++) { const [x, y] = at(body.a + i * 2 * PI / holes, 0.58 * r); c.moveTo(x + 0.17 * r * scale, y); c.arc(x, y, 0.17 * r * scale, 0, 2 * PI); }
    };
    if (skin) skin.coat(c, theme, { trace: outline, main, x: X(wx), y: Y(wy), r: r * scale, half: r * scale, turn: -body.a, along: -body.a, round: true, still: body.still, rule: 'evenodd' });
    else {
      outline();
      c.fillStyle = main;
      c.fill('evenodd');
      c.strokeStyle = mix(main, theme.shade, 0.35);
      c.lineWidth = max(1, thin);
      c.stroke();
    }
    c.fillStyle = theme.ink;
    c.beginPath();
    c.arc(...at(body.a, holes ? 0.86 * r : 0.6 * r), max(1.5, 0.035 * r * scale), 0, 7);
    c.fill();
  }
  function afraid(body) { return min(1, max(0, hypot(body.vx, body.vy) - 3) / 8); }
  /** What a face has outside its body: the ears of a cat, laid back at speed, or the beak of a duck. */
  function trimmings(body) {
    const { wx, wy, r } = body.given.face === 'cat' ? body.parts[0] : body.parts.findLast(p => p.kind === 'disc'), fear = afraid(body);
    const shapes = body.given.face === 'cat' ? [-1, 1].map(way => [[way * 0.93, -0.36], [way * (0.86 + 0.25 * fear), -1.28 + 0.35 * fear], [way * 0.2, -0.9], [way * 0.4, -0.3]]) : [[[0.75, -0.2], [1.65, 0.08], [0.78, 0.36]]];
    return shapes.map(corners => ({ kind: 'poly', wp: corners.flatMap(([u, v]) => [wx + r * (body.cos * u + body.sin * v), wy + r * (body.sin * u - body.cos * v)]) }));
  }
  function cat(body, { wx, wy, r }, main) {
    const size = r * scale, fear = afraid(body);
    c.save();
    c.translate(X(wx), Y(wy));
    c.rotate(-body.a);
    c.scale(size, size);
    c.fillStyle = main;
    c.strokeStyle = mix(main, theme.shade, 0.35);
    c.lineWidth = 0.06;
    // It looks where it is going, or at whoever holds the pointer.
    let ex = look[0] - X(wx), ey = look[1] - Y(wy);
    if (hypot(body.vx, body.vy) > 1) { ex = body.vx; ey = -body.vy; }
    const far = hypot(ex, ey) || 1, lx = 0.09 * (body.cos * ex - body.sin * ey) / far, ly = 0.09 * (body.sin * ex + body.cos * ey) / far;
    for (const way of [-1, 1]) {
      c.fillStyle = '#fffdf5';
      c.beginPath();
      c.ellipse(way * 0.36, -0.12, 0.23, 0.24 + 0.06 * fear, 0, 0, 7);
      c.fill();
      c.fillStyle = '#16141c';
      c.beginPath();
      c.ellipse(way * 0.36 + lx, -0.12 + ly, 0.1 + 0.03 * fear, 0.16 - 0.03 * fear, 0, 0, 7);
      c.fill();
      c.strokeStyle = '#16141c';
      c.lineWidth = 0.035;
      for (const k of [-1, 1]) { c.beginPath(); c.moveTo(way * 0.48, 0.3 + 0.05 * k); c.lineTo(way * 1.02, 0.26 + 0.15 * k); c.stroke(); }
    }
    c.fillStyle = '#16141c';
    c.beginPath();
    c.moveTo(-0.08, 0.18); c.lineTo(0.08, 0.18); c.lineTo(0, 0.28);
    c.fill();
    c.lineWidth = 0.05;
    c.beginPath();
    if (fear > 0.5) { c.ellipse(0, 0.5, 0.13, 0.17, 0, 0, 7); c.fill(); } else { c.moveTo(-0.22, 0.36); c.quadraticCurveTo(-0.11, 0.52, 0, 0.3); c.quadraticCurveTo(0.11, 0.52, 0.22, 0.36); c.stroke(); }
    c.restore();
  }
  function duck(body) {
    const head = body.parts.findLast(p => p.kind === 'disc');
    c.fillStyle = '#ff7a2f';
    trace(trimmings(body)[0]);
    c.fill();
    c.save();
    c.translate(X(head.wx), Y(head.wy));
    c.rotate(-body.a);
    c.scale(head.r * scale, head.r * scale);
    c.fillStyle = '#16141c';
    c.beginPath();
    c.arc(0.35, -0.22, 0.15, 0, 7);
    c.fill();
    c.restore();
  }
  function cord(joint) {
    const { places, taut } = joint;
    const wide = max(1.5, 0.014 * scale), path = () => {
      c.beginPath();
      places.slice(1).forEach((to, i) => {
        const it = span(places[i], to);
        if (taut) { c[i ? 'lineTo' : 'moveTo'](X(it.p[0]), Y(it.p[1])); c.lineTo(X(it.q[0]), Y(it.q[1])); } else {
          // A slack rope hangs through by about what it has to spare.
          const spare = sqrt(max(0, -joint.rows[0].C) * it.length * 0.4) / (places.length - 1);
          c[i ? 'lineTo' : 'moveTo'](X(it.p[0]), Y(it.p[1]));
          c.quadraticCurveTo(X((it.p[0] + it.q[0]) / 2), Y((it.p[1] + it.q[1]) / 2 - 2 * spare), X(it.q[0]), Y(it.q[1]));
        }
        if (to.r && i < places.length - 2) {
          const [cx, cy] = pointOf(to.body, to.at), next = span(to, places[i + 2]);
          c.arc(X(cx), Y(cy), to.r * scale, -atan2(it.q[1] - cy, it.q[0] - cx), -atan2(next.p[1] - cy, next.p[0] - cx), to.turn > 0);
        }
      });
    };
    c.globalAlpha = theme.under ? 1 : 0.85;
    lined(path, theme.cord ?? theme.ink, wide);
    if (theme.twist) { // laid rope
      c.strokeStyle = theme.twist;
      c.setLineDash([1.6, 3.2]);
      path();
      c.stroke();
      c.setLineDash([]);
    }
    c.globalAlpha = 1;
  }
  function bar(joint) {
    const [ax, ay] = pointOf(joint.a, joint.la), [bx, by] = pointOf(joint.b, joint.lb), most = joint.given.breaks;
    // In a frame that can break, red is stretched and blue is squeezed, up to what it bears.
    const strain = most ? max(-1, min(1, -joint.force / most)) : 0;
    lined(() => { c.beginPath(); c.moveTo(X(ax), Y(ay)); c.lineTo(X(bx), Y(by)); }, most ? mix(wire, strain > 0 ? theme.pull : theme.press, min(1, sqrt(abs(strain)))) : wire, most ? max(3, 0.07 * scale) : max(2, 0.022 * scale));
  }
  function coil(s) {
    const [ax, ay] = pointOf(s.a, s.la), [bx, by] = pointOf(s.b, s.lb), x0 = X(ax), y0 = Y(ay), dx = X(bx) - x0, dy = Y(by) - y0, d = hypot(dx, dy);
    if (d < 1) return;
    const strain = s.rest ? max(-1, min(1, 1.5 * (s.length - s.rest) / s.rest)) : 0;
    const ink = mix(wire, strain > 0 ? theme.pull : theme.press, abs(strain));
    if (s.given.thin || s.pullsOnly) { lined(() => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + dx, y0 + dy); }, ink, max(1, 0.012 * scale)); return; }
    const ux = dx / d, uy = dy / d, turns = max(4, min(16, Math.round((s.rest || 1) * 11))), wide = min(11, max(3, 0.06 * scale)), end = min(8, 0.08 * d);
    lined(() => {
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x0 + ux * end, y0 + uy * end);
      for (let i = 0; i < 2 * turns; i++) {
        const along = end + (d - 2 * end) * (i + 0.5) / (2 * turns), side = i % 2 ? wide : -wide;
        c.lineTo(x0 + ux * along - uy * side, y0 + uy * along + ux * side);
      }
      c.lineTo(x0 + dx - ux * end, y0 + dy - uy * end);
      c.lineTo(x0 + dx, y0 + dy);
    }, ink, max(1.5, 0.016 * scale));
  }
  // What a nudge has reached, bright at first and then fainter.
  function rim(body, fresh) {
    c.strokeStyle = theme.total;
    c.globalAlpha = 0.45 + 0.55 * fresh;
    c.lineWidth = 2 + 4 * fresh;
    for (const part of body.parts) if (part.kind === 'disc' || part.kind === 'poly') { trace(part); c.stroke(); }
    c.globalAlpha = 1;
  }
  function outline(body) {
    c.strokeStyle = theme.ink;
    c.lineWidth = 2;
    c.setLineDash([5, 4]);
    for (const part of body.parts) if (part.kind === 'disc' || part.kind === 'poly') { trace(part); c.stroke(); }
    c.setLineDash([]);
  }
  function arrow(x, y, dx, dy, ink, wide = 2.5) {
    const d = hypot(dx, dy);
    if (d < 4) return;
    const ux = dx / d, uy = dy / d, head = min(10, 0.5 * d);
    c.strokeStyle = c.fillStyle = ink;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + dx - ux * head, y + dy - uy * head);
    c.stroke();
    c.beginPath();
    c.moveTo(x + dx, y + dy);
    c.lineTo(x + dx - ux * head - uy * head * 0.55, y + dy - uy * head + ux * head * 0.55);
    c.lineTo(x + dx - ux * head + uy * head * 0.55, y + dy - uy * head - ux * head * 0.55);
    c.fill();
  }
  /** The force of a hand, from where it holds: an arrow, and its size on the other side, where neither the pointer nor a finger is. */
  function pull(hand, x, y) {
    if (keep.pull?.hand !== hand) keep.pull = { hand, fx: hand.force[0], fy: hand.force[1] };
    const it = keep.pull; // eased over a few frames, so that the digits can be read
    it.fx += 0.3 * (hand.force[0] - it.fx);
    it.fy += 0.3 * (hand.force[1] - it.fy);
    const size = hypot(it.fx, it.fy), ux = it.fx / (size || 1), uy = -it.fy / (size || 1), full = min(width, height);
    const long = show.forces && keep.unit ? min(0.6 * full, size * keep.unit) : full * pullLength(size, (hand.m ?? hand.body.m) * 9.81); // beside the other forces it has their scale
    arrow(x, y, ux * (long + 2), uy * (long + 2), theme.paper, 8);
    arrow(x, y, ux * long, uy * long, theme.force, 4);
    c.beginPath();
    c.arc(x, y, 4, 0, 7);
    c.fillStyle = theme.force;
    c.fill();
    c.font = `600 ${theme.board ? 17 : 15}px ${theme.font}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = theme.ink;
    const words = newtons(size), half = c.measureText(words).width / 2, firm = min(1, long / 14); // with next to no force it has no direction either
    say(words, max(half + 6, min(width - half - 6, x - firm * ux * (half + 14))), max(14, min(height - 14, y - firm * uy * 22 + (1 - firm) * 22)));
  }
  function arrows() {
    // One thing if it is picked, everything that moves otherwise. A picked thing also gets the names of its forces.
    const free = world.bodies.filter(b => !b.still), few = picked ? [picked] : free.slice(0, 40);
    if (show.forces) {
      const lists = few.map(b => [b, world.forcesOn(b)]);
      const most = max(1e-9, ...lists.flatMap(([, list]) => list.map(f => hypot(f.fx, f.fy))), ...world.hands.map(it => hypot(...it.force ?? [0, 0])));
      const unit = keep.unit = keep.unit ? keep.unit + 0.08 * (min(height, width) * 0.24 / most - keep.unit) : min(height, width) * 0.24 / most;
      for (const [b, list] of lists) {
        let fx = 0, fy = 0;
        c.font = `13px ${theme.font}`;
        c.textBaseline = 'middle';
        for (const f of list) {
          fx += f.fx;
          fy += f.fy;
          if (f.kind === 'hand') continue; // that one is always there
          const x = X(f.x), y = Y(f.y), dx = f.fx * unit, dy = -f.fy * unit;
          arrow(x, y, dx, dy, theme.force);
          if (picked && hypot(dx, dy) > 14) {
            c.textAlign = dx < -1 ? 'right' : 'left';
            say(f.kind, x + dx + (dx < -1 ? -7 : 7), y + dy);
          }
        }
        if (picked) arrow(X(b.x), Y(b.y), fx * unit, -fy * unit, theme.total, 4);
      }
    }
    if (show.velocity) {
      const most = max(1e-9, ...few.map(b => hypot(b.vx, b.vy))), unit = keep.pace = max(keep.pace ?? 0, 0) ? keep.pace + 0.05 * (min(height, width) * 0.2 / max(most, 0.3) - keep.pace) : min(height, width) * 0.2 / max(most, 0.3);
      for (const b of few) arrow(X(b.x), Y(b.y), b.vx * unit, -b.vy * unit, theme.velocity);
    }
  }
  /** Words with a rim of paper, so that they can be read where lines run behind them. */
  function say(words, x, y) {
    const ink = c.fillStyle;
    c.lineWidth = 4;
    c.strokeStyle = theme.paper;
    c.strokeText(words, x, y);
    c.strokeStyle = c.fillStyle = ink;
    c.lineWidth = 2;
    c.fillText(words, x, y);
  }
  // Things that a scene marks: a flag at a place, a line at a height, words.
  function sign({ kind, x = 0, y = 0, words, tone = 'ink', to, points, room = Infinity }) {
    const ink = theme[tone] ?? tone;
    c.strokeStyle = c.fillStyle = ink;
    c.lineWidth = 2;
    c.font = `600 ${theme.board ? 15 : 14}px ${theme.font}`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    if (kind === 'flag') {
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x), Y(y) - 44); c.stroke();
      c.beginPath(); c.moveTo(X(x), Y(y) - 44); c.lineTo(X(x) + 24, Y(y) - 36); c.lineTo(X(x), Y(y) - 28); c.fill();
      if (words) say(words, min(X(x) + 28, width - c.measureText(words).width - 6), Y(y) - 36);
    } else if (kind === 'level') {
      c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(0, Y(y)); c.lineTo(width, Y(y)); c.stroke();
      c.setLineDash([]);
      if (words) say(words, 12, Y(y) - 12);
    } else if (kind === 'span') {
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(to[0]), Y(to[1])); c.stroke();
      const nx = Y(to[1]) - Y(y), ny = X(x) - X(to[0]), d = hypot(nx, ny) || 1;
      for (const [px, py] of [[X(x), Y(y)], [X(to[0]), Y(to[1])]]) { c.beginPath(); c.moveTo(px - 5 * nx / d, py - 5 * ny / d); c.lineTo(px + 5 * nx / d, py + 5 * ny / d); c.stroke(); }
      if (words) say(words, (X(x) + X(to[0])) / 2 + 8, (Y(y) + Y(to[1])) / 2);
    } else if (kind === 'ray') {
      c.globalAlpha = 0.7;
      c.setLineDash([4, 6]);
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(to[0]), Y(to[1])); c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    } else if (kind === 'path') { c.beginPath(); points.forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](X(px), Y(py))); c.stroke(); } else if (kind === 'dot') { c.beginPath(); c.arc(X(x), Y(y), 5, 0, 7); c.fill(); } else if (kind === 'words') write(words, X(x), Y(y), room * scale);
  }
  /** Words about a point. They stay in the picture, on two lines where it is narrow, and those that belong to a thing `most` pixels long are as small as it asks, or left out. */
  function write(words, x, y, most) {
    c.textAlign = 'center';
    const font = theme.board ? 15 : 14, full = width - 12, across = line => c.measureText(line).width, wide = across(words);
    const all = words.split(' '), half = wide > full && !(most < wide) ? all.findIndex((_, i) => across(all.slice(0, i + 1).join(' ')) > wide / 2) : 0;
    const lines = half > 0 ? [all.slice(0, half).join(' '), all.slice(half).join(' ')] : [words], least = max(...lines.map(across)), size = font * min(1, most / wide, full / least);
    if (most < wide && size < 8) return;
    c.font = `600 ${size}px ${theme.font}`;
    const step = 1.25 * size, last = max((lines.length - 0.5) * step + 3, min(height - 0.5 * step - 3, y));
    lines.forEach((line, i) => { const side = across(line) / 2 + 6; say(line, max(side, min(width - side, x)), last + (i - lines.length + 1) * step); });
  }
}

/** Trails and ripples, moved on by one frame. The ripples are for the eye alone: the water in the sums is flat. */
export function keepUp(keep, world, dt) {
  keep.trails ??= new Map();
  keep.waves ??= new Map();
  for (const body of world.bodies) {
    if (!body.given.trail) continue;
    if (!keep.trails.has(body)) keep.trails.set(body, []);
    const trail = keep.trails.get(body), at = body.given.trail === true ? [0, 0] : [body.given.trail[0] - body.centre[0], body.given.trail[1] - body.centre[1]];
    trail.push([...pointOf(body, at), world.time]); // when, so that it can go back in time
    if (trail.length > (body.given.trailLength ?? 260)) trail.shift();
  }
  for (const body of keep.trails.keys()) if (!world.bodies.includes(body)) keep.trails.delete(body);
  for (const pool of world.pools) {
    const wide = pool.x1 - pool.x0, n = min(240, max(40, Math.round(wide * 24)));
    if (!keep.waves.has(pool)) keep.waves.set(pool, { h: new Float64Array(n), v: new Float64Array(n), owed: 0 });
    // Waves run at 2 m/s, and always in steps of the same length, however long a frame takes. Steps as uneven as the frames would feed the shortest waves, and the water would turn
    // to teeth. A step is a sixtieth of a second or less, and short enough for a wave to cross at most 0.3 of a cell. A little stickiness takes the shortest waves away first, as in
    // real water. It goes by cells and not by metres, so that a cup and a lake are both calm.
    const wave = keep.waves.get(pool), { h, v } = wave, cell = wide / (n - 1), step = min(1 / 60, 0.15 * cell), pull = step * 4 / cell ** 2, sticky = 0.01, fade = Math.exp(-0.9 * step), gain = new Float64Array(n);
    const pushed = [];
    for (const { body } of pool.inside) if (body.y1 > pool.level && hypot(body.vx, body.vy) >= 0.02) {
      const half = max(cell, (body.x1 - body.x0) / 2), from = max(1, Math.floor((body.x - 1.3 * half - pool.x0) / cell)), to = min(n - 2, Math.ceil((body.x + 1.3 * half - pool.x0) / cell));
      for (let i = from; i <= to; i++) {
        const x = pool.x0 + i * cell - body.x;
        pushed.push([i, step * 8 * max(-0.5, min(0.5, body.vy * (abs(x) > half ? -0.8 : 0.5) + 0.3 * body.vx * Math.sign(x)))]);
      }
    }
    for (wave.owed += dt; wave.owed >= step; wave.owed -= step) {
      for (const [i, push] of pushed) v[i] += push;
      for (let i = 0; i < n; i++) gain[i] = pull * (h[max(0, i - 1)] + h[min(n - 1, i + 1)] - 2 * h[i]) + sticky * (v[max(0, i - 1)] + v[min(n - 1, i + 1)] - 2 * v[i]);
      for (let i = 0; i < n; i++) { v[i] = (v[i] + gain[i]) * fade; h[i] = max(-0.12, min(0.12, h[i] + step * v[i])); }
    }
    const mean = h.reduce((a, b) => a + b, 0) / n;
    for (let i = 0; i < n; i++) h[i] -= mean;
  }
}
