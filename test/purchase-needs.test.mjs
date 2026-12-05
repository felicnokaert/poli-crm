import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNeeds, dailyUnits, draftOrder, explodeKits, forecastAccuracy, forecastDays, groupBySupplier, inferPack,
  leadTimeFor, missingData, productionDemand, roundToPack, stockFor, suppliersBySku,
} from '../src/purchase-needs.mjs';

const TODAY = '2026-12-05';
const dayBefore = (n, from = TODAY) => new Date(Date.parse(`${from}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
// Venta pareja: `units` cada `every` días durante `days` días.
const steady = (codigo, units, { every = 1, days = 200, from = TODAY, nombre = 'Producto' } = {}) => {
  const out = [];
  for (let d = 1; d <= days; d += every) out.push({ codigo, fecha: dayBefore(d, from), cantidad: units, signo: 1, tipo: 'FCB', nombre });
  return out;
};

test('dailyUnits: FC suma, NC resta y lo que no es producto no cuenta', () => {
  const daily = dailyUnits([
    { codigo: 'ab-1', fecha: '2026-12-01', cantidad: 5, signo: 1, tipo: 'FCA' },
    { codigo: 'AB-1', fecha: '2026-12-01', cantidad: 2, signo: -1, tipo: 'NCA' },
    { codigo: 'AB-1', fecha: '2026-12-02', cantidad: 3, tipo: 'NCB' },
    { codigo: 'ENV', fecha: '2026-12-02', cantidad: 1, nombre: 'Envío a domicilio' },
  ]);
  const days = [...daily.get('AB-1').values()];
  assert.deepEqual(days, [3, -3]);
  assert.equal(daily.has('ENV'), false);
});

test('pronóstico: venta pareja de 2 por día da 60 por mes, sin estacionalidad con menos de 12 meses', () => {
  const daily = dailyUnits(steady('X', 2));
  const f = forecastDays(daily.get('X'), TODAY);
  assert.ok(Math.abs(f.rate - 2) < 0.05, `rate ${f.rate}`);
  assert.equal(f.season, null);
  assert.equal(f.spike, null);
});

test('pronóstico: los últimos 90 días pesan más que los 180', () => {
  const lines = [...steady('X', 1, { days: 180 }), ...steady('X', 3, { days: 90 })]; // últimos 90: 4/día; 90-180: 1/día
  const f = forecastDays(dailyUnits(lines).get('X'), TODAY);
  // 0,6 × 4 + 0,4 × 2,5 = 3,4
  assert.ok(Math.abs(f.rate - 3.4) < 0.1, `rate ${f.rate}`);
  assert.ok(f.rate > f.rate180);
});

test('pronóstico: un pico de una sola venta grande se recorta', () => {
  const lines = [...steady('X', 1, { every: 7, days: 175 }), { codigo: 'X', fecha: dayBefore(20), cantidad: 500, signo: 1 }];
  const f = forecastDays(dailyUnits(lines).get('X'), TODAY);
  assert.ok(f.spike);
  assert.equal(f.spike.units, 500);
  assert.ok(f.rate < 0.5, `rate ${f.rate}`);
});

test('pronóstico: estacionalidad con 12+ meses de historia estable', () => {
  // Todo el año 1 por día, pero diciembre-enero del año pasado 3 por día.
  const lines = steady('X', 1, { days: 400 });
  for (let d = 305; d <= 365; d += 1) lines.push({ codigo: 'X', fecha: dayBefore(d), cantidad: 2, signo: 1 });
  const f = forecastDays(dailyUnits(lines).get('X'), TODAY, { horizon: 45 });
  assert.ok(f.season > 1.5, `season ${f.season}`);
});

test('plazo: demora del SKU → medido → prometido → estimado', () => {
  assert.equal(leadTimeFor({ skuDays: 7 }).days, 7);
  assert.equal(leadTimeFor({ supplier: { leadDays: 12, leadSamples: 3 } }).days, 12);
  assert.match(leadTimeFor({ supplier: { leadDays: 12, leadSamples: 3 } }).source, /medido en 3/);
  assert.equal(leadTimeFor({ supplier: { leadDays: null, leadSamples: 0, profile: { entrega_dias: 20 } } }).days, 20);
  assert.equal(leadTimeFor({}).days, 15);
});

test('bulto: se infiere de las compras y se redondea', () => {
  assert.equal(inferPack([12, 24, 36]), 12);
  assert.equal(inferPack([10, 7]), null);
  assert.equal(inferPack([12]), null);
  assert.equal(roundToPack(25, { pack: 12 }), 36);
  assert.equal(roundToPack(3.2, {}), 4);
  assert.equal(roundToPack(3, { min: 10 }), 10);
  assert.equal(roundToPack(0, { pack: 12 }), 0);
});

test('proveedor por SKU: manda el último, sin borradores ni prácticas', () => {
  const orders = [
    { id: 'a', supplier: 'Quimica SA', status: 'recibida', ordered_at: '2026-10-01', currency: 'USD' },
    { id: 'b', supplier: 'Otra SRL', status: 'pedida', ordered_at: '2026-11-01', currency: 'ARS' },
    { id: 'c', supplier: 'Prueba', status: 'borrador', ordered_at: '2026-12-01' },
    { id: 'd', supplier: 'Test', status: 'recibida', is_test: true, ordered_at: '2026-12-02' },
  ];
  const items = [
    { order_id: 'a', sku: 'X', quantity: 12, unit_cost: 5 }, { order_id: 'b', sku: 'X', quantity: 24, unit_cost: 6000 },
    { order_id: 'c', sku: 'X', quantity: 1 }, { order_id: 'd', sku: 'X', quantity: 1 },
  ];
  const hit = suppliersBySku(orders, items).get('X');
  assert.equal(hit.key, 'otra');
  assert.equal(hit.lastCost, 6000);
  assert.equal(hit.currency, 'ARS');
});

test('kits de Dosificado: la venta del kit pasa a sus componentes', () => {
  const daily = dailyUnits([{ codigo: 'KT-1', fecha: '2026-12-01', cantidad: 2, signo: 1 }]);
  const { daily: out, kitCodes } = explodeKits(daily, [{ sku: 'KT-1', componentes: [{ sku: 'POL', kg: 10 }, { sku: 'ISO', kg: 11 }] }]);
  assert.ok(kitCodes.has('KT-1'));
  assert.deepEqual([...out.get('POL').values()], [20]);
  assert.deepEqual([...out.get('ISO').values()], [22]);
  assert.equal(out.has('KT-1'), false);
});

test('Producción: solo trabajos abiertos y materiales con SKU', () => {
  const recipe = () => ({ items: [{ id: 'resina', label: 'Resina', sku: 'RES', cantidad: 10 }, { id: 'madera', label: 'Madera', sku: '', cantidad: 5 }] });
  const out = productionDemand([{ estado: 'espera', numero: 1 }, { estado: 'en_curso', numero: 2 }, { estado: 'terminado', numero: 3 }], recipe);
  assert.equal(out.bySku.get('RES').qty, 20);
  assert.deepEqual(out.bySku.get('RES').jobs, ['#1', '#2']);
  assert.deepEqual(out.withoutSku, ['Madera']);
});

test('stock: Contabilium, conteo si allá es negativo, y dudoso sin dato', () => {
  const contabilium = new Map([['A', { vd: 5, mdq: 2 }], ['B', { vd: -3 }], ['C', { vd: -1 }]]);
  const counts = new Map([['B', 40]]);
  assert.equal(stockFor('A', { contabilium, counts }).qty, 7);
  assert.equal(stockFor('B', { contabilium, counts }).qty, 40);
  assert.ok(stockFor('C', { contabilium, counts }).unreliable);
  assert.ok(stockFor('Z', { contabilium, counts }).missing);
});

test('necesidades: urgencia, punto de pedido, lo ya pedido y la cantidad sugerida', () => {
  const lines = [...steady('ROJO', 2, { nombre: 'Resina' }), ...steady('NAR', 14, { every: 14, nombre: 'Gelcoat' }), ...steady('OK', 1, { nombre: 'Pigmento' })];
  const contabilium = new Map([['ROJO', { vd: 10 }], ['NAR', { vd: 20 }], ['OK', { vd: 500 }]]);
  const incoming = new Map([['NAR', { qty: 5, orders: ['OC-1'], eta: '2026-12-10' }]]);
  const rows = buildNeeds({ lines, contabilium, incoming, today: TODAY, skuConfig: new Map([['ROJO', { unidades_por_caja: 12 }]]) });
  const by = Object.fromEntries(rows.map((row) => [row.code, row]));
  assert.equal(by.ROJO.urgency, 'rojo'); // 10 de stock, 2 por día, 15 días de plazo
  assert.equal(by.ROJO.suggested % 12, 0);
  assert.ok(by.ROJO.suggested >= 2 * 45 - 10);
  assert.equal(by.NAR.urgency, 'naranja'); // 25 con lo pedido: alcanza el plazo pero está bajo el punto de pedido
  assert.equal(by.NAR.incoming, 5);
  assert.equal(by.OK.urgency, 'verde');
  assert.equal(by.OK.suggested, 0);
  assert.equal(rows[0].code, 'ROJO');
});

test('necesidades: la demanda de Producción suma aunque no se venda', () => {
  const production = { bySku: new Map([['FIBRA', { qty: 30, jobs: ['#4'], name: 'Fibra' }]]), withoutSku: [] };
  const rows = buildNeeds({ production, contabilium: new Map([['FIBRA', { vd: 10 }]]), today: TODAY });
  assert.equal(rows[0].code, 'FIBRA');
  assert.equal(rows[0].urgency, 'rojo');
  assert.equal(rows[0].suggested, 20);
});

test('grupos por proveedor y orden borrador', () => {
  const rows = [
    { code: 'A', name: 'A', suggested: 10, supplierKey: 'quimica', supplierName: 'Química SA', urgency: 'rojo', lastCost: 2, currency: 'USD' },
    { code: 'B', name: 'B', suggested: 0, supplierKey: 'quimica', supplierName: 'Química SA', urgency: 'verde' },
    { code: 'C', name: 'C', suggested: 5, supplierKey: '', supplierName: '', urgency: 'naranja', lastCost: null },
  ];
  const groups = groupBySupplier(rows, [{ key: 'quimica', profile: { minimo: 'USD 500' } }]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, 'Química SA');
  assert.equal(groups[0].totals.USD, 20);
  assert.equal(groups[0].minimo, 'USD 500');
  assert.equal(groups[1].name, 'Sin proveedor asignado');
  const draft = draftOrder(groups[0], { today: TODAY });
  assert.equal(draft.fields.status, 'borrador');
  assert.equal(draft.fields.supplier, 'Química SA');
  assert.deepEqual(draft.items.map((item) => [item.sku, item.quantity]), [['A', 10]]);
  assert.match(draft.fields.notes, /no le envía nada/);
  assert.equal(draftOrder(groups[1]).fields.supplier, '');
});

test('precisión: pronóstico del mes pasado contra lo real', () => {
  const lines = steady('X', 2, { days: 250 });
  const acc = forecastAccuracy(lines, { today: TODAY });
  assert.equal(acc.month, '2026-11');
  assert.ok(acc.accuracy >= 95, `accuracy ${acc.accuracy}`);
  assert.equal(acc.skus, 1);
});

test('datos que faltan: se dicen sin vueltas', () => {
  const notes = missingData([{ suggested: 3, supplierKey: '', leadSource: 'estimado (15 días…)', pack: null, urgency: 'rojo' }], { production: { withoutSku: ['Madera'] }, book: [] });
  assert.ok(notes.some((note) => /sin proveedor/.test(note)));
  assert.ok(notes.some((note) => /plazo estimado/.test(note)));
  assert.ok(notes.some((note) => /Madera/.test(note)));
});

test('stock dudoso: no entra en la orden hasta revisarlo', () => {
  const rows = buildNeeds({ lines: steady('NEG', 2), contabilium: new Map([['NEG', { vd: -40 }]]), today: TODAY });
  assert.equal(rows[0].urgency, 'revisar');
  assert.deepEqual(groupBySupplier(rows), []);
});
