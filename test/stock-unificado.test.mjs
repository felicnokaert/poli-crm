import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COLUMNS, gridTemplate, readColumns, saveColumns, toggleColumn, visibleColumns } from '../src/stock-columns.mjs';
import { pricesBySku } from '../src/stock-prices.mjs';
import { remitosDesde, salidasPorRemito, sortSheet } from '../src/stock-sheet.mjs';

test('columnas: las de siempre, costo solo admin, precios con permiso, y se recuerdan', () => {
  assert.deepEqual(visibleColumns(null, { hasSales: true }).map(([k]) => k), DEFAULT_COLUMNS.filter((k) => k !== 'alcanza'), '«Se termina» solo con Compras o admin');
  assert.ok(visibleColumns(null, { hasSales: true, canCompras: true }).map(([k]) => k).includes('alcanza'), '02/12: «Se termina» es una columna de la Hoja');
  assert.deepEqual(visibleColumns(['vd', 'costo', 'minorista'], {}).map(([k]) => k), ['vd'], 'sin permisos no hay precio ni costo');
  assert.deepEqual(visibleColumns(['vd', 'costo', 'minorista'], { canPrices: true }).map(([k]) => k), ['vd', 'minorista']);
  assert.deepEqual(visibleColumns(['vd', 'costo', 'margen'], { isAdmin: true }).map(([k]) => k), ['vd', 'costo', 'margen']);
  assert.deepEqual(visibleColumns(null, { hasSales: false }).map(([k]) => k), ['vd', 'mdq', 'cbVd', 'cbMdq', 'lastAt']);
  assert.deepEqual(toggleColumn(['vd'], 'mdq'), ['vd', 'mdq']);
  assert.deepEqual(toggleColumn(['vd', 'mdq'], 'vd'), ['mdq']);
  assert.equal(gridTemplate([['vd', 'x']]).split(' ').length >= 3, true);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveColumns('Diego@x', ['vd', 'costo'], storage);
  assert.deepEqual(readColumns('diego@x', storage), ['vd', 'costo']);
  // 02/12: quien guardó antes de que existiera «Se termina» la recibe una vez; si la saca, no vuelve
  const viejo = new Map([['poliplast-stock-columnas:ana@x', JSON.stringify(['vd'])]]);
  const sv = { getItem: (k) => viejo.get(k) ?? null, setItem: (k, v) => viejo.set(k, v) };
  assert.deepEqual(readColumns('ana@x', sv), ['vd', 'alcanza']);
  saveColumns('ana@x', ['vd'], sv);
  assert.deepEqual(readColumns('ana@x', sv), ['vd']);
  assert.equal(readColumns('otro', storage), null);
});

test('precios por SKU en USD: lista minorista y mayorista, Contabilium en pesos ÷ dólar, costo y margen', () => {
  const lists = [{ id: 'm', name: 'Lista minorista', currency: 'USD', vat_rate: 0.21, valid_from: '2026-01-01', valid_until: null, status: 'vigente' }, { id: 'w', name: 'Mayorista Penosil', currency: 'ARS', vat_rate: 0.21, valid_from: '2026-01-01', valid_until: null, status: 'vigente' }];
  const prices = [
    { variant_id: 'v1', price_list_id: 'm', min_quantity: 1, max_quantity: null, amount: 12.1, status: 'confirmado' },
    { variant_id: 'v1', price_list_id: 'w', min_quantity: 12, max_quantity: null, amount: 15000, status: 'confirmado' },
  ];
  const costs = [{ sku: 'pu-46', cost: 5, currency: 'USD', source: 'contabilium', detail: { precioFinal: 18000 }, updated_at: '2026-11-30T10:00:00Z' }];
  const map = pricesBySku({ variants: [{ id: 'v1', sku: 'PU-46', name: 'Espuma' }], prices, lists, costs, unique: [{ sku: 'PU-46', costo: 4, moneda: 'USD', fuente: 'compra' }], rate: 1500, today: '2026-12-01' });
  const row = map.get('PU-46');
  assert.equal(row.minorista.usd, 12.1);
  assert.equal(row.mayorista.usd, 10, '15000 pesos ÷ 1500');
  assert.equal(row.mayorista.from, 12);
  assert.equal(row.contabilium.usd, 12, '18000 pesos ÷ 1500, nunca × dólar');
  assert.deepEqual([row.cost.usd, row.cost.source], [4, 'compra'], 'manda el costo único');
  assert.equal(row.margen, 60, '(10 − 4) / 10 sobre la minorista sin IVA');
  assert.equal(row.tiers.length, 2);
});

