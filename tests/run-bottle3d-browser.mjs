// Loopback-only runner for the same benchmark as the Node CLI. No app or
// bundler required. Only the benchmark and its numerical modules are served.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = 4177;
const wasm = process.argv[2] && await readFile(process.argv[2]);
const modules = new Set(['/tests/benchmark-bottle3d.mjs', '/js/particle-kernel.js',
  ...['', '-body', '-shape', '-wasm'].map(s => '/js/bottle3d' + s + '.js')]);
const runner = `<!doctype html><meta charset="utf-8"><title>CMKit benchmark</title><pre></pre>
<script type="module">
const report = s => { document.querySelector('pre').textContent += s + '\\n'; };
try {
  const { benchmark } = await import('/tests/benchmark-bottle3d.mjs');
  const query = new URLSearchParams(location.search);
  const options = { report };
  for (const key of ['columns', 'fill', 'trials']) {
    if (query.has(key)) options[key] = Number(query.get(key));
  }
  if (${Boolean(wasm)}) {
    options.wasm = await WebAssembly.compileStreaming(fetch('/fluid.wasm'));
  }
  report(navigator.userAgent);
  await benchmark(options);
  report('Complete');
} catch (error) {
  report(String(error));
}
</script>`;

createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  const send = (type, data) => {
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    response.end(data);
  };
  if (path === '/') return send('text/html', runner);
  if (path === '/fluid.wasm' && wasm) return send('application/wasm', wasm);
  if (modules.has(path)) return send('text/javascript', await readFile(new URL('..' + path, import.meta.url)));
  response.writeHead(404).end();
}).listen(port, '127.0.0.1', () =>
  console.log(`Keep the benchmark tab in front at http://127.0.0.1:${port}/?columns=7&fill=0.35&trials=2`));
