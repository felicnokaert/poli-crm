import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBnaHtml, quotationIso, saveBnaDay } from '../lib/bna-dollar.mjs';

const HTML = `<div id="billetes"><table><thead><tr><th class="fechaCot">4/12/2026</th></tr></thead>
<tr><td class="tit">Dolar U.S.A</td><td>1.595,00</td><td>1.645,00</td></tr></table></div>`;

test('BNA: lee compra, venta y fecha de cotización', () => {
  assert.deepEqual(parseBnaHtml(HTML), { rate: 1645, buy: 1595, quotationDate: '4/12/2026' });
  assert.equal(quotationIso('4/12/2026'), '2026-12-04');
  assert.equal(quotationIso(''), null);
});

test('saveBnaDay: upsert en recibos.tipo_cambio con la fecha de la cotización', async () => {
  const calls = [];
  const http = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (String(url).includes('bna.com.ar')) return { ok: true, text: async () => HTML };
    return { ok: true, status: 201 };
  };
  const r = await saveBnaDay({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.equal(r.ok, true);
  const post = calls.find((c) => c.opts.method === 'POST');
  assert.match(post.url, /tipo_cambio\?on_conflict=fecha,fuente/);
  assert.equal(post.opts.headers['Content-Profile'], 'recibos');
  assert.deepEqual(JSON.parse(post.opts.body), [{ fecha: '2026-12-04', fuente: 'BNA_BILLETE', compra: 1595, venta: 1645, manual: false }]);
});

test('saveBnaDay: sin cotización no escribe nada', async () => {
  let posts = 0;
  const http = async (url, opts = {}) => { if (opts.method === 'POST') posts += 1; return { ok: true, text: async () => '<html></html>' }; };
  const r = await saveBnaDay({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.equal(r.ok, false);
  assert.equal(posts, 0);
});

// 9/12: la página del BNA trae dos tablas; la de divisas (al que pagamos a MAS TIN) usa 4 decimales y puede decir «Dólar».
const HTML_DOS = `<div class="tab-pane active" id="billetes"><table class="table cotizacion"><thead><tr><th class="fechaCot">9/12/2026</th><th>Compra</th><th>Venta</th></tr></thead>
<tbody><tr><td class="tit">Dolar U.S.A</td><td>1.585,00</td><td>1.635,00</td></tr><tr><td class="tit">Euro</td><td>1.800,00</td><td>1.900,00</td></tr></tbody></table></div>
<div class="tab-pane" id="divisas"><table class="table cotizacion"><thead><tr><th class="fechaCot destacado">9/12/2026</th><th>Compra</th><th>Venta</th></tr></thead>
<tbody><tr><td class="tit">Dólar U.S.A.</td><td>1.600,0000</td><td>1.617,0000</td></tr></tbody></table></div>`;

test('BNA: billete y divisa de la misma página, cada uno de su tabla', () => {
  assert.deepEqual(parseBnaHtml(HTML_DOS), { rate: 1635, buy: 1585, quotationDate: '9/12/2026' });
  assert.deepEqual(parseBnaHtml(HTML_DOS, 'divisa'), { rate: 1617, buy: 1600, quotationDate: '9/12/2026' });
  assert.equal(parseBnaHtml(HTML, 'divisa'), null); // sin tabla de divisas no inventa
});

test('BNA divisa real (9/12): punto decimal con 4 decimales «1625.0000», no miles', async () => {
  const { parseNumber } = await import('../lib/bna-dollar.mjs');
  const real = HTML_DOS.replace('1.600,0000', '1616.0000').replace('1.617,0000', '1625.0000');
  assert.deepEqual(parseBnaHtml(real, 'divisa'), { rate: 1625, buy: 1616, quotationDate: '9/12/2026' });
  assert.equal(parseNumber('1.650,00'), 1650);
  assert.equal(parseNumber('1.650'), 1650);
  assert.equal(parseNumber('16160000.0000'), null); // un dólar absurdo no se guarda
});

test('saveBnaDay: guarda billete y divisa (BNA_DIVISA) en el mismo upsert', async () => {
  const calls = [];
  const http = async (url, opts = {}) => { calls.push({ url, opts }); return String(url).includes('bna.com.ar') ? { ok: true, text: async () => HTML_DOS } : { ok: true, status: 201 }; };
  const r = await saveBnaDay({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.equal(r.ok, true); assert.equal(r.divisa.ok, true);
  const body = JSON.parse(calls.find((c) => c.opts.method === 'POST').opts.body);
  assert.deepEqual(body.map((x) => [x.fuente, x.fecha, x.venta]), [['BNA_BILLETE', '2026-12-09', 1635], ['BNA_DIVISA', '2026-12-09', 1617]]);
});

test('/api/dolar?tipo=divisa&fecha: lee el historial filtrando la fuente y, si el día falta, da el anterior', async () => {
  const { bnaDollarHandler } = await import('../lib/bna-dollar.mjs');
  let pedido = '';
  const http = async (url) => { pedido = String(url); return { ok: true, json: async () => [{ fecha: '2026-12-04', venta: '1615' }] }; };
  const respuesta = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
  const res = respuesta();
  await bnaDollarHandler({ query: { tipo: 'divisa', fecha: '2026-12-05' } }, res, http, { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' });
  assert.match(pedido, /fuente=eq\.BNA_DIVISA/);
  assert.equal(res.body.found, false);
  assert.deepEqual(res.body.previous, { fecha: '2026-12-04', rate: 1615 });
  assert.equal(res.body.tipo, 'divisa');
  const vivo = respuesta();
  await bnaDollarHandler({ query: { tipo: 'divisa' } }, vivo, async () => ({ ok: true, text: async () => HTML_DOS }), {});
  assert.equal(vivo.body.rate, 1617); assert.equal(vivo.body.tipo, 'divisa');
});
