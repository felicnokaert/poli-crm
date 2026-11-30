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
