import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareInvoice, differenceSummary, supplierKey, nameScore, codeMapFor } from '../src/purchase-match.mjs';
import { matchItems } from '../src/purchase-reading.mjs';

const order = { supplier: 'Química Sur S.A.', currency: 'USD' };
const items = [
  { id: 'a', sku: 'RE-608-1', name: 'Resina epoxi 608 1 kg', quantity: 10, unit_cost: 12 },
  { id: 'b', sku: 'PG-30GR-NE', name: 'Pigmento negro 30 g', quantity: 50, unit_cost: 1.5 },
  { id: 'c', sku: 'KT-618-20', name: 'Kit poliuretano 618 20 kg', quantity: 2, unit_cost: 90 },
  { id: 'd', sku: 'CINTA-1', name: 'Cinta de papel', quantity: 5, unit_cost: 1 },
];

test('proveedor: misma clave sin S.A. ni acentos', () => {
  assert.equal(supplierKey('Química Sur S.A.'), supplierKey('QUIMICA SUR SA'));
  assert.ok(nameScore('Resina Epoxi 608 x 1 kg', 'Resina epoxi 608 1 kg') >= 0.6);
});

test('compara OC con FC: código vinculado, SKU igual, nombre parecido, diferencias, no pedido y faltante', () => {
  const codes = [{ supplier_key: supplierKey('Quimica Sur'), supplier_code: 'QS-77', sku: 'PG-30GR-NE' }];
  const reading = { supplier: 'QUIMICA SUR SA', currency: 'USD', number: 'A-0001-123', items: [
    { sku: 'RE-608-1', name: 'Resina', quantity: 10, unit_cost: 12 },
    { sku: 'QS-77', name: 'Pigmento', quantity: 40, unit_cost: 1.5 },
    { sku: 'X9', name: 'Kit poliuretano 618 x 20 kg', quantity: 2, unit_cost: 95 },
    { sku: 'Z1', name: 'Flete especial', quantity: 1, unit_cost: 30 },
  ] };
  const result = compareInvoice(order, items, reading, codes);
  const byItem = Object.fromEntries(result.rows.filter((row) => row.item).map((row) => [row.item.id, row]));
  assert.equal(byItem.a.kind, 'ok');
  assert.equal(byItem.a.by, 'sku');
  assert.equal(byItem.b.by, 'codigo');
  assert.deepEqual(byItem.b.issues, ['cantidad']);
  assert.equal(byItem.c.by, 'nombre');
  assert.ok(byItem.c.issues.includes('precio'));
  assert.equal(byItem.d.kind, 'falta');
  assert.ok(result.rows.some((row) => row.kind === 'no-pedido' && row.line.sku === 'Z1'));
  assert.equal(result.matches, false);
  assert.equal(result.warnings.length, 0);
  const summary = differenceSummary(result);
  assert.ok(summary.some((text) => /pedido 50, facturado 40/.test(text)));
  assert.ok(summary.some((text) => /no vino en la factura/.test(text)));
});

test('todo igual = coincide; moneda o proveedor distinto avisa', () => {
  const reading = { supplier: 'Química Sur', currency: 'USD', items: items.map((item) => ({ sku: item.sku, name: item.name, quantity: item.quantity, unit_cost: item.unit_cost })) };
  assert.equal(compareInvoice(order, items, reading).matches, true);
  const other = compareInvoice(order, items, { ...reading, currency: 'ARS', supplier: 'Ferretería Norte' });
  assert.equal(other.warnings.length, 2);
  assert.equal(other.matches, false);
});

test('leer documento: el código vinculado se empareja con nuestro SKU', () => {
  const map = codeMapFor([{ supplier_key: supplierKey('Química Sur'), supplier_code: 'qs-77', sku: 'PG-30GR-NE' }], 'Quimica Sur SRL');
  const [row] = matchItems([{ sku: 'QS-77', name: 'Pigmento' }], [{ sku: 'PG-30GR-NE', name: 'Pigmento negro 30 g', unit: 'u' }], map);
  assert.equal(row.match.sku, 'PG-30GR-NE');
  assert.equal(row.match.by, 'codigo');
});

test('compras (05/12): sugerir SKU por lo que ya le compramos al proveedor y aprender al confirmar', async () => {
  const { suggestFromHistory, codesToLearn } = await import('../src/purchase-match.mjs');
  const history = [
    { sku: 'POL-220', name: 'Poliol 770 tambor 220 kg' },
    { sku: 'POL-220', name: 'Poliol 770 tambor 220 kg' },
    { sku: 'ISO-250', name: 'Isocianato tambor 250 kg' },
    { sku: 'BL-20', name: '[AX-9] Balde 20 L' },
  ];
  assert.equal(suggestFromHistory({ sku: 'AX-9', name: 'cualquier cosa' }, history).sku, 'BL-20', 'mismo código entre corchetes');
  const byName = suggestFromHistory({ sku: 'Q-77', name: 'POLIOL 770 TAMBOR 220 KG' }, history);
  assert.equal(byName.sku, 'POL-220');
  assert.equal(byName.by, 'nombre');
  assert.equal(suggestFromHistory({ sku: 'Z', name: 'Tornillo' }, history), null);
  assert.equal(suggestFromHistory({ sku: 'Z', name: 'Poliol' }, []), null);
  const learn = codesToLearn({ rows: [
    { by: 'nombre', line: { sku: 'Q-77' }, item: { sku: 'POL-220', name: 'Poliol' } },
    { by: 'sku', line: { sku: 'ISO-250' }, item: { sku: 'ISO-250' } },
    { by: 'nombre', line: { sku: '' }, item: { sku: 'BL-20' } },
  ] });
  assert.deepEqual(learn, [{ code: 'Q-77', sku: 'POL-220', name: 'Poliol' }]);
});

test('compras (05/12): avisos de factura (diferencias sin resolver, pagada/recibida sin factura)', async () => {
  const { invoiceFlags } = await import('../src/purchase-orders.mjs');
  const order = { id: 'o', status: 'recibida', paid: true, invoice_ref: '' };
  assert.deepEqual(invoiceFlags(order, []).map((f) => f.id), ['sin-factura']);
  assert.deepEqual(invoiceFlags({ ...order, invoice_ref: 'A-1' }, []), []);
  assert.deepEqual(invoiceFlags({ ...order, is_test: true }, []), [], 'las de práctica no avisan');
  assert.deepEqual(invoiceFlags({ id: 'o', status: 'pedida', paid: false }, []), [], 'pedida sin pagar: todavía no corresponde factura');
  const factura = { order_id: 'o', kind: 'factura', at: '2026-12-05T10:00:00Z', detail: { coincide: false, diferencias: ['A: pedido 10, facturado 8'] } };
  const conDif = invoiceFlags({ ...order, invoice_ref: 'A-1' }, [factura]);
  assert.deepEqual(conDif.map((f) => f.id), ['factura-diferencias']);
  assert.match(conDif[0].text, /1 diferencia sin resolver/);
  assert.deepEqual(invoiceFlags({ ...order, invoice_ref: 'A-1' }, [factura, { order_id: 'o', kind: 'factura-resuelta', at: '2026-12-05T11:00:00Z' }]), []);
  assert.deepEqual(invoiceFlags({ ...order, invoice_ref: 'A-1' }, [{ ...factura, detail: { coincide: true, diferencias: [] } }]), []);
});
