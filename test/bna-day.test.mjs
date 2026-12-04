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