test('hoja: orden por precio con vacíos al final y remito #N de lo que salió después del conteo', () => {
  const rows = [{ name: 'A', precio: { minorista: { usd: 5 } } }, { name: 'B', precio: null }, { name: 'C', precio: { minorista: { usd: 9 } } }];
  assert.deepEqual(sortSheet(rows, 'minorista', 'desc').map((r) => r.name), ['C', 'A', 'B']);
  const salidas = salidasPorRemito([
    { numero: '0001-00000123', fecha: '2026-11-29', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 3 }] },
    { numero: '0001-00000099', fecha: '2026-11-20', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 7 }] },
  ], ['PU-46']);
  assert.deepEqual(remitosDesde(salidas, 'pu-46', 'vd', '2026-11-25T09:00').map((r) => [r.numero, r.cantidad]), [['0001-00000123', 3]]);
});

test('ventas por semana (lo filtrado o un SKU)', async () => {
  const { weeklyTotals } = await import('../src/stock-weekly.mjs');
  const now = Date.parse('2026-12-01T15:00:00Z');
  const items = [
    { fecha: '2026-11-30', signo: 1, codigo: 'pu-46', cantidad: 10, neto_usd: 80 },
    { fecha: '2026-11-24', signo: 1, codigo: 'PU-46', cantidad: 5, neto_usd: 40 },
    { fecha: '2026-11-25', signo: -1, codigo: 'PU-46', cantidad: 1, neto_usd: 8 },
    { fecha: '2026-11-30', signo: 1, codigo: 'BL-10', cantidad: 3, neto_usd: 9 },
    { fecha: '2025-01-01', signo: 1, codigo: 'PU-46', cantidad: 99, neto_usd: 999 },
  ];
  const solo = weeklyTotals(items, { skus: ['PU-46'], days: 14, now });
  assert.deepEqual(solo.slice(-2).map((w) => [w.week, w.usd, w.units]), [['2026-11-23', 32, 4], ['2026-11-30', 80, 10]], 'la NC resta y lo viejo no entra');
  assert.equal(weeklyTotals(items, { days: 14, now }).at(-1).usd, 89, 'sin filtro suma todo');
});

test('stock con remitos: puede quedar en NEGATIVO y la fila pasa a «Negativo» (02/12)', async () => {
  const { conSalidas, salidasPorRemito, filterSheet } = await import('../src/stock-sheet.mjs');
  const salidas = salidasPorRemito([
    { fecha: '2026-11-29', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 15 }] },
    { fecha: '2026-11-29', deposito: 'Mar del Plata', items: [{ codigo: 'BL-1', cantidad: 2 }] },
  ], ['PU-46', 'BL-1']);
  const pu = conSalidas({ sku: 'PU-46', status: 'hay', vd: { count: 10, at: '2026-11-25T09:00', kgNow: null }, mdq: null }, salidas);
  assert.equal(pu.vdNeto, -5, 'no se frena en 0');
  assert.equal(pu.status, 'negativo');
  const bl = conSalidas({ sku: 'BL-1', status: 'hay', vd: null, mdq: { count: 2, at: '2026-11-25T09:00', kgNow: null } }, salidas);
  assert.deepEqual([bl.mdqNeto, bl.status], [0, 'sin']);
  const iso = conSalidas({ sku: 'IF-1', status: 'hay', vd: { count: 2, at: '2026-11-25T09:00', kgNow: 440 } }, salidas);
  assert.deepEqual([iso.vdNeto, iso.status], [null, 'hay'], 'lo que se cuenta en kilos no se resta');
  assert.deepEqual(filterSheet([pu, bl], { status: 'falta' }).map((r) => r.sku), ['PU-46', 'BL-1']);
  assert.deepEqual(filterSheet([pu, bl], { status: 'negativo' }).map((r) => r.sku), ['PU-46']);
});

