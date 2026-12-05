// 07/12: impuestos de cada costo guardados en la base, leídos por la IA y usados al recibir mercadería.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseReading } from '../lib/purchase-reader.mjs';
import { parseExpense } from '../lib/expense-reader.mjs';
import { draftFromReading } from '../src/purchase-reading.mjs';
import { purchaseCostRow } from '../src/product-costs.mjs';
import { gastoRow, gastoUsd } from '../src/gastos.mjs';

const { readItemCosts, saveCostTaxes, receive, realCostFor } = await import('../src/purchase-store.js');
const { costSummary } = await import('../src/cost-taxes.mjs');

test('la IA lee alícuota, impuesto interno, percepciones, retenciones e importación', () => {
  const reading = parseReading(JSON.stringify({
    tipo: 'factura', letra: 'a', moneda: '$',
    items: [{ nombre: 'Resina', cantidad: 2, costo_unitario: '1.000,00', iva: '10,5', impuesto_interno: '50' }, { nombre: 'Balde', cantidad: 1, costo_unitario: 100, iva: 'raro' }],
    percepciones: [{ tipo: 'Percepción IIBB ARBA', importe: '30,00' }, { tipo: 'x', importe: 0 }],
    retenciones: [{ tipo: 'Ganancias', importe: 10 }],
    otros_costos: [{ concepto: 'Flete', importe: 200 }],
    importacion: { flete: null, derechos: '' },
  }));
  assert.equal(reading.letter, 'A');
  assert.deepEqual(reading.items[0].taxes, { iva: '10.5', imp_interno: 50 });
  assert.deepEqual(reading.items[1].taxes, {}, 'una alícuota rara no se inventa');
  assert.equal(reading.taxes.percepciones.length, 1);
  assert.deepEqual(reading.import, {});
  const { rows, docTaxes } = draftFromReading(reading, reading.items);
  assert.deepEqual(rows[0].taxes, { iva: '10.5', imp_interno: 50 });
  assert.deepEqual(docTaxes.extras.map((row) => row.kind), ['percepcion_iibb', 'retencion', 'flete']);
  assert.equal(docTaxes.importacion.activo, false);
});

test('gastos: la IA lee alícuota y percepciones; la fila guarda impuestos solo si hay algo propio', () => {
  const r = parseExpense('{"tipo":"factura","letra":"A","total":"1.230,00","iva":"210","alicuota_iva":"21","percepcion_iibb":"20","impuesto_interno":null}');
  assert.equal(r.ivaRate, '21');
  assert.equal(r.percepcionIibb, 20);
  assert.equal(r.impInterno, null);
  const base = { fecha: '2026-12-07', empresa: 'POLIPLAST', categoria: 'luz', total: '1.230,00', iva: '210' };
  assert.equal('impuestos' in gastoRow(base).row, false, 'sin impuestos propios la fila es la de siempre');
  const { row } = gastoRow({ ...base, iva_alicuota: '21', percepcion_iibb: '20' });
  assert.deepEqual(row.impuestos, { iva: '21', credito_fiscal: true, percepciones: [{ kind: 'percepcion_iibb', amount: 20 }] });
  assert.equal(gastoUsd({ ...row, moneda: 'USD' }, 0), 1000, 'costo real = total − IVA − percepción recuperable');
  assert.match(gastoRow({ ...base, iva: '100', imp_interno: '2000', iva_alicuota: '21' }).error, /más que el total/);
});

test('costo del SKU al recibir: costo real cuando hay impuestos, igual que siempre si no', () => {
  const item = { id: 'i', sku: 'sp 618', unit_cost: 100, unit: 'tambor', name: '618' };
  const plain = purchaseCostRow(item, { currency: 'USD' });
  assert.equal(plain.cost, 100);
  assert.equal(plain.detail.costo_real, undefined);
  const real = purchaseCostRow(item, { currency: 'USD' }, '', { cost: 130, detail: { neto: 100 } });
  assert.equal(real.cost, 130);
  assert.equal(real.detail.costo_real, true);
  const summary = costSummary([{ ...item, quantity: 2 }], { importacion: { activo: true, conceptos: [{ kind: 'derechos', amount: 60 }] } }, { currency: 'USD' });
  assert.equal(realCostFor(item, summary.lines[0], summary).cost, 130);
  const none = costSummary([{ ...item, quantity: 2 }], {}, { currency: 'USD' });
  assert.equal(realCostFor(item, none.lines[0], none), null, 'sin impuestos cargados no cambia nada');
});

