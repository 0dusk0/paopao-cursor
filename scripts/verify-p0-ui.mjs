import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { PAOPAO_LIST } from '../web/engine/paopao_catalog.js';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = 1423;
const url = `http://127.0.0.1:${port}/dashboard.html`;
const server = spawn(process.execPath, [fileURLToPath(new URL('dev-server.mjs', import.meta.url))], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Preview server startup timed out')), 10000);
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Preview server exited: ${code}`)); });
    server.stdout.on('data', chunk => {
      if (chunk.toString().includes('dev server listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  browser = await chromium.launch({
    headless: process.env.PAOPAO_HEADFUL !== '1',
    ...(process.env.PAOPAO_BROWSER ? { executablePath: process.env.PAOPAO_BROWSER } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 820, height: 560 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(count => document.querySelectorAll('#sheet-paopao-seg button').length === count, PAOPAO_LIST.length);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.locator('#btn-sheet').click();
  const layout = await page.evaluate(() => {
    const drawer = document.querySelector('#drawer-sheet');
    const head = drawer.querySelector('.drawer-head');
    const body = drawer.querySelector('.drawer-body');
    const seg = drawer.querySelector('#sheet-paopao-seg');
    const buttons = [...seg.querySelectorAll('button')];
    const controls = [...head.querySelectorAll('h3, button')];
    const headRect = head.getBoundingClientRect();
    const rects = controls.map(el => el.getBoundingClientRect());
    const within = rect => rect.left >= headRect.left - 1 && rect.right <= headRect.right + 1;
    return {
      viewport: [innerWidth, innerHeight],
      ids: buttons.map(el => el.dataset.spaopao),
      active: seg.querySelectorAll('.active').length,
      widths: [drawer, head, body, seg, document.documentElement].map(el => [el.clientWidth, el.scrollWidth]),
      contained: rects.every(within),
      sameRow: Math.max(...rects.map(rect => rect.top + rect.height / 2)) - Math.min(...rects.map(rect => rect.top + rect.height / 2)) <= 1,
      separated: rects.every((rect, i) => i === 0 || rect.left >= rects[i - 1].right - 1),
      labelsFit: controls.every(el => el.scrollWidth <= el.clientWidth + 1),
    };
  });
  assert.deepEqual(layout.viewport, [820, 560]);
  assert.deepEqual(layout.ids, PAOPAO_LIST);
  assert.equal(layout.active, 1);
  assert.ok(layout.widths.every(([client, scroll]) => scroll <= client + 1), JSON.stringify(layout));
  assert.ok(layout.contained && layout.sameRow && layout.separated && layout.labelsFit, JSON.stringify(layout));
  console.log('820×560 layout: PASS', JSON.stringify(layout));
  const renderer = await page.evaluate(async () => {
    const { PaopaoWebGLRenderer } = await import('/engine/paopao_rig_gl.js');
    const { PaopaoRig } = await import('/engine/paopao_rig.js');
    const original = PaopaoWebGLRenderer.prototype.renderToCanvas;
    let draws = 0;
    let renderingSheet = false;
    PaopaoWebGLRenderer.prototype.renderToCanvas = function (...args) {
      const canvas = original.apply(this, args);
      if (canvas && renderingSheet) draws++;
      return canvas;
    };
    const canvas = document.querySelector('#sheet-canvas');
    const buttons = [...document.querySelectorAll('#sheet-paopao-seg button')];
    const hashes = [];
    const select = button => {
      renderingSheet = true;
      try { button.click(); } finally { renderingSheet = false; }
    };
    try {
      for (const button of buttons) {
        select(button);
        if (!button.classList.contains('active')) throw new Error(`Selection failed: ${button.dataset.spaopao}`);
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let i = 0; i < data.length; i += 4) hash = Math.imul(hash ^ data[i] ^ (data[i + 1] << 8) ^ (data[i + 2] << 16), 16777619);
        hashes.push(hash >>> 0);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      if (draws === 0 && PaopaoRig.backend === 'webgl-3d-sdf') {
        for (let i = 0; i < 5 && draws === 0; i++) {
          await new Promise(resolve => setTimeout(resolve, 200));
          select(buttons[0]);
        }
      }
      return { backend: PaopaoRig.backend, draws, hashes, size: [canvas.width, canvas.height] };
    } finally {
      PaopaoWebGLRenderer.prototype.renderToCanvas = original;
    }
  });
  assert.deepEqual(renderer.size, [960, 720]);
  assert.equal(new Set(renderer.hashes).size, PAOPAO_LIST.length, 'Every character should render a distinct preview');
  assert.deepEqual(errors, []);
  assert.ok(renderer.draws > 0, `WebGL rendering was not verified: ${JSON.stringify(renderer)}`);
  console.log('Seven character previews and WebGL: PASS', JSON.stringify(renderer));
} finally {
  try { await browser?.close(); } finally {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill();
      await Promise.race([once(server, 'exit'), delay(2000)]);
      if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL');
    }
  }
}
