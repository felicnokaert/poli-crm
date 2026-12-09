// Revisión de celular (9/12, Felipe encontró en MAS TIN → Nuevo pedido un desplegable que se salía de la pantalla:
// «que la app se revise sola antes de que me llegue algo así»). Abre la app ARMADA en Chromium a 390×844 (celular),
// en modo claro y oscuro, entra como administrador (ve todo el menú), recorre cada pantalla del menú, sus pestañas
// (hasta 2 niveles) y los formularios «Nuevo …» / «Nueva …», y en cada vista busca:
//   (a) desborde horizontal de la página (la página se puede correr de costado),
//   (b) elementos visibles cuyo borde derecho pasa el ancho de la pantalla (los 5 peores, con selector y texto),
//   (c) botones / campos / desplegables más angostos que 32 px o más altos que la pantalla.
// Las tablas dentro de un contenedor con desplazamiento propio (overflow-x: auto) no cuentan: se corren adentro.
//
// Igual que scripts/qa-perfiles.mjs: arma dist-qa (VITE_SUPABASE_URL real + clave FALSA) si falta, pone una sesión
// falsa en localStorage e intercepta TODA llamada a Supabase (tablas vacías) y a /api/* ({}). Nunca sale a internet ni
// toca la base real. Limitación: con tablas vacías, lo que solo aparece con datos (listas, tarjetas, tablas llenas)
// no se ve; con --demo se siembran los datos inventados de src/demo-data.mjs en la copia local.
//
// Salida: .audit/reporte.json, .audit/reporte.md (en español) y una captura por vista con problema (.audit/*.png).
// Uso: pnpm audit:mobile  [--temas=claro,oscuro] [--solo=mas tin,ventas] [--rapido] [--demo] [--estricto] [--todas]
// (--todas: captura de cada vista, no solo de las que tienen problemas)
// Sale con código 1 solo con --estricto y si hubo desborde (a) o (b).
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';

