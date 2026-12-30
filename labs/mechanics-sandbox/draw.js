// Draws a planar world on a 2D canvas. It only reads the world, so any page, slide or still can use it.
import { pointOf, span } from '../../js/planar.js';
import { traceRay } from '../../js/light-rays.js';

const { abs, atan2, cos, hypot, max, min, PI, sin, sqrt } = Math;

export const themes = {
  dark: {
    paper: '#0d0c11', ink: '#f1eff6', soft: '#a9a6b6', line: '#34323f', ground: '#2a2833', edge: '#5d5a6b', shade: '#0d0c11', grid: 'rgb(255 255 255 / 0.045)',
    colours: ['#ffb35c', '#63c8ea', '#a9cf6e', '#ff8fa3', '#b9a7ff', '#ffe08a', '#5fd0be', '#e5e1ee'],
    water: '#3b8fd6', velocity: '#63c8ea', force: '#ffb35c', total: '#ff5d73', pull: '#ff7d7d', press: '#6fb1ff', glow: 'lighter',
  },
  light: {
    paper: '#f3f2f6', ink: '#1b1a21', soft: '#5d5a6b', line: '#d4d2dc', ground: '#cfccd8', edge: '#8b8798', shade: '#2a2833', grid: 'rgb(0 0 0 / 0.05)',
    colours: ['#e8862a', '#2a93bd', '#6f9a2c', '#d9536c', '#7a62d6', '#d8a820', '#1b9482', '#77738a'],
    water: '#3b8fd6', velocity: '#086788', force: '#b3560a', total: '#b3261e', pull: '#c43a3a', press: '#2166c2', glow: 'source-over',
  },
};

/** The part of the world that fits in width × height pixels around the box x = [left, right], y = [bottom, top]. */
export function fitView({ x, y }, width, height) {
  const scale = min(width / (x[1] - x[0]), height / (y[1] - y[0]));
  return { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, scale };
}
const mix = (a, b, t) => {
  const p = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16)), q = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

// The colour of a wavelength in nanometres, as red, green and blue from 0 to 1: a fit by eye, not colorimetry.
export function hue(nm) {
  const hump = (c, w) => Math.exp(-(((nm - c) / w) ** 2));
  return [min(1, 1.05 * hump(615, 48) + 0.35 * hump(420, 22)), min(1, 1.02 * hump(540, 42)), min(1, 1.1 * hump(455, 32))];
}
const WHITE = Array.from({ length: 28 }, (_, i) => 405 + i * (680 - 405) / 27);
const SUM = WHITE.reduce((sum, nm) => sum.map((v, i) => v + hue(nm)[i]), [0, 0, 0]);

/** What a body is for light. */
export const matter = body => body.given.glass ? { n: body.given.glass, abbe: body.given.abbe } : body.given.mirror ? { mirror: true } : null;
/** The water of a tank as something that light can enter. */
const wetShape = pool => {
  const p = [pool.x0, pool.bottom - 1, pool.x1, pool.bottom - 1, pool.x1, pool.level, pool.x0, pool.level];
  return { given: { glass: 1.333, abbe: 56 }, x: 0, y: 0, parts: [{ kind: 'poly', wp: p, wn: [0, -1, 1, 0, 0, 1, -1, 0] }] };
};
/** Where a lamp stands and points. One that sits on a body goes with it. */
export function lampAt(lamp, world) {
  if (lamp.body === undefined || lamp.body === null) return { x: lamp.at[0], y: lamp.at[1], angle: lamp.angle };
  const body = world.find(lamp.body), [x, y] = pointOf(body, lamp.at);
  return { x, y, angle: lamp.angle + body.a };
}
export function lightOf(world) {
  const shapes = [...world.pools.map(wetShape), ...world.bodies.filter(b => !b.given.dark)];
  return world.lamps.filter(lamp => !lamp.waits || world.time > 0).flatMap(lamp => {
    const from = lampAt(lamp, world), rays = lamp.nanometres ? [lamp.nanometres] : WHITE;
    return rays.map(nanometres => ({ nanometres, white: !lamp.nanometres, pieces: traceRay({ ...from, nanometres }, shapes, matter, { range: 60, faintest: lamp.nanometres ? 0.004 : 0.03, most: lamp.nanometres ? 300 : 60 }) }));
  });
}

/**
 * Draw the world. `view` is { x, y, scale } with the middle of the picture in metres and pixels per metre. `keep` holds what only the
 * picture needs from one frame to the next: trails and ripples. Everything else is optional.
 */
