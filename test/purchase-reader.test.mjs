import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReading, purchaseReadAdmin, fileBlock, canUseCompras } from '../lib/purchase-reader.mjs';
import { draftFromReading, matchItems } from '../src/purchase-reading.mjs';

test('parseReading limpia números argentinos y moneda', () => {
  const reading = parseReading('Acá va:\n{"tipo":"factura","proveedor":"Química SA","cuit":"30-71234567-8","numero":"A 0001-00001234","fecha":"2026-11-28","moneda":"$","items":[{"sku":"re-608-1","nombre":"Resina","cantidad":"10","unidad":"kg","costo_unitario":"1.234,50"},{"nombre":""}],"total":"12.345,00","notas":"flete aparte"}');
  assert.equal(reading.currency, 'ARS');
  assert.equal(reading.cuit, '30712345678');
  assert.equal(reading.items.length, 1);
  assert.equal(reading.items[0].unit_cost, 1234.5);
  assert.equal(reading.items[0].quantity, 10);
  assert.equal(reading.total, 12345);
  assert.equal(parseReading('sin json'), null);
  assert.equal(parseReading('{"moneda":"USD"}').currency, 'USD');
});

test('fileBlock arma documento o imagen', () => {
  assert.equal(fileBlock('application/pdf', 'x').type, 'document');
  assert.equal(fileBlock('image/jpeg', 'x').source.media_type, 'image/jpeg');
});

test('canUseCompras respeta admin, rol y quitados', () => {
  assert.equal(canUseCompras(null), false);
  assert.equal(canUseCompras({ admin: true }), true);
  assert.equal(canUseCompras({ known: true, denied: new Set(['compras']), role: 'admin' }), false);
});

test('purchaseReadAdmin valida y llama a la IA con el archivo', async () => {
  const auth = async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' });
  const scope = async () => ({ admin: true });
  const env = { ANTHROPIC_API_KEY: 'k' };
  let bad = await purchaseReadAdmin({ body: { mime: 'text/plain', file: 'eA==' } }, env, fetch, { authenticate: auth, scope });
  assert.equal(bad.status, 400);
  bad = await purchaseReadAdmin({ body: { mime: 'application/pdf', file: 'eA==' } }, env, fetch, { authenticate: async () => null, scope });
  assert.equal(bad.status, 401);
  let sent = null;
  const http = async (url, options) => { sent = JSON.parse(options.body); return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"tipo":"orden_compra","proveedor":"X","items":[{"sku":"A1","nombre":"Algo","cantidad":2,"costo_unitario":3}]}' }] }) }; };
  const ok = await purchaseReadAdmin({ body: { mime: 'application/pdf', file: 'data:application/pdf;base64,eA==', name: 'oc.pdf' } }, env, http, { authenticate: auth, scope });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.reading.items[0].sku, 'A1');
  assert.equal(sent.messages[0].content[0].type, 'document');
  assert.equal(sent.messages[0].content[0].source.data, 'eA==');
});

test('draftFromReading: solo los SKU del catálogo quedan con SKU', () => {
  const items = matchItems([{ sku: 'a1', name: 'Algo', quantity: 2, unit_cost: 3 }, { sku: 'PROV-9', name: 'Otro', quantity: 0, unit_cost: null }], [{ sku: 'A1', name: 'Algo del catálogo', unit: 'u' }]);
  const { order, rows } = draftFromReading({ kind: 'factura', number: 'A-1', supplier: 'X', currency: 'ARS', date: '2026-11-28' }, items, { file: 'f.pdf' });
  assert.equal(order.status, 'borrador');
  assert.equal(order.invoice_ref, 'A-1');
  assert.equal(order.ordered_at, '2026-11-28');
  assert.equal(order.currency, 'ARS');
  assert.equal(rows[0].sku, 'A1');
  assert.equal(rows[1].sku, '');
  assert.match(rows[1].name, /\[PROV-9\] Otro/);
  assert.equal(rows[1].quantity, 1);
  assert.equal(rows[1].unit_cost, null);
});

test('Compras sumado a mano a un rol que no lo trae (Diego, depósito)', () => {
  assert.equal(canUseCompras({ known: true, role: 'deposito', denied: new Set(), granted: new Set() }), false);
  assert.equal(canUseCompras({ known: true, role: 'deposito', denied: new Set(), granted: new Set(['compras']) }), true);
  assert.equal(canUseCompras({ known: true, role: 'administrativo', denied: new Set(['compras']), granted: new Set() }), false);
});