const started = Date.now();
const args = Object.fromEntries(process.argv.slice(2).map((arg) => { const [key, value = '1'] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const SUPABASE = 'https://nghwmtccpovrdtzvllwe.supabase.co';
const REF = 'nghwmtccpovrdtzvllwe';
const WIDTH = Number(args.ancho) || 390; // --ancho=360 (celular chico) o 768 (tablet)
const HEIGHT = Number(args.alto) || (WIDTH >= 700 ? 1024 : 844);
const OUT = join(process.cwd(), args.salida || '.audit');
const dist = join(process.cwd(), 'dist-qa');

if (!existsSync(join(dist, 'index.html')) || args.armar) {
  console.log('audit-mobile: armando dist-qa (con la base apuntada solo para interceptarla)…');
  const built = spawnSync('npx', ['-y', 'pnpm@10', 'exec', 'vite', 'build', '--outDir', 'dist-qa', '--logLevel', 'error'], { stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_ANON_KEY: 'qa-clave-falsa' } });
  if (built.status !== 0) process.exit(1);
}

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  for (const base of [import.meta.url, '/opt/node-tools/']) { try { ({ chromium } = createRequire(base)('playwright')); break; } catch { /* siguiente */ } }
}
if (!chromium) { console.warn('audit-mobile: no hay Playwright en esta máquina; no se puede revisar.'); process.exit(0); }

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(dist, path);
  if (!existsSync(file) || path.endsWith('/')) file = existsSync(join(file, 'index.html')) ? join(file, 'index.html') : join(dist, 'index.html');
  let body;
  try { body = await readFile(file); } catch { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  response.end(body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const PROFILE = { email: 'felipe@grupopoliplast.com.ar', role: 'admin' };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function fakeSession() {
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: PROFILE.email, email_confirmed_at: '2026-01-01T00:00:00Z', phone: '', app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Revisión celular' }, created_at: '2026-01-01T00:00:00Z' };
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: PROFILE.email, role: 'authenticated', aud: 'authenticated', exp })}.firma`;
  return { access_token: token, refresh_token: 'qa-refresh', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };
}

async function setupRoutes(context, session) {
  const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers }, body: JSON.stringify(body) });
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.startsWith('/auth/v1/user')) return json(route, 200, session.user);
    if (url.pathname.startsWith('/auth/v1/factors') || url.pathname.includes('/mfa')) return json(route, 200, { all: [], totp: [], phone: [] });
    if (url.pathname.startsWith('/auth/v1/')) return json(route, 200, { ...session });
    if (url.pathname.startsWith('/storage/v1/')) return json(route, 200, []);
    if (url.pathname.startsWith('/functions/v1/')) return json(route, 200, {});
    if (url.pathname.startsWith('/realtime/')) return route.abort();
    if (url.pathname.startsWith('/rest/v1/rpc/')) return json(route, 200, null);
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.replace('/rest/v1/', '');
      const wantsObject = /vnd\.pgrst\.object/.test(request.headers().accept || '');
      const rows = table === 'app_user_roles' ? [{ email: PROFILE.email, role: PROFILE.role, full_name: 'Revisión celular' }] : [];
      if (method !== 'GET' && method !== 'HEAD') return json(route, method === 'POST' ? 201 : 204, wantsObject ? {} : []);
      const range = { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' };
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...range } });
      if (wantsObject) return rows.length ? json(route, 200, rows[0], range) : json(route, 406, { code: 'PGRST116', message: 'no rows' }, range);
      return json(route, 200, rows, range);
    }
    return json(route, 200, {});
  });
  await context.route((target) => !target.href.startsWith(origin) && !target.href.startsWith(SUPABASE), (route) => route.abort());
  await context.route(`${origin}/api/**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}

// Lo que se mide en la página (corre dentro de Chromium).
function measure() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const root = document.scrollingElement || document.documentElement;
  const short = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    if (cls.length) s += `.${cls.join('.')}`;
    const parent = el.parentElement;
    if (parent && parent !== document.body) {
      const pc = typeof parent.className === 'string' ? parent.className.trim().split(/\s+/).filter(Boolean)[0] : '';
      s = `${parent.tagName.toLowerCase()}${pc ? `.${pc}` : ''} > ${s}`;
    }
    return s;
  };
  const label = (el) => String(el.getAttribute('aria-label') || (el.tagName === 'SELECT' ? el.options[el.selectedIndex]?.text : '') || el.innerText || el.value || el.placeholder || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const shown = (el, r) => {
    if (r.width < 1 || r.height < 1) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };
  const scrollsX = (el) => { const st = getComputedStyle(el); return /(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1; };
  const inScroller = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (scrollsX(a)) return true; return false; };
  const offenders = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') && el.tagName !== 'svg') continue;
    const r = el.getBoundingClientRect();
    if (r.right <= W + 1 || r.left >= W - 1) continue; // dentro, o del todo afuera (cajones escondidos)
    if (!shown(el, r)) continue;
    if (inScroller(el)) continue;
    const parent = el.parentElement;
    const pr = parent && parent !== document.body ? parent.getBoundingClientRect() : null;
    offenders.push({ el, sel: short(el), text: label(el), right: Math.round(r.right), width: Math.round(r.width), over: Math.round(r.right - W), cause: !pr || pr.right <= W + 1 });
  }
  // Primero los que «empujan» (su contenedor entra, ellos no), después los más salidos.
  offenders.sort((a, b) => Number(b.cause) - Number(a.cause) || b.over - a.over);
  const worst = offenders.slice(0, 5);
  worst[0]?.el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const controls = [];
  for (const el of document.querySelectorAll('button, select, textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"])')) {
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    if (r.width < 32) controls.push({ sel: short(el), text: label(el), msg: `angosto: ${Math.round(r.width)} px de ancho` });
    else if (r.height > H) controls.push({ sel: short(el), text: label(el), msg: `más alto que la pantalla: ${Math.round(r.height)} px` });
  }
  return {
    pageOverflow: Math.max(0, Math.round(root.scrollWidth - W)),
    offenders: worst.map(({ el, ...rest }) => rest),
    offenderCount: offenders.length,
    controls: controls.slice(0, 5),
    controlCount: controls.length,
    crashed: /Algo falló en la app/.test(document.body.innerText || ''),
  };
}

const slug = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-|-$/g, '').slice(0, 70);
const only = args.solo ? String(args.solo).toLowerCase().split(',').map((s) => s.trim()).filter(Boolean) : null;
const themes = (args.temas || 'claro,oscuro').split(',').map((id) => ({ claro: 'light', oscuro: 'dark' })[id]).filter(Boolean);
const demoState = args.demo ? { ...(await import('../src/demo-data.mjs')).demoWorkspace(), demo: false } : null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runTheme(browser, theme) {
  const themeName = theme === 'dark' ? 'oscuro' : 'claro';
  const session = fakeSession();
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, colorScheme: theme, deviceScaleFactor: 1, isMobile: WIDTH < 700, hasTouch: true });
  await context.addInitScript(([storageKey, value, demo, owner]) => {
    try {
      localStorage.setItem(storageKey, value);
      localStorage.setItem('poliplast-tour-done', '1');
      if (demo) { localStorage.setItem('poliplast-sales-copilot-v1', demo); localStorage.setItem('poliplast-sales-copilot-v1-owner', owner); }
    } catch { /* sin almacenamiento */ }
  }, [`sb-${REF}-auth-token`, JSON.stringify(session), demoState ? JSON.stringify(demoState) : '', session.user.id]);
  await setupRoutes(context, session);
  const page = await context.newPage();
  const views = [];
  const jsErrors = [];
  let current = 'arranque';
  page.on('pageerror', (error) => jsErrors.push(`${current}: ${error.message.split('\n')[0]}`));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  await page.getByRole('button', { name: 'Omitir' }).first().click({ timeout: 1500 }).catch(() => {});
  const pause = args.rapido ? 450 : 850;

  async function check(name) {
    current = name;
    const data = await page.evaluate(measure).catch((error) => ({ error: error.message }));
    if (data.error) { views.push({ theme: themeName, view: name, error: data.error }); return; }
    const problems = [];
    if (data.crashed) problems.push({ kind: 'error', msg: 'la pantalla muestra «Algo falló en la app»' });
    if (data.pageOverflow > 1) problems.push({ kind: 'pagina', msg: `la página se corre de costado ${data.pageOverflow} px` });
    for (const o of data.offenders) problems.push({ kind: 'sale', msg: `se sale ${o.over} px (ancho ${o.width} px)${o.cause ? '' : ' · arrastrado por su contenedor'}`, sel: o.sel, text: o.text });
    for (const c of data.controls) problems.push({ kind: 'control', msg: c.msg, sel: c.sel, text: c.text });
    let shot = '';
    if (args.todas || problems.some((p) => p.kind !== 'control')) {
      shot = `${themeName}-${slug(name)}.png`;
      await page.screenshot({ path: join(OUT, shot) }).catch(() => { shot = ''; });
    }
    views.push({ theme: themeName, view: name, pageOverflow: data.pageOverflow, offenderCount: data.offenderCount, controlCount: data.controlCount, problems, shot });
  }

  // «Nuevo …»: abre el primer formulario de alta de la vista (si hay), lo revisa y lo cierra.
  const opened = new Set();
  async function tryNew(name) {
    const buttons = await page.$$eval('#contenido button', (nodes) => nodes.filter((n) => n.offsetParent !== null && !n.disabled).map((n) => n.innerText.trim().replace(/\s+/g, ' ')).filter((t) => /^\+?\s*(Nuevo|Nueva)\b/i.test(t))).catch(() => []);
    for (const text of [...new Set(buttons)].slice(0, 2)) {
      const key = `${name.split(' › ')[0]}|${text}`;
      if (opened.has(key)) continue;
      opened.add(key);
      try {
        await page.locator('#contenido button', { hasText: text }).first().click({ timeout: 2500 });
        await page.waitForTimeout(pause);
      } catch { continue; }
      await check(`${name} › ${text}`);
      // Cerrar: botón Cerrar/Cancelar visible, o Escape.
      const closed = await page.locator('button:visible', { hasText: /^(Cerrar|Cancelar|Volver)$/ }).first().click({ timeout: 1200 }).then(() => true).catch(() => false);
      if (!closed) await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(250);
    }
  }

  await check('Inicio (arranque)');
  async function openMenu() {
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('.mobile-tabbar button[data-tour="menu"]').click({ timeout: 4000 });
    await page.waitForTimeout(250);
  }
  await openMenu();
  const entries = [...new Set(await page.$$eval('.mobile-sheet .mobile-sheet-row > button:first-child', (nodes) => nodes.map((n) => n.innerText.trim().split('\n')[0]).filter(Boolean)))];
  await page.keyboard.press('Escape').catch(() => {});
  const wanted = only ? entries.filter((e) => only.some((o) => e.toLowerCase().includes(o))) : entries;

  for (const entry of wanted) {
    current = entry;
    try {
      await openMenu();
      await page.locator('.mobile-sheet .mobile-sheet-row > button:first-child', { hasText: entry }).first().click({ timeout: 4000 });
      await page.waitForTimeout(pause + 300);
    } catch (error) {
      views.push({ theme: themeName, view: entry, error: `no se pudo abrir desde el menú: ${error.message.split('\n')[0].slice(0, 100)}` });
      continue;
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await check(entry);
    await tryNew(entry);
    const done = new Set();
    for (let level = 0; level < 2; level += 1) {
      const labels = await page.$$eval('#contenido [role="tab"]', (nodes) => nodes.filter((n) => n.offsetParent !== null).map((n) => n.innerText.trim().split('\n')[0]).filter(Boolean)).catch(() => []);
      const fresh = [...new Set(labels)].filter((label) => !done.has(label)).slice(0, 16);
      if (!fresh.length) break;
      for (const label of fresh) {
        done.add(label);
        const name = `${entry} › ${label}`;
        try {
          await page.locator('#contenido [role="tab"]', { hasText: label }).first().click({ timeout: 3000 });
          await page.waitForTimeout(pause);
        } catch { continue; }
        await page.evaluate(() => window.scrollTo(0, 0));
        await check(name);
        await tryNew(name);
      }
    }
  }
  await context.close();
  return { theme: themeName, screens: wanted.length, views, jsErrors };
}