export function draw(c, world, { view, width, height, theme = themes.dark, show = {}, picked = null, keep = {}, marks = [], look = [0, 0] }) {
  const { scale } = view, X = x => width / 2 + (x - view.x) * scale, Y = y => height / 2 - (y - view.y) * scale;
  const thin = max(1, min(3, scale * 0.012));
  const colour = (given, id) => typeof given.colour === 'string' ? given.colour : theme.colours[(given.colour ?? id) % theme.colours.length];
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.fillStyle = theme.paper;
  c.fillRect(0, 0, width, height);

  // A grid of metres, so that sizes can be read off.
  if (show.grid !== false) {
    const cell = [0.01, 0.1, 1, 10, 100, 1000].find(it => it * scale > 34) ?? 1e4;
    c.strokeStyle = theme.grid;
    c.lineWidth = 1;
    c.beginPath();
    for (let x = Math.ceil((view.x - width / 2 / scale) / cell) * cell; X(x) < width; x += cell) { c.moveTo(Math.round(X(x)) + 0.5, 0); c.lineTo(Math.round(X(x)) + 0.5, height); }
    for (let y = Math.ceil((view.y - height / 2 / scale) / cell) * cell; Y(y) > 0; y += cell) { c.moveTo(0, Math.round(Y(y)) + 0.5); c.lineTo(width, Math.round(Y(y)) + 0.5); }
    c.stroke();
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
    if (given.wideA) c.fillRect(X(min(a.x - given.wideA / 2, b.x - given.wideB / 2)), Y(floor + 0.12), (abs(a.x - b.x) + (given.wideA + given.wideB) / 2) * scale, 0.12 * scale);
    c.globalAlpha = 1;
  }

  const order = world.bodies.map((b, i) => [b, (b.given.depth ?? (b.still ? 0 : 1)) * 1e4 + i]).sort((a, b) => a[1] - b[1]).map(it => it[0]);
  for (const body of order) paint(body);

  // Springs, ropes and rods lie over what they hold.
  for (const joint of world.joints) {
    if (joint.kind === 'rope') cord(joint);
    if (joint.kind === 'rod' && !joint.given.hidden) bar(joint);
  }
  for (const s of world.springs) if (!s.given.hidden) coil(s);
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

  if (world.lamps.length) {
    c.globalCompositeOperation = theme.glow;
    c.lineCap = 'butt';
    for (const { nanometres, white, pieces } of lightOf(world)) {
      const rgb = hue(nanometres);
      for (const it of pieces) {
        const share = white ? rgb.map((v, i) => min(1, 1.9 * v / SUM[i])) : rgb;
        const power = white ? it.power : sqrt(it.power); // so that a faint reflection can be seen
        c.strokeStyle = `rgb(${share.map((v, i) => Math.round(255 * (theme.glow === 'lighter' ? v * power : rgb[i] * 0.85))).join(' ')} / ${theme.glow === 'lighter' ? 1 : white ? min(1, 0.16 * power) : power})`;
        c.lineWidth = white ? 3 : 2.5;
        c.beginPath();
        c.moveTo(X(it.x0), Y(it.y0));
        c.lineTo(X(it.x1), Y(it.y1));
        c.stroke();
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
  }
  if (picked) outline(picked);
  if (show.velocity || show.forces) arrows();
  for (const mark of marks) sign(mark);
  c.restore();

  function trace(part) {
    c.beginPath();
    if (part.kind === 'disc') c.arc(X(part.wx), Y(part.wy), part.r * scale, 0, 2 * PI);
    else if (part.kind === 'poly') { for (let i = 0; i < part.wp.length; i += 2) c[i ? 'lineTo' : 'moveTo'](X(part.wp[i]), Y(part.wp[i + 1])); c.closePath(); }
  }
  function paint(body) {
    const { given } = body, main = colour(given, body.id), glass = given.glass;
    if (given.unseen) return;
    if (given.look === 'ring') return hoop(body, main);
    if (given.teeth) return wheel(body, main);
    for (const part of body.parts) {
      if (part.kind === 'half') {
        const far = (width + height) / scale + hypot(view.x - body.x, view.y - body.y), tx = -part.wny, ty = part.wnx;
        c.fillStyle = theme.ground;
        c.beginPath();
        for (const [i, [along, deep]] of [[-far, 0], [far, 0], [far, -far], [-far, -far]].entries()) c[i ? 'lineTo' : 'moveTo'](X(body.x + tx * along + part.wnx * deep), Y(body.y + ty * along + part.wny * deep));
        c.fill();
        c.strokeStyle = theme.edge;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(X(body.x - far * tx), Y(body.y - far * ty));
        c.lineTo(X(body.x + far * tx), Y(body.y + far * ty));
        c.stroke();
      } else if (part.kind === 'arc' || part.wp?.length === 4) {
        c.strokeStyle = given.colour === undefined ? theme.edge : main;
        c.lineWidth = max(3, 0.03 * scale);
        c.beginPath();
        if (part.kind === 'arc') { const from = part.from + body.a, to = from + part.sweep; c.arc(X(part.wx), Y(part.wy), part.r * scale, -from, -to, part.sweep > 0); }
        else { c.moveTo(X(part.wp[0]), Y(part.wp[1])); c.lineTo(X(part.wp[2]), Y(part.wp[3])); }
        c.stroke();
      }
    }
    if (given.soft && !given.face) { // one of the many weights in something soft, drawn so large that they run together
      const [{ wx, wy, r }] = body.parts;
      c.fillStyle = main;
      c.beginPath();
      c.arc(X(wx), Y(wy), given.soft * r * scale, 0, 7);
      c.fill();
      return;
    }
    const solid = body.parts.filter(p => p.kind === 'disc' || p.kind === 'poly' && p.wp.length > 4);
    if (!solid.length) return;
    const fill = body.still && given.colour === undefined ? theme.ground : main;
    c.fillStyle = c.strokeStyle = fill;
    c.globalAlpha = glass ? 0.28 : 1;
    for (const part of solid) { trace(part); c.fill(); if (!glass && solid.length > 1) { c.lineWidth = 1; c.stroke(); } }
    c.globalAlpha = 1;
    if (glass || given.mirror) {
      c.strokeStyle = given.mirror ? theme.ink : mix(fill, '#ffffff', 0.35);
      c.lineWidth = given.mirror ? 3 : 1.5;
      for (const part of solid) { trace(part); c.stroke(); }
    } else if (solid.length === 1) {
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
      c.fillStyle = theme.shade === fill ? theme.ink : '#16141c';
      const size = max(10, min(18, 0.5 * (body.y1 - body.y0) * scale, 1.5 * (body.x1 - body.x0) * scale / given.label.length));
      c.font = `600 ${size}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(given.label, X(body.x), Y(body.y));
    }
  }
  function hoop(body, main) {
    const [{ wx, wy, r }] = body.parts;
    c.strokeStyle = main;
    c.lineWidth = 0.16 * r * scale;
    c.beginPath();
    c.arc(X(wx), Y(wy), 0.92 * r * scale, 0, 7);
    c.stroke();
    c.fillStyle = theme.ink;
    c.beginPath();
    c.arc(X(wx + 0.92 * r * body.cos), Y(wy + 0.92 * r * body.sin), max(2, 0.07 * r * scale), 0, 7);
    c.fill();
  }
  // Teeth as trapeziums half above and half below the rolling circle, with a gap opposite each tooth of its neighbour.
  function wheel(body, main) {
    const [{ wx, wy, r }] = body.parts, n = body.given.teeth, high = min(0.12 * r, 2.2 * r / n), start = body.a + (body.given.mesh ?? 0);
    const at = (angle, d) => [X(wx + d * cos(angle)), Y(wy + d * sin(angle))], one = 2 * PI / n;
    c.fillStyle = main;
    c.strokeStyle = mix(main, theme.shade, 0.35);
    c.lineWidth = max(1, thin);
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a = start + i * one;
      for (const [f, d] of [[-0.27, -1], [-0.13, 1], [0.13, 1], [0.27, -1]]) c.lineTo(...at(a + f * one, r + d * high / 1.1));
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = theme.paper;
    const holes = r * scale > 26 ? 5 : 0;
    for (let i = 0; i < holes; i++) {
      c.beginPath();
      c.arc(...at(body.a + i * 2 * PI / holes, 0.58 * r), 0.17 * r * scale, 0, 7);
      c.fill();
    }
    c.fillStyle = theme.ink;
    c.beginPath();
    c.arc(...at(body.a, holes ? 0.86 * r : 0.6 * r), max(1.5, 0.035 * r * scale), 0, 7);
    c.fill();
  }
  function cat(body, { wx, wy, r }, main) {
    const size = r * scale, fear = min(1, max(0, hypot(body.vx, body.vy) - 3) / 8);
    c.save();
    c.translate(X(wx), Y(wy));
    c.rotate(-body.a);
    c.scale(size, size);
    c.fillStyle = main;
    c.strokeStyle = mix(main, theme.shade, 0.35);
    c.lineWidth = 0.06;
    for (const way of [-1, 1]) {
      c.beginPath();
      c.moveTo(way * 0.93, -0.36);
      c.lineTo(way * (0.86 + 0.25 * fear), -1.28 + 0.35 * fear);
      c.lineTo(way * 0.3, -0.95);
      c.fill();
    }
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
    c.save();
    c.translate(X(head.wx), Y(head.wy));
    c.rotate(-body.a);
    c.scale(head.r * scale, head.r * scale);
    c.fillStyle = '#ff7a2f';
    c.beginPath();
    c.moveTo(0.75, -0.2); c.lineTo(1.65, 0.08); c.lineTo(0.78, 0.36);
    c.fill();
    c.fillStyle = '#16141c';
    c.beginPath();
    c.arc(0.35, -0.22, 0.15, 0, 7);
    c.fill();
    c.restore();
  }
  function cord(joint) {
    const { places, taut } = joint;
    c.strokeStyle = theme.ink;
    c.globalAlpha = 0.85;
    c.lineWidth = max(1.5, 0.014 * scale);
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
    c.stroke();
    c.globalAlpha = 1;
  }
  function bar(joint) {
    const [ax, ay] = pointOf(joint.a, joint.la), [bx, by] = pointOf(joint.b, joint.lb), most = joint.given.breaks;
    // In a frame that can break, red is stretched and blue is squeezed, up to what it bears.
    const strain = most ? max(-1, min(1, -joint.force / most)) : 0;
    c.strokeStyle = most ? mix(theme.soft, strain > 0 ? theme.pull : theme.press, min(1, sqrt(abs(strain)))) : theme.soft;
    c.lineWidth = most ? max(3, 0.07 * scale) : max(2, 0.022 * scale);
    c.beginPath();
    c.moveTo(X(ax), Y(ay));
    c.lineTo(X(bx), Y(by));
    c.stroke();
  }
  function coil(s) {
    const [ax, ay] = pointOf(s.a, s.la), [bx, by] = pointOf(s.b, s.lb), x0 = X(ax), y0 = Y(ay), dx = X(bx) - x0, dy = Y(by) - y0, d = hypot(dx, dy);
    if (d < 1) return;
    const strain = s.rest ? max(-1, min(1, 1.5 * (s.length - s.rest) / s.rest)) : 0;
    c.strokeStyle = mix(theme.soft, strain > 0 ? theme.pull : theme.press, abs(strain));
    if (s.given.thin || s.pullsOnly) {
      c.lineWidth = max(1, 0.012 * scale);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + dx, y0 + dy); c.stroke();
      return;
    }
    const ux = dx / d, uy = dy / d, turns = max(4, min(16, Math.round((s.rest || 1) * 11))), wide = min(11, max(3, 0.06 * scale)), end = min(8, 0.08 * d);
    c.lineWidth = max(1.5, 0.016 * scale);
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x0 + ux * end, y0 + uy * end);
    for (let i = 0; i < 2 * turns; i++) {
      const along = end + (d - 2 * end) * (i + 0.5) / (2 * turns), side = i % 2 ? wide : -wide;
      c.lineTo(x0 + ux * along - uy * side, y0 + uy * along + ux * side);
    }
    c.lineTo(x0 + dx - ux * end, y0 + dy - uy * end);
    c.lineTo(x0 + dx, y0 + dy);
    c.stroke();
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
  function arrows() {
    // One thing if it is picked, everything that moves otherwise. A picked thing also gets the names of its forces.
    const free = world.bodies.filter(b => !b.still), few = picked ? [picked] : free.slice(0, 40);
    if (show.forces) {
      const lists = few.map(b => [b, world.forcesOn(b)]);
      const most = max(1e-9, ...lists.flatMap(([, list]) => list.map(f => hypot(f.fx, f.fy))));
      const unit = keep.unit = keep.unit ? keep.unit + 0.08 * (min(height, width) * 0.24 / most - keep.unit) : min(height, width) * 0.24 / most;
      for (const [b, list] of lists) {
        let fx = 0, fy = 0;
        c.font = '13px system-ui, sans-serif';
        c.textBaseline = 'middle';
        for (const f of list) {
          fx += f.fx;
          fy += f.fy;
          const x = X(f.x), y = Y(f.y), dx = f.fx * unit, dy = -f.fy * unit;
          arrow(x, y, dx, dy, theme.force);
          if (picked && hypot(dx, dy) > 14) {
            c.textAlign = dx < -1 ? 'right' : 'left';
            c.fillText(f.kind, x + dx + (dx < -1 ? -7 : 7), y + dy);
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
  // Things that a scene marks: a flag at a place, a line at a height, words.
  function sign({ kind, x = 0, y = 0, words, tone = 'ink', to, points }) {
    const ink = theme[tone] ?? tone;
    c.strokeStyle = c.fillStyle = ink;
    c.lineWidth = 2;
    c.font = '600 14px system-ui, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    if (kind === 'flag') {
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x), Y(y) - 44); c.stroke();
      c.beginPath(); c.moveTo(X(x), Y(y) - 44); c.lineTo(X(x) + 24, Y(y) - 36); c.lineTo(X(x), Y(y) - 28); c.fill();
      if (words) c.fillText(words, min(X(x) + 28, width - c.measureText(words).width - 6), Y(y) - 36);
    } else if (kind === 'level') {
      c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(0, Y(y)); c.lineTo(width, Y(y)); c.stroke();
      c.setLineDash([]);
      if (words) c.fillText(words, 12, Y(y) - 12);
    } else if (kind === 'span') {
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(to[0]), Y(to[1])); c.stroke();
      const nx = Y(to[1]) - Y(y), ny = X(x) - X(to[0]), d = hypot(nx, ny) || 1;
      for (const [px, py] of [[X(x), Y(y)], [X(to[0]), Y(to[1])]]) { c.beginPath(); c.moveTo(px - 5 * nx / d, py - 5 * ny / d); c.lineTo(px + 5 * nx / d, py + 5 * ny / d); c.stroke(); }
      if (words) c.fillText(words, (X(x) + X(to[0])) / 2 + 8, (Y(y) + Y(to[1])) / 2);
    } else if (kind === 'ray') {
      c.globalAlpha = 0.7;
      c.setLineDash([4, 6]);
      c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(to[0]), Y(to[1])); c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    } else if (kind === 'path') { c.beginPath(); points.forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](X(px), Y(py))); c.stroke(); } else if (kind === 'dot') { c.beginPath(); c.arc(X(x), Y(y), 5, 0, 7); c.fill(); } else if (kind === 'words') { c.textAlign = 'center'; c.fillText(words, X(x), Y(y)); }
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
    trail.push(pointOf(body, at));
    if (trail.length > (body.given.trailLength ?? 260)) trail.shift();
  }
  for (const body of keep.trails.keys()) if (!world.bodies.includes(body)) keep.trails.delete(body);
  for (const pool of world.pools) {
    const wide = pool.x1 - pool.x0, n = min(240, max(40, Math.round(wide * 24)));
    if (!keep.waves.has(pool)) keep.waves.set(pool, { h: new Float64Array(n), v: new Float64Array(n) });
    const { h, v } = keep.waves.get(pool), cell = wide / (n - 1);
    for (const { body } of pool.inside) if (body.y1 > pool.level) {
      const half = max(cell, (body.x1 - body.x0) / 2), side = hypot(body.vx, body.vy);
      if (side < 0.02) continue;
      const from = max(1, Math.floor((body.x - 1.3 * half - pool.x0) / cell)), to = min(n - 2, Math.ceil((body.x + 1.3 * half - pool.x0) / cell));
      for (let i = from; i <= to; i++) v[i] += dt * 8 * max(-0.5, min(0.5, body.vy * (abs(pool.x0 + i * cell - body.x) > half ? -0.8 : 0.5) + 0.3 * body.vx * Math.sign(pool.x0 + i * cell - body.x)));
    }
    const pace = min(0.45 * (cell / max(dt, 1e-3)) ** 2, 4);
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < n; i++) v[i] += dt / 2 * pace * ((h[max(0, i - 1)] + h[min(n - 1, i + 1)] - 2 * h[i]) / cell ** 2);
      for (let i = 0; i < n; i++) { v[i] *= 1 - 0.9 * dt; h[i] = max(-0.12, min(0.12, h[i] + dt / 2 * v[i])); }
    }
    const mean = h.reduce((a, b) => a + b, 0) / n;
    for (let i = 0; i < n; i++) h[i] -= mean;
  }
}
