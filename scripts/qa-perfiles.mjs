// QA por perfil (6/12): abre la app REAL armada en Chromium, simula cada perfil (sin contraseñas ni base real) y
// recorre todo lo que ese perfil ve en el menú y sus pestañas, en compu (1280×800) y celular (390×780), claro y oscuro.
// Busca: errores de JavaScript, «Algo falló en la app», pantallas en blanco o en «Cargando…» eterno, desborde
// horizontal, textos rotos (undefined, NaN, null, [object Object]) y que el menú de cada perfil sea el que corresponde.
//
// Cómo se simula: la app se arma con VITE_SUPABASE_URL apuntando al proyecto real y una clave falsa (carpeta dist-qa, que
// este guion arma solo si falta); toda llamada a Supabase se intercepta con page.route (sesión falsa en localStorage,
// perfil en app_user_roles, tablas vacías) y /api/* responde {} — NUNCA sale nada a internet.
//
// Uso: node scripts/qa-perfiles.mjs [--perfiles=admin,comercial] [--tamanos=pc,cel] [--temas=claro,oscuro]
//        [--sin-pestanas] [--capturas=/ruta] [--rapido] [--con-portero]
// Sale con código 1 si hubo error de JavaScript (pageerror, console.error de la app o «Algo falló en la app»).
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { accessAllows } from '../src/team-access.mjs';
import { canSee } from '../src/module-access.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => { const [key, value = '1'] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const SUPABASE = 'https://nghwmtccpovrdtzvllwe.supabase.co';
const REF = 'nghwmtccpovrdtzvllwe';
const dist = join(process.cwd(), 'dist-qa');
if (!existsSync(join(dist, 'index.html'))) {
  console.log('qa-perfiles: armando dist-qa (con la base real apuntada, solo para interceptarla)…');
  const built = spawnSync('npx', ['-y', 'pnpm@10', 'exec', 'vite', 'build', '--outDir', 'dist-qa'], { stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_ANON_KEY: 'qa-clave-falsa' } });
  if (built.status !== 0) process.exit(1);
}

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  for (const base of [import.meta.url, '/opt/node-tools/']) { try { ({ chromium } = createRequire(base)('playwright')); break; } catch { /* siguiente */ } }
}
if (!chromium) { console.error('qa-perfiles: no hay Playwright en esta máquina.'); process.exit(2); }

