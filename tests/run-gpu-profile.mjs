// Optional headless benchmark. The Node and Chromium paths run the same
// module graph. The browser receives only local test data via Playwright.
import { profileSuite, profileCase } from './profile-gpu.mjs';
import { profileSimulation, describeGPU } from '../js/gpu.js';

export async function runProfiles(gpu,wasm,settings) {
  const { requireGPU, swiftshader, stress, frames, ...options } = settings;
  if (frames) {
    const { benchmark } = await import('./benchmark-bottle3d.mjs');
    const frameTimings = [];
    await benchmark({ columns:7,fill:0.35,trials:2,wasm,report:line => frameTimings.push(line) });
    return { adapter:null,rows:[],frameTimings };
  }
  const adapter = await gpu?.requestAdapter();
  if (!adapter && requireGPU) throw new Error('No WebGPU adapter available');
  const device = await adapter?.requestDevice();
  const errors = [];
  device?.addEventListener('uncapturederror',event => errors.push(event.error.message));
  try {
    const info = device ? describeGPU(device) : null;
    if (swiftshader && !info?.software) throw new Error('Expected a software adapter');
    const rows = await profileSuite({ device,wasm,...options,report() {} });
    if (stress) {
      // Deliberately compare a faster launch beyond the short parity checks.
      const input = { ...profileCase('bottle3d'),omega:[2,1,25] };
      const profile = await profileSimulation('bottle3d',input,{device,wasm,warmup:1,samples:5,batch:4});
      rows.push({ kind:'bottle3d',scenario:{ description:'Fast spin stress case',
        omega:input.omega,columns:input.columns,fill:input.fill,ticks:30,dt:1/60,duration:0.5,units:'s' },profile });
    }
    await device?.queue.onSubmittedWorkDone();
    if (errors.length) throw new Error(errors.join('\n'));
    return { adapter:info,rows };
  } finally {
    device?.destroy();
  }
}

if (typeof process !== 'undefined' && process.versions?.node) {
  const { parseArgs } = await import('node:util');
  const { pathToFileURL } = await import('node:url');
  const { readFile } = await import('node:fs/promises');
  const file = { type:'string' }, flag = { type:'boolean' };
  const { values,positionals } = parseArgs({ allowPositionals:true,options:{
    runtime:file,browser:file,wasm:file,swiftshader:flag,stress:flag,cpu:flag,frames:flag,
    warmup:file,samples:file,batch:file,
  } });
  if ((values.browser && values.runtime) || (values.swiftshader && !values.browser) ||
      (values.cpu && (values.runtime || values.swiftshader))) {
    throw new Error('Choose one runtime. The swiftshader flag requires a test browser.');
  }
  if (values.frames && (values.runtime || values.swiftshader || values.stress || positionals.length ||
      ['warmup','samples','batch'].some(key => values[key] !== undefined))) {
    throw new Error('The fixed CPU frame test accepts only --browser, --cpu and --wasm');
  }
  const wasm = values.wasm && await readFile(values.wasm);
  const settings = { requireGPU:Boolean(values.runtime || values.swiftshader),
    swiftshader:values.swiftshader,stress:values.stress,frames:values.frames };
  for (const name of ['warmup','samples','batch']) {
    if (values[name] !== undefined) settings[name] = Number(values[name]);
  }
  if (positionals.length) settings.kinds = positionals;

  let report, engine;
  if (values.browser) {
    const { createRequire } = await import('node:module');
    const { chromium } = createRequire(import.meta.url)('playwright');
    const browser = await chromium.launch({ executablePath:values.browser,headless:true,
      args:values.swiftshader ? ['--enable-unsafe-webgpu','--use-angle=swiftshader'] : [] });
    try {
      engine = 'Chromium '+browser.version();
      const page = await browser.newPage({serviceWorkers:'block'});
      const tests = ['/tests/run-gpu-profile.mjs','/tests/profile-gpu.mjs',
        '/tests/benchmark-bottle3d.mjs','/tests/validate-gpu-deformable.mjs'];
      // Intercept the entire origin. No server, external requests, page
      // assets, shared browser profile or display are needed.
      await page.route('**/*',async route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost') return route.abort();
        const path = url.pathname;
        if (path === '/') return route.fulfill({ contentType:'text/html',body:'<!doctype html>' });
        if (path === '/fluid.wasm' && wasm) return route.fulfill({ contentType:'application/wasm',body:wasm });
        if (tests.includes(path) || /^\/js\/[a-z0-9-]+\.js$/.test(path)) {
          const body = await readFile(new URL('..'+path,import.meta.url));
          return route.fulfill({ contentType:'text/javascript',body });
        }
        return route.abort();
      });
      await page.goto('http://localhost/');
      report = await page.evaluate(async ({settings,compiled,cpu}) => {
        const { runProfiles } = await import('/tests/run-gpu-profile.mjs');
        const module = compiled ? await WebAssembly.compileStreaming(fetch('/fluid.wasm')) : undefined;
        return runProfiles(cpu ? null : navigator.gpu,module,settings);
      },{ settings,compiled:Boolean(wasm),cpu:values.cpu });
    } finally {
      await browser.close();
    }
  } else {
    engine = 'Node '+process.version;
    let gpu = values.cpu ? null : globalThis.navigator?.gpu;
    if (values.runtime) {
      const runtime = await import(pathToFileURL(values.runtime).href);
      Object.assign(globalThis,runtime.globals);
      gpu = runtime.create([]);
    }
    report = await runProfiles(gpu,wasm && await WebAssembly.compile(wasm),settings);
    gpu = null;
  }
  console.log(JSON.stringify({engine,...report},null,2));
  if (report.rows.some(row => !row.profile.chosenBackend ||
      row.profile.candidates.some(c => c.status === 'failed'))) process.exitCode = 1;
}
