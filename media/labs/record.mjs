// Records the moving cards of the labs, and the stills under them:
//
//     npm install --prefix PACKAGES @napi-rs/canvas
//     node record.mjs CMKIT PACKAGES mechanics-sandbox|inverted-oscillator OUT
//
// It writes OUT/<name>.mp4 and OUT/<name>.webp, drawn by the labs' own code in CMKIT, a clone of main. The still is the first picture of
// the clip, so nothing jumps when it begins, and the end fades into the beginning. It needs ffmpeg with libx264 and libwebp.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [kit, packages, name, out] = [process.argv[2], process.argv[3], process.argv[4], process.argv[5]].map((it, i) => i === 2 ? it : resolve(it));
const { createCanvas } = createRequire(join(packages, 'node_modules/x.js'))('@napi-rs/canvas');
const [WIDTH, HEIGHT, FPS, SCALE, FADE] = [640, 400, 30, 1.5, 21]; // points, pictures a second, pixels to a point, pictures
globalThis.OffscreenCanvas = class { constructor(w, h) { return createCanvas(w, h); } };

/** Each gives the seconds it lasts, how hard it is squeezed (x264's crf), and `next(c)`, which draws the picture and goes on by one. */
const labs = {
  async 'mechanics-sandbox'() {
    const from = path => import(join(kit, path));
    const [{ sceneOf, starting }, { draw, fitView, keepUp }, { looks }, { planarWorld }] = await Promise.all(
      ['labs/mechanics-sandbox/scenes.js', 'labs/mechanics-sandbox/draw.js', 'labs/mechanics-sandbox/looks.js', 'js/planar.js'].map(from));
    const scene = sceneOf('everything'), p = starting(scene), world = planarWorld(scene.build(p)), keep = {};
    let time = 0;
    const on = until => { while (time < until - 1e-9) { time += 1 / 60; while (world.time < time) { world.step(); scene.each?.(world, p); } keepUp(keep, world, 1 / 60); } };
    on(1.1);
    return { seconds: 9, crf: 31, next(c) {
      draw(c, world, { view: fitView(scene.view(p), WIDTH, HEIGHT), width: WIDTH, height: HEIGHT, theme: looks.chalk.dark, show: {}, keep, marks: scene.marks?.(p, world, 0) ?? [] });
      on(time + 1 / FPS);
    } };
  },
  // The page itself, on its autopilot, with a stand-in for the browser. Its clock and the word Autopilot are left out.
  async 'inverted-oscillator'() {
    const colours = { wave: '#63c8ea', mark: '#ffba76', lost: '#ff7d7d', ink: '#f4f5fb', text: '#d5d8e6', soft: '#9aa0b6', line: '#2a2f42', edge: '#5a607a', well: '#0d0e14', sans: 'Inter, sans-serif' };
    const wide = 720, parts = {}, queue = [];
    let now = 0, seed = 11;
    const part = id => parts[id] ??= { id, style: {}, value: '', valueAsNumber: 1.5, checked: id === 'help', setAttribute() {}, addEventListener() {}, parentElement: { clientWidth: wide, querySelector: () => ({}) }, offsetParent: null };
    part('length').value = '1.5';
    const canvas = createCanvas(1, 1), c2 = canvas.getContext('2d'), words = c2.fillText.bind(c2);
    c2.fillText = (it, ...at) => { if (/point|reach/.test(it)) words(it, ...at); };
    Object.assign(part('yard'), { width: 0, height: 0, getContext: () => c2, getBoundingClientRect: () => ({ width: wide }) });
    for (const side of ['width', 'height']) Object.defineProperty(parts.yard, side, { get: () => canvas[side], set: v => { canvas[side] = v; } });
    const stand = { document: { getElementById: part, querySelector: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: {}, hidden: false }, location: { search: '' }, devicePixelRatio: SCALE,
      requestAnimationFrame: f => queue.push(f), cancelAnimationFrame() { queue.length = 0; }, addEventListener() {}, dispatchEvent() {}, matchMedia: () => ({ addEventListener() {} }),
      MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} }, performance: { now: () => now }, getComputedStyle: () => ({ getPropertyValue: it => colours[it.slice(2)] }) };
    for (const [key, value] of Object.entries(stand)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    await import(join(kit, 'labs/inverted-oscillator/lab.js'));
    parts.auto.onclick();
    const on = () => { for (let k = 0; k < 2; k++) { now += 500 / FPS; for (const f of queue.splice(0)) f(now); } };
    for (let i = 0; i < 18.4 * FPS; i++) on(); // the gusts are strong by now
    return { seconds: 9, crf: 26, next(c) {
      c.fillStyle = colours.well;
      c.fillRect(0, 0, WIDTH, HEIGHT);
      const tall = canvas.height / canvas.width * WIDTH;
      c.drawImage(canvas, 0, HEIGHT - tall - 4, WIDTH, tall);
      on();
    } };
  },
};

function encoder(file, ...options) {
  const it = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH * SCALE}x${HEIGHT * SCALE}`, '-r', String(FPS), '-i', '-', ...options, file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise((done, fail) => { it.on('error', fail); it.on('close', code => code ? fail(new Error(`ffmpeg stopped with ${code}`)) : done()); });
  return { add: picture => new Promise(done => it.stdin.write(picture) ? done() : it.stdin.once('drain', done)), end: () => (it.stdin.end(), closed) };
}
const { seconds, crf, next } = await labs[name](), first = [], n = seconds * FPS;
const film = encoder(join(out, `${name}.mp4`), '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slower', '-crf', String(crf), '-refs', '4',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv', '-movflags', '+faststart');
for (let i = 0; i < n + FADE; i++) {
  const canvas = createCanvas(WIDTH * SCALE, HEIGHT * SCALE), c = canvas.getContext('2d');
  c.scale(SCALE, SCALE);
  next(c);
  const picture = Buffer.from(c.getImageData(0, 0, canvas.width, canvas.height).data);
  if (!i) {
    first[0] = picture;
    const still = encoder(join(out, `${name}.webp`), '-frames:v', '1', '-vf', 'scale=640:400:flags=lanczos', '-pix_fmt', 'yuv420p', '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6');
    await still.add(picture);
    await still.end();
  }
  const s = Math.max(0, (i - n + 1) / (FADE + 1)); // the end turns into the first picture
  if (s) for (let k = 0; k < picture.length; k++) picture[k] += (first[0][k] - picture[k]) * s;
  await film.add(picture);
}
await film.end();