test('ML en el stock (02/12): etiqueta preparada resta, devolución en buen estado suma, sin doble conteo', async () => {
  const { conSalidas, salidasPorRemito, salidasPorEtiqueta, entradasPorDevolucion, esPedidoDeML, salidoDesde } = await import('../src/stock-sheet.mjs');
  const skus = ['PU-46'];
  const escaneos = [
    { envio: '45001234561', estado: 'preparado', deposito: 'Villa Domínico', creado: '2026-11-29T12:00:00Z', lineas: [{ sku: 'pu-46', qty: 2 }] },
    { envio: '45001234561', estado: 'preparado', deposito: 'Villa Domínico', creado: '2026-11-29T12:05:00Z', lineas: [{ sku: 'PU-46', qty: 2 }] }, // repetido: una vez
    { envio: '45001234562', estado: 'cancelado', deposito: 'Villa Domínico', creado: '2026-11-29T12:00:00Z', lineas: [{ sku: 'PU-46', qty: 5 }] }, // cancelada: no resta
    { envio: '45001234563', estado: 'preparado', full: true, deposito: 'Villa Domínico', creado: '2026-11-29T12:00:00Z', lineas: [{ sku: 'PU-46', qty: 7 }] }, // Full: no resta
    { envio: '45001234564', estado: 'preparado', deposito: 'Villa Domínico', creado: '2026-11-20T12:00:00Z', lineas: [{ sku: 'PU-46', qty: 9 }] }, // antes del conteo: no cuenta
  ];
  const ml = salidasPorEtiqueta(escaneos, skus);
  assert.equal(salidoDesde(ml, 'PU-46', 'vd', '2026-11-25T09:00'), 2);
  const dev = entradasPorDevolucion([
    { deposito: 'Villa Domínico', creado: '2026-11-30T10:00:00Z', lineas: [{ sku: 'PU-46', recibido: 1, estado: 'buen' }, { sku: 'PU-46', recibido: 3, estado: 'mal' }] },
  ], skus);
  assert.equal(salidoDesde(dev, 'PU-46', 'vd', '2026-11-25T09:00'), 1, 'la de mal estado no suma');
  // Pedido de Entregas que es venta de ML: no resta por remito (ya restó por la etiqueta)
  const enviados = new Set(['45001234561']);
  const pedidos = [
    { cliente: 'MERCADO LIBRE', fecha: '2026-11-29', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 2 }] },
    { cliente: 'Constructora Sur', nota: 'envío 45001234561', fecha: '2026-11-29', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 2 }] },
    { cliente: 'Constructora Sur', fecha: '2026-11-29', deposito: 'Villa Domínico', items: [{ codigo: 'PU-46', cantidad: 3 }] },
  ];
  assert.deepEqual(pedidos.map((p) => esPedidoDeML(p, enviados)), [true, true, false]);
  const remitos = salidasPorRemito(pedidos.filter((p) => !esPedidoDeML(p, enviados)), skus);
  const fila = conSalidas({ sku: 'PU-46', status: 'hay', vd: { count: 10, at: '2026-11-25T09:00', kgNow: null } }, remitos, { ml, dev });
  assert.equal(fila.vdNeto, 10 - 3 - 2 + 1, 'contado − remito propio − ML + devolución');
  const neg = conSalidas({ sku: 'PU-46', status: 'hay', vd: { count: 3, at: '2026-11-25T09:00', kgNow: null } }, remitos, { ml, dev });
  assert.deepEqual([neg.vdNeto, neg.status], [-1, 'negativo']);
});