const PROFILES = {
  admin: { email: 'felipe@grupopoliplast.com.ar', role: 'admin' },
  gerencia: { email: 'qa-gerencia@grupopoliplast.com.ar', role: 'gerencia' },
  jefe_ventas: { email: 'qa-jefeventas@grupopoliplast.com.ar', role: 'jefe_ventas' },
  comercial: { email: 'qa-comercial@grupopoliplast.com.ar', role: 'comercial' },
  administrativo: { email: 'qa-administrativo@grupopoliplast.com.ar', role: 'administrativo' },
  deposito: { email: 'qa-deposito@grupopoliplast.com.ar', role: 'deposito' },
  expedicion: { email: 'expedicion@grupopoliplast.com.ar', role: 'expedicion' },
};
const wanted = (args.perfiles || Object.keys(PROFILES).join(',')).split(',').filter((id) => PROFILES[id]);
const sizes = (args.tamanos || 'pc,cel').split(',').map((id) => ({ pc: { name: 'pc', width: 1280, height: 800 }, cel: { name: 'cel', width: 390, height: 780 }, chico: { name: 'chico', width: 360, height: 740 }, tablet: { name: 'tablet', width: 768, height: 1024 } })[id]).filter(Boolean);
const themes = (args.temas || 'claro,oscuro').split(',').map((id) => ({ claro: 'light', oscuro: 'dark' })[id]).filter(Boolean);
const shots = args.capturas && args.capturas !== '1' ? args.capturas : '';
if (shots) await mkdir(shots, { recursive: true });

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

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sessionFor(profile) {
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  const user = { id: `00000000-0000-4000-8000-${String(Object.keys(PROFILES).indexOf(profile.role) + 1).padStart(12, '0')}`, aud: 'authenticated', role: 'authenticated', email: profile.email, email_confirmed_at: '2026-01-01T00:00:00Z', phone: '', app_metadata: { provider: 'email' }, user_metadata: { full_name: `QA ${profile.role}` }, created_at: '2026-01-01T00:00:00Z' };
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: profile.email, role: 'authenticated', aud: 'authenticated', exp })}.firma`;
  return { access_token: token, refresh_token: 'qa-refresh', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };
}

async function setupRoutes(context, profile, session) {
  const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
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
      const head = method === 'HEAD';
      let rows = [];
      if (table === 'app_user_roles') rows = [{ email: profile.email, role: profile.role, full_name: `QA ${profile.role}` }];
      if (method !== 'GET' && method !== 'HEAD') return json(route, method === 'POST' ? 201 : 204, wantsObject ? {} : []);
      const range = { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' };
      if (head) return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...range } });
      if (wantsObject) {
        if (!rows.length) return json(route, 406, { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' }, { 'access-control-expose-headers': 'content-range', ...range });
        return json(route, 200, rows[0], { 'access-control-expose-headers': 'content-range', ...range });
      }
      return json(route, 200, rows, { 'access-control-expose-headers': 'content-range', ...range });
    }
    return json(route, 200, {});
  });
  // Todo lo que no es la app ni Supabase se corta (sin internet de verdad).
  await context.route((target) => !target.href.startsWith(origin) && !target.href.startsWith(SUPABASE), (route) => route.abort());
  await context.route(`${origin}/api/**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}

// --demo: siembra la copia local con los datos inventados de src/demo-data.mjs (clientes, tareas…) para ver pantallas con contenido.
const demoState = args.demo ? { ...(await import('../src/demo-data.mjs')).demoWorkspace(), demo: false } : null;
const BAD_TEXT = /(?<![\w.])(undefined|NaN|\[object Object\]|null)(?![\w])/;
const IGNORED_ERRORS = /Failed to load resource|net::ERR|favicon|ResizeObserver|Failed to fetch|AbortError|NetworkError|Load failed|status of (4\d\d|5\d\d)|Refused to connect|Content Security Policy|WebSocket|Realtime|\bmanifest\b|serviceWorker/i;

async function inspect(page, label, ctx) {
  const info = await page.evaluate(() => {
    const main = document.querySelector('#contenido') || document.body;
    const text = main.innerText || '';
    return {
      text,
      crashed: /Algo falló en la app/.test(document.body.innerText || ''),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      loading: /Cargando…|Cargando\.\.\./.test(text),
      // 9/12: qué elemento ensancha la página (el más ancho que pasa el borde derecho), para saber qué arreglar.
      culprit: (() => { const w = document.documentElement.clientWidth; let worst = null; for (const node of document.querySelectorAll('#contenido *')) { const r = node.getBoundingClientRect(); if (r.width && r.right > w + 1 && (!worst || r.right > worst.right)) { let p = node.parentElement, scroll = false; while (p) { const ox = getComputedStyle(p).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') { scroll = true; break; } p = p.parentElement; } if (!scroll) worst = { right: r.right, sel: `${node.tagName.toLowerCase()}.${String(node.className || '').trim().split(/\s+/).slice(0, 3).join('.')}` }; } } return worst ? worst.sel : ''; })(),
    };
  });
  if (args.medir) {
    // Medidas de celular (solo informan): botones/pestañas/campos de menos de 40 px de alto y letra de menos de 12 px.
    const small = await page.evaluate(() => {
      const visible = (node) => { const r = node.getBoundingClientRect(); const st = getComputedStyle(node); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && node.closest('#contenido'); };
      const name = (node) => `${node.tagName.toLowerCase()}${node.className && typeof node.className === 'string' ? '.' + node.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
      const taps = [...document.querySelectorAll('#contenido button, #contenido [role="tab"], #contenido select, #contenido input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')].filter(visible).map((node) => ({ node, r: node.getBoundingClientRect() })).filter(({ r }) => r.height < 40).map(({ node, r }) => `${name(node)} ${Math.round(r.width)}x${Math.round(r.height)} «${(node.innerText || node.placeholder || '').trim().slice(0, 28)}»`);
      const fonts = [];
      const walker = document.createTreeWalker(document.querySelector('#contenido') || document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) { const t = walker.currentNode; if (!t.textContent.trim()) continue; const el = t.parentElement; if (!el || !visible(el)) continue; const size = parseFloat(getComputedStyle(el).fontSize); if (size < 12) fonts.push(`${name(el)} ${size}px «${t.textContent.trim().slice(0, 24)}»`); }
      return { taps: [...new Set(taps)], fonts: [...new Set(fonts)] };
    });
    (ctx.medidas ||= []).push({ screen: label, ...small });
  }
  const found = [];
  if (info.crashed) found.push({ kind: 'js', msg: '«Algo falló en la app»' });
  if (info.text.trim().length < 15) found.push({ kind: 'blanco', msg: 'pantalla en blanco' });
  if (info.loading) found.push({ kind: 'cargando', msg: '«Cargando…» sigue después de la espera' });
  if (info.overflowX > 1) found.push({ kind: 'desborde', msg: `desborde horizontal (${info.overflowX}px)${info.culprit ? ` · ${info.culprit}` : ""}` });
  const bad = info.text.split('\n').find((line) => BAD_TEXT.test(line));
  if (bad) found.push({ kind: 'texto', msg: `texto roto: «${bad.trim().slice(0, 90)}»` });
  for (const item of found) ctx.problems.push({ ...ctx.base, screen: label, ...item });
  return found;
}

const slug = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-|-$/g, '');
const results = []; // { profile, size, theme, menu: [ids], problems: [], screens: n }

async function runPass(browser, key, size, theme) {
  const profile = PROFILES[key];
  const session = sessionFor(profile);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: theme, deviceScaleFactor: 1, isMobile: size.width <= 760, hasTouch: size.width <= 760 });
  // 06/12: la cuenta de expedición ya eligió quién es (si no, todas las pantallas quedan en «¿Quién sos?»). Para probar
  // esa pantalla: --con-portero.
  const who = key === 'expedicion' && !args['con-portero'] ? JSON.stringify({ who: 'Marcos', deposit: 'Villa Domínico' }) : '';
  await context.addInitScript(([storageKey, value, demo, owner, expWho]) => { try { localStorage.setItem(storageKey, value); localStorage.setItem('poliplast-tour-done', '1'); if (expWho) localStorage.setItem('poliplast-app-expedicion', expWho); if (demo) { localStorage.setItem('poliplast-sales-copilot-v1', demo); localStorage.setItem('poliplast-sales-copilot-v1-owner', owner); } } catch { /* sin almacenamiento */ } }, [`sb-${REF}-auth-token`, JSON.stringify(session), demoState ? JSON.stringify(demoState) : '', session.user.id, who]);
  await setupRoutes(context, profile, session);
  const base = { profile: key, size: size.name, theme: theme === 'dark' ? 'oscuro' : 'claro' };
  const ctx = { problems: [], base };
  const page = await context.newPage();
  page.on('pageerror', (error) => ctx.problems.push({ ...base, screen: ctx.current || 'arranque', kind: 'js', msg: `pageerror: ${error.message.split('\n')[0]}` }));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text().split('\n')[0];
    if (IGNORED_ERRORS.test(text)) return;
    ctx.problems.push({ ...base, screen: ctx.current || 'arranque', kind: 'js', msg: `console.error: ${text.slice(0, 160)}` });
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  // La guía rápida de bienvenida tapa el menú: se omite como lo haría una persona.
  await page.getByRole('button', { name: 'Omitir' }).first().click({ timeout: 1500 }).catch(() => {});
  ctx.current = 'arranque';
  await inspect(page, "arranque", ctx); if (args.debug) { await page.screenshot({ path: join(shots || "/tmp", `debug-${key}-${size.name}.png`) }); console.log((await page.evaluate(() => document.body.innerText)).slice(0, 600)); }

  // Entradas del menú (compu: barra lateral; celular: botón «Menú» → lista a pantalla completa).
  async function openMenu() {
    if (size.width <= 760) {
      await page.locator('.mobile-tabbar button[data-tour="menu"]').click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }
  async function menuIds() {
    await openMenu();
    let ids;
    if (size.width <= 760) {
      ids = await page.$$eval('.mobile-sheet .mobile-sheet-row > button:first-child', (nodes) => nodes.map((node) => ({ label: node.innerText.trim().split('\n')[0], id: '' })));
    } else {
      ids = [];
      const titles = await page.$$eval('aside.sidebar .nav-group-title', (nodes) => nodes.map((node) => node.getAttribute('data-tour-label')));
      for (const title of titles) {
        if (title === 'Acceso rápido') continue;
        const group = page.locator('aside.sidebar .nav-group', { has: page.locator(`.nav-group-title[data-tour-label="${title}"]`) });
        if (await group.evaluate((node) => node.classList.contains('collapsed'))) await group.locator('.nav-group-title').click({ timeout: 4000 });
        const items = await group.locator('[data-tour^="nav:"]').evaluateAll((nodes) => nodes.map((node) => ({ label: node.innerText.trim().split('\n')[0], id: node.getAttribute('data-tour').slice(4) })));
        ids.push(...items.map((item) => ({ ...item, group: title })));
      }
      // Grupos sueltos (Inicio no tiene título).
      const solo = await page.$$eval('aside.sidebar .nav-solo [data-tour^="nav:"]', (nodes) => nodes.map((node) => ({ label: node.innerText.trim().split('\n')[0], id: node.getAttribute('data-tour').slice(4), group: '' })));
      ids.unshift(...solo);
    }
    if (size.width <= 760) await page.keyboard.press('Escape').catch(() => {});
    return ids;
  }
  // --mi-menu: abre «Personalizar menú» (06/12), saca una captura y lo cierra.
  if (args['mi-menu'] && key !== 'expedicion') {
    try {
      if (size.width <= 760) { await openMenu(); await page.locator('.mobile-sheet-customize').click({ timeout: 4000 }); } else await page.locator('.nav-customize').first().click({ timeout: 4000 });
      await page.locator('.menu-custom-name').first().click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(400);
      await inspect(page, 'Mi menú', ctx);
      if (shots) await page.screenshot({ path: join(shots, `${key}-${size.name}-${theme === 'dark' ? 'oscuro-' : ''}mi-menu.png`) }).catch(() => {});
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    } catch (error) { ctx.problems.push({ ...base, screen: 'Mi menú', kind: 'nav', msg: `no se pudo abrir «Personalizar menú»: ${error.message.split('\n')[0].slice(0, 100)}` }); }
  }
  const entries = await menuIds();
  // En celular los ids no están en el DOM de la lista: se recuperan por orden contra la barra de abajo + etiqueta.
  const menu = [];
  const seen = new Set();
  for (const entry of entries) { const k = entry.id || entry.label; if (!seen.has(k)) { seen.add(k); menu.push(entry); } }

  let screens = 0;
  const tabsSeen = {};
  for (const entry of menu) {
    ctx.current = entry.label;
    try {
      if (size.width <= 760) {
        await openMenu();
        await page.locator('.mobile-sheet .mobile-sheet-row > button:first-child', { hasText: entry.label }).first().click({ timeout: 4000 });
      } else {
        if (entry.group) {
          const group = page.locator('aside.sidebar .nav-group', { has: page.locator(`.nav-group-title[data-tour-label="${entry.group}"]`) });
          if (await group.evaluate((node) => node.classList.contains('collapsed'))) await group.locator('.nav-group-title').click({ timeout: 4000 });
        }
        await page.locator(`aside.sidebar .nav-group:not(:has(.nav-group-title[data-tour-label="Acceso rápido"])) [data-tour="nav:${entry.id}"]`).first().click({ timeout: 4000 });
      }
      await page.waitForTimeout(args.rapido ? 600 : 1100);
    } catch (error) {
      ctx.problems.push({ ...base, screen: entry.label, kind: 'nav', msg: `no se pudo abrir desde el menú: ${error.message.split('\n')[0].slice(0, 100)}` });
      continue;
    }
    screens += 1;
    await inspect(page, entry.label, ctx);
    if (shots && (args.capturas && (args['capturas-perfiles'] || 'admin,comercial,expedicion').split(',').includes(key))) await page.screenshot({ fullPage: !!args.completa, path: join(shots, `${key}-${size.name}-${theme === 'dark' ? 'oscuro-' : ''}${slug(entry.label)}.png`) }).catch(() => {});
    if (args['sin-pestanas']) continue;
    // Pestañas visibles de la pantalla (hasta 2 niveles).
    const done = new Set();
    for (let level = 0; level < 2; level += 1) {
      const labels = await page.$$eval('#contenido [role="tab"]', (nodes) => nodes.filter((node) => node.offsetParent !== null).map((node) => node.innerText.trim().split('\n')[0]).filter(Boolean)).catch(() => []);
      const fresh = [...new Set(labels)].filter((label) => !done.has(label)).slice(0, 14);
      if (!fresh.length) break;
      for (const label of fresh) {
        done.add(label);
        ctx.current = `${entry.label} › ${label}`;
        try {
          await page.locator('#contenido [role="tab"]', { hasText: label }).first().click({ timeout: 3000 });
          await page.waitForTimeout(args.rapido ? 500 : 900);
        } catch { continue; }
        screens += 1;
        await inspect(page, ctx.current, ctx);
      }
    }
    tabsSeen[entry.label] = done.size;
  }
  await context.close();
  results.push({ ...base, medidas: ctx.medidas || [], menu: menu.map((entry) => entry.label), menuIds: menu.map((entry) => entry.id), screens, problems: ctx.problems, tabsSeen });
}