function fakeDb({ taxesColumn = true, orderTable = true } = {}) {
  const calls = [];
  const from = (table) => {
    const q = {
      select(cols) { q.cols = cols; return q; }, in() { return q; }, eq() { return q; },
      upsert(row) {
        calls.push(['upsert', table, row]);
        if (table === 'purchase_order_taxes' && !orderTable) return Promise.resolve({ error: { code: 'PGRST205', message: 'Could not find the table public.purchase_order_taxes in the schema cache' } });
        if (table === 'purchase_order_item_costs' && !taxesColumn) return Promise.resolve({ error: { code: '42703', message: 'column purchase_order_item_costs.taxes does not exist' } });
        return Promise.resolve({ error: null });
      },
      then(resolve, reject) {
        let result = { data: [{ item_id: 'a', unit_cost: 5, taxes: { iva: '21' } }], error: null };
        if (table === 'purchase_order_item_costs' && !taxesColumn && /taxes/.test(q.cols)) result = { data: null, error: { code: '42703', message: 'column purchase_order_item_costs.taxes does not exist' } };
        else if (!taxesColumn) result = { data: [{ item_id: 'a', unit_cost: 5 }], error: null };
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return q;
  };
  return { calls, from };
}

test('leer costos: con la columna trae impuestos; sin ella cae a la lectura de siempre', async () => {
  const withCol = await readItemCosts(fakeDb(), ['a']);
  assert.equal(withCol.ready, true);
  assert.deepEqual(withCol.taxes.get('a'), { iva: '21' });
  const without = await readItemCosts(fakeDb({ taxesColumn: false }), ['a']);
  assert.equal(without.ready, true);
  assert.equal(without.taxesReady, false);
  assert.equal(without.map.get('a'), 5);
});

test('guardar impuestos: orden + renglones con la foto del costo real; sin migración avisa y no rompe', async () => {
  const db = fakeDb();
  const order = { id: 'o', currency: 'USD' };
  const items = [{ id: 'a', quantity: 1, unit_cost: 100, taxes: { imp_interno: 10 } }];
  const result = await saveCostTaxes(db, order, items, { letra: 'A' }, 'felipe');
  assert.deepEqual(result, { saved: 1, missing: false });
  const line = db.calls.find(([, table]) => table === 'purchase_order_item_costs')[2];
  assert.deepEqual(line.taxes, { imp_interno: 10, costo_real_unit: 110, neto_ref: 100 });
  assert.equal('unit_cost' in line, false, 'no pisa el costo c/u');
  assert.equal((await saveCostTaxes(fakeDb({ orderTable: false }), order, items, { letra: 'A' })).missing, true);
  assert.equal((await saveCostTaxes(fakeDb({ taxesColumn: false }), order, items, null)).missing, true);
});

test('recibir con impuestos: product_costs recibe el costo real, nunca el IVA recuperable', async () => {
  const calls = [];
  const chain = (table) => {
    const q = {
      update(row) { calls.push(['update', table, row]); return q; },
      upsert(row) { calls.push(['upsert', table, row]); return Promise.resolve({ error: null }); },
      insert(row) { calls.push(['insert', table, row]); return Promise.resolve({ error: null }); },
      eq() { return q; }, select() { return q; },
      single() { return Promise.resolve({ data: { id: 'o', status: 'recibida' }, error: null }); },
    };
    return q;
  };
  const item = { id: 'i', sku: 'BL-20', name: 'Balde', quantity: 10, received_qty: 0, unit_cost: 100, taxes: { iva: '21', imp_interno: 5 } };
  const order = { id: 'o', is_test: false, depot: 'otro', currency: 'ARS', taxes: { letra: 'A', extras: [{ kind: 'flete', amount: 50 }] } };
  const db = { from: chain, rpc: async () => ({ data: [{ id: 'i', sku: 'BL-20', quantity: 10, received_qty: 10 }], error: null }) };
  await receive(db, order, [item], [{ item, qty: 10 }], [], 'Diego');
  const row = calls.find(([kind, table]) => kind === 'upsert' && table === 'product_costs')[2][0];
  assert.equal(row.cost, 110, '100 neto + 5 imp. interno + 5 de flete; sin los 21 de IVA');
  assert.equal(row.detail.costo_real, true);
  assert.equal(row.detail.impuestos.credito_fiscal, 21);
});

test('migración 20261207: solo columnas que admiten null y una tabla con RLS de costos, sin borrar nada', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261207_costos_impuestos.sql', import.meta.url), 'utf8').split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  assert.match(sql, /add column if not exists taxes jsonb;/);
  assert.match(sql, /add column if not exists impuestos jsonb;/);
  assert.match(sql, /create table if not exists public\.purchase_order_taxes/);
  assert.match(sql, /alter table public\.purchase_order_taxes enable row level security/);
  assert.equal((sql.match(/is_poliplast_costos\(\)/g) || []).length >= 4, true);
  assert.doesNotMatch(sql, /is_poliplast_oficina/);
  assert.doesNotMatch(sql, /\bdelete from\b|\bdrop table\b|\btruncate\b|drop column|add column if not exists \w+ \w+ not null/i);
  assert.match(sql, /abs\(v_ref - v_cost\)/, 'la foto vieja no se usa');
});
