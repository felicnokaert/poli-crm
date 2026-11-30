// Prueba de humo (30/11, Felipe: «que no vuelva a pasar»): abre la app YA ARMADA (dist/) en Chromium y falla si la
// pantalla muestra «Algo falló en la app» o si hay un error de JavaScript al arrancar. Así un error como el
// «Cannot access 'P' before initialization» del 30/11 no llega a producción.
// Uso: npm run build && node scripts/smoke-app.mjs. Si no hay Playwright/Chromium en la máquina, avisa y no frena.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';

const dist = join(process.cwd(), 'dist');
if (!existsSync(join(dist, 'index.html'))) { console.error('smoke-app: falta dist/ (corré la compilación antes).'); process.exit(1); }

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  // require (no import) respeta NODE_PATH: así anda con un Playwright instalado global (CI) o el de esta máquina.
  for (const base of [import.meta.url, '/opt/node-tools/']) {
    try { ({ chromium } = createRequire(base)('playwright')); break; } catch { /* probar el siguiente */ }
  }
}
if (!chromium) { console.warn('smoke-app: no hay Playwright en esta máquina; se saltea la prueba de humo.'); process.exit(0); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(dist, path);
  if (!existsSync(file) || path.endsWith('/')) file = existsSync(join(file, 'index.html')) ? join(file, 'index.html') : join(dist, 'index.html');
  try {
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    response.end(await readFile(file));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
let browser;
try {
  browser = await chromium.launch();
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 780 }]) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (error) => problems.push(`${viewport.width}px · ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error' && /before initialization|is not defined|is not a function|Cannot read prop/i.test(message.text())) problems.push(`${viewport.width}px · ${message.text().split('\n')[0]}`); });
    // Afuera no hay internet de verdad: cortamos todo lo que no sea la app para que no espere.
    await page.route((target) => !target.href.startsWith(url), (route) => route.abort());
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    const text = await page.textContent('body');
    if (/Algo falló en la app/.test(text || '')) problems.push(`${viewport.width}px · la pantalla muestra «Algo falló en la app»`);
    if (!String(text || '').trim()) problems.push(`${viewport.width}px · la pantalla quedó en blanco`);
    await page.close();
  }
} finally {
  await browser?.close();
  server.close();
}
if (problems.length) {
  console.error(`smoke-app: la app NO arranca bien:\n- ${[...new Set(problems)].join('\n- ')}`);
  process.exit(1);
}
console.log('smoke-app: la app armada abre bien (compu y celular).');