const browser = await chromium.launch();
const results = await Promise.all(themes.map((theme) => runTheme(browser, theme)));
await browser.close();
server.close();

// ---- Informe ----
const seconds = Math.round((Date.now() - started) / 1000);
const allViews = results.flatMap((r) => r.views);
const withOverflow = allViews.filter((v) => v.problems?.some((p) => p.kind !== 'control'));
const withControls = allViews.filter((v) => v.problems?.some((p) => p.kind === 'control'));
const errors = allViews.filter((v) => v.error);
const report = {
  fecha: new Date().toISOString(),
  ventana: `${WIDTH}x${HEIGHT}`,
  segundos: seconds,
  pantallas: results[0]?.screens || 0,
  vistas: allViews.length,
  conDesborde: withOverflow.length,
  conControles: withControls.length,
  temas: results.map((r) => ({ tema: r.theme, pantallas: r.screens, vistas: r.views.length, erroresJs: r.jsErrors })),
  vistasDetalle: allViews,
};
await writeFile(join(OUT, 'reporte.json'), JSON.stringify(report, null, 2));

const md = [];
md.push(`# Revisión de celular (${WIDTH}×${HEIGHT})`, '');
md.push(`- Fecha: ${report.fecha.slice(0, 16).replace('T', ' ')} UTC · tardó ${seconds} s`);
md.push(`- Pantallas del menú: ${report.pantallas} · vistas revisadas (pantallas + pestañas + formularios «Nuevo», en ${results.map((r) => r.theme).join(' y ')}): ${report.vistas}`);
md.push(`- Vistas con algo que se sale de la pantalla: **${withOverflow.length}** · con botones o campos muy angostos/altos: ${withControls.length}`);
for (const r of results) if (r.jsErrors.length) md.push(`- Errores de JavaScript (${r.theme}): ${[...new Set(r.jsErrors)].slice(0, 5).join(' | ')}`);
md.push('');
if (withOverflow.length) {
  md.push('## Se sale de la pantalla', '', 'Pantalla → problema → elemento', '');
  for (const v of withOverflow) {
    md.push(`### ${v.view} (${v.theme})${v.shot ? ` · captura: \`.audit/${v.shot}\`` : ''}`);
    for (const p of v.problems.filter((x) => x.kind !== 'control')) md.push(`- ${p.msg}${p.sel ? ` → \`${p.sel}\`${p.text ? ` «${p.text}»` : ''}` : ''}`);
    if (v.offenderCount > 5) md.push(`- (y ${v.offenderCount - 5} elementos más)`);
    md.push('');
  }
} else md.push('## Se sale de la pantalla', '', 'Nada: ninguna vista se sale del ancho del celular.', '');
if (withControls.length) {
  md.push('## Botones o campos muy angostos (< 32 px) o más altos que la pantalla', '');
  const seen = new Set();
  for (const v of withControls) for (const p of v.problems.filter((x) => x.kind === 'control')) {
    const key = `${v.view.split(' › ')[0]}|${p.sel}|${p.msg}`;
    if (seen.has(key)) continue;
    seen.add(key);
    md.push(`- ${v.view} (${v.theme}) → ${p.msg} → \`${p.sel}\`${p.text ? ` «${p.text}»` : ''}`);
  }
  md.push('');
}
if (errors.length) { md.push('## No se pudo revisar', ''); for (const v of errors) md.push(`- ${v.view} (${v.theme}): ${v.error}`); md.push(''); }
md.push('Limitación: la app corre con una sesión falsa de administrador y tablas vacías; lo que solo aparece con datos no se revisa (con `--demo` se suman los datos de ejemplo).');
await writeFile(join(OUT, 'reporte.md'), md.join('\n'));

console.log(`audit-mobile: ${report.pantallas} pantallas, ${report.vistas} vistas en ${seconds} s · ${withOverflow.length} con desborde, ${withControls.length} con controles chicos/altos. Informe: .audit/reporte.md`);
process.exit(args.estricto && withOverflow.length ? 1 : 0);