const browser = await chromium.launch();
const jobs = [];
for (const key of wanted) for (const size of sizes) for (const theme of themes) jobs.push([key, size, theme]);
const PARALLEL = Number(args.paralelo || 4);
let next = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (next < jobs.length) {
    const [key, size, theme] = jobs[next++];
    try { await runPass(browser, key, size, theme); console.log(`  listo ${key} ${size.name} ${theme}`); } catch (error) { console.log(error.message.slice(0,600)); results.push({ profile: key, size: size.name, theme, menu: [], menuIds: [], screens: 0, problems: [{ profile: key, size: size.name, theme, screen: 'pasada', kind: 'js', msg: `la pasada se cortó: ${error.message.split('\n')[0]}` }], tabsSeen: {} }); }
  }
}));
await browser.close();
server.close();

// ---- Informe ----
const order = Object.keys(PROFILES);
results.sort((a, b) => order.indexOf(a.profile) - order.indexOf(b.profile) || a.size.localeCompare(b.size) || a.theme.localeCompare(b.theme));

console.log('\n== Menú por perfil (compu, claro): lo que se ve vs lo esperado según src/team-access.mjs ==');
// Universo de pantallas: las del menú (leídas de src/AppSidebar.jsx, que no se puede importar desde Node) + las de depósito.
const sidebarSource = await readFile('src/AppSidebar.jsx', 'utf8');
const universe = new Set([...sidebarSource.matchAll(/\["([a-z0-9]+)",\s*"[^"]+",\s*[A-Z]\w+\]/g)].map((match) => match[1]).concat(['conteo', 'dosificado', 'mostrador', 'rrhh']));
let menuMismatch = 0;
for (const key of wanted) {
  const result = results.find((r) => r.profile === key && r.size === 'pc');
  if (!result) continue;
  const profile = PROFILES[key];
  const shown = new Set(result.menuIds.filter(Boolean));
  const expected = new Set([...universe].filter((id) => accessAllows({ role: profile.role, overrides: {}, roleChanges: {}, email: profile.email, owner: key === 'admin' }, id) && canSee(profile.email, new Set(), id)));
  const extra = [...shown].filter((id) => !expected.has(id) && !['dashboard', 'profile', 'settings'].includes(id));
  // Mapa, Conteo, Dosificado, Tambores y Expresos no tienen entrada propia: se abren como pestaña de su pantalla madre (MENU_PARENT).
  const parent = { map: 'clients', conteo: 'stock', dosificado: 'stock', tambores: 'stock', expresos: 'stock' };
  const missing = [...expected].filter((id) => !shown.has(id) && !['profile', 'settings'].includes(id) && !(parent[id] && shown.has(parent[id])));
  const ok = !extra.length && !missing.length;
  if (!ok) menuMismatch += 1;
  console.log(`${key.padEnd(15)} ${ok ? 'coincide' : 'NO coincide'} · ${shown.size} ítems: ${[...shown].join(', ')}${extra.length ? `\n   de más: ${extra.join(', ')}` : ''}${missing.length ? `\n   faltan: ${missing.join(', ')}` : ''}`);
}

console.log('\n== Perfil × tamaño × tema: pantallas recorridas y problemas ==');
let jsErrors = 0;
const all = [];
for (const r of results) {
  const js = r.problems.filter((p) => p.kind === 'js').length;
  jsErrors += js;
  all.push(...r.problems);
  console.log(`${r.profile.padEnd(15)} ${r.size.padEnd(4)} ${String(r.theme).padEnd(7)} ${String(r.screens).padStart(3)} vistas · ${r.problems.length ? `${r.problems.length} problemas (${js} de JS)` : 'sin problemas'}`);
}
const grouped = new Map();
for (const p of all) {
  const k = `${p.kind}|${p.screen}|${p.msg}`;
  const g = grouped.get(k) || { ...p, where: new Set() };
  g.where.add(`${p.profile}/${p.size}/${p.theme}`);
  grouped.set(k, g);
}
if (grouped.size) {
  console.log('\n== Problemas (agrupados) ==');
  for (const g of grouped.values()) console.log(`- [${g.kind}] ${g.screen}: ${g.msg}\n    en: ${[...g.where].slice(0, 8).join(', ')}${g.where.size > 8 ? ` y ${g.where.size - 8} más` : ''}`);
}
if (args.medir) for (const r of results) for (const m of r.medidas) if (m.taps.length || m.fonts.length) console.log(`\n[medida] ${r.profile}/${r.size}/${r.theme} ${m.screen}${m.taps.length ? `\n  chicos: ${m.taps.slice(0, 8).join(' | ')}${m.taps.length > 8 ? ` (+${m.taps.length - 8})` : ''}` : ''}${m.fonts.length ? `\n  letra: ${m.fonts.slice(0, 6).join(' | ')}${m.fonts.length > 6 ? ` (+${m.fonts.length - 6})` : ''}` : ''}`);
console.log(`\nqa-perfiles: ${results.reduce((n, r) => n + r.screens, 0)} vistas recorridas, ${grouped.size} problemas distintos, ${jsErrors} errores de JavaScript, ${menuMismatch} perfiles con menú distinto al esperado.`);
process.exit(jsErrors > 0 ? 1 : 0);
