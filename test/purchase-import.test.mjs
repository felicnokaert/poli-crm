// Compras → Importación (7/12): lógica pura de la planilla de solicitudes que se completa sola y el guardado del servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMlLink, parsePasted, parseQuickInput, parseDay, cleanRequest, upsertRequest, suggestedQty, effectiveStatus,
  buildImportRows, bestListingBySku, salesLastDays, filterImportRows, statusCounts, importCsv, importPrintHtml, candidateOrders,
} from '../src/purchase-import.mjs';
import { purchaseImportAdmin } from '../lib/purchase-import.mjs';

test('link de Mercado Libre: publicación, catálogo, item elegido en catálogo y texto suelto', () => {
  const item = parseMlLink('https://articulo.mercadolibre.com.ar/MLA-1428753921-rodillo-puntas-5-cm-_JM#position=3');
  assert.equal(item.id, 'MLA1428753921');
  assert.equal(item.kind, 'item');
  assert.equal(item.title, 'Rodillo puntas 5 cm');
  const chosen = parseMlLink('Mirá esto https://www.mercadolibre.com.ar/vaso-medidor-380ml/p/MLA19283746?pdp_filters=item_id:MLA1500000001');
  assert.equal(chosen.id, 'MLA1500000001');
  assert.equal(chosen.kind, 'item');
  assert.equal(chosen.title, 'Vaso medidor 380ml');
  const catalog = parseMlLink('https://www.mercadolibre.com.ar/silicona-40-shore/p/MLA2938475');
  assert.deepEqual([catalog.id, catalog.kind, catalog.title], ['MLA2938475', 'catalog', 'Silicona 40 shore']);
  assert.equal(parseMlLink('MLA-1428753921').id, 'MLA1428753921');
  assert.equal(parseMlLink('articulo.mercadolibre.com.ar/MLA-999999-algo-_JM').url, 'https://articulo.mercadolibre.com.ar/MLA-999999-algo-_JM');
  assert.equal(parseMlLink('Silicona 40 Shore'), null);
  assert.equal(parseMlLink(''), null);
});

test('caja de carga: SKU, nombre suelto o link', () => {
  assert.deepEqual(parseQuickInput('RD-130A-1 Resina para domes'), { sku: 'RD-130A-1', name: 'Resina para domes', mlUrl: '' });
  assert.deepEqual(parseQuickInput('Silicona 40 Shore 20 kg'), { sku: '', name: 'Silicona 40 Shore 20 kg', mlUrl: '' });
  assert.equal(parseQuickInput('https://articulo.mercadolibre.com.ar/MLA-1428753921-rodillo').mlUrl.startsWith('https://'), true);
});

test('pegar la planilla de Juan: reconoce cada celda y saltea el encabezado', () => {
  const rows = parsePasted([
    'SKU\tDescripción\tImagen\tCantidad sugerida\tLink ML\tEstado\tFecha de ingreso',
    '\tRodillo Puntas 5 cm\t\t\thttps://articulo.mercadolibre.com.ar/MLA-1428753921-rodillo-puntas-5-cm-_JM\tSolicitud de compra\t',
    'VASOMEDIDOR385ML-1\tVaso medidor 380 ml plástico\thttps://http2.mlstatic.com/foto.jpg\t1000\t\tSolicitud de compra',
    'PM253-2-1\tCanilla válvula tipo ardilla 2\t\t50\t\tSolicitud de compra\t18/09/2026',
    'Silicona 40 Shore 20 kg con certificado FDA',
    'RD-130A-1\tResina para domes\t\t1.000',
  ].join('\n'));
  assert.equal(rows.length, 5);
  assert.equal(rows[0].name, 'Rodillo Puntas 5 cm');
  assert.match(rows[0].mlUrl, /MLA-1428753921/);
  assert.deepEqual([rows[1].sku, rows[1].qty, rows[1].status], ['VASOMEDIDOR385ML-1', 1000, 'solicitud']);
  assert.deepEqual([rows[2].sku, rows[2].ingreso, rows[2].status], ['PM253-2-1', '2026-09-18', 'ingresado']);
  assert.equal(rows[3].sku, '');
  assert.equal(rows[4].qty, 1000);
  assert.equal(parseDay('31/02/2026'), '');
  assert.equal(parseDay('5/1/26'), '2026-01-05');
});

test('cleanRequest: sin nada no guarda; sin SKU sí; nunca pierde quién la creó', () => {
  assert.ok(cleanRequest({}).error);
  const { item } = cleanRequest({ name: 'Silicona 40 Shore', notes: 'con certificado FDA', qty: '20' }, { who: 'juan@x', now: 1000 });
  assert.equal(item.sku, '');
  assert.equal(item.qty, 20);
  assert.equal(item.status, 'solicitud');
  const { item: link } = cleanRequest({ mlUrl: 'https://articulo.mercadolibre.com.ar/MLA-1428753921-rodillo-puntas-5-cm-_JM' }, { who: 'juan@x' });
  assert.equal(link.mlId, 'MLA1428753921');
  assert.equal(link.mlTitle, 'Rodillo puntas 5 cm');
  const { item: edited } = cleanRequest({ id: item.id, sku: ' pm253-2-1 ', status: 'cotizando' }, { who: 'felipe@x', now: 2000, previous: item });
  assert.deepEqual([edited.id, edited.sku, edited.createdBy, edited.updatedBy, edited.status], [item.id, 'PM253-2-1', 'juan@x', 'felipe@x', 'cotizando']);
  assert.equal(upsertRequest([item], edited).length, 1);
});

test('cantidad sugerida: manda «Qué comprar» si hay demanda medida; si no, la escrita', () => {
  assert.deepEqual(suggestedQty({ qty: 50 }, null).qty, 50);
  assert.equal(suggestedQty({ qty: null }, null).source, 'sin dato');
  const need = { perMonth: 120, suggested: 300 };
  assert.equal(suggestedQty({ qty: null }, need).qty, 300);
  assert.equal(suggestedQty({ qty: null }, need).source, 'Qué comprar');
  const override = suggestedQty({ qty: 500 }, need);
  assert.deepEqual([override.qty, override.auto], [500, 300]);
  assert.equal(suggestedQty({ qty: null }, { perMonth: 10, suggested: 0 }).covered, true);
});

test('fecha de ingreso sola: la orden vinculada se recibe y queda Ingresado con la fecha de la recepción', () => {
  const orders = [{ id: 'o1', number: 'OC-1', status: 'en_camino', supplier: 'China SA' }];
  const items = [{ order_id: 'o1', sku: 'PM253-2-1', quantity: 50, received_qty: 0 }, { order_id: 'o1', sku: 'OTRO-1', quantity: 10, received_qty: 0 }];
  const request = { sku: 'PM253-2-1', orderId: 'o1', status: 'solicitud' };
  assert.equal(effectiveStatus(request, { orders, items }).status, 'en_camino');
  assert.equal(effectiveStatus(request, { orders: [{ ...orders[0], status: 'pedida' }], items }).status, 'pedido');
  // Llegó solo este SKU (la orden quedó recibida en parte): para esta solicitud ya ingresó.
  const partialOrder = [{ ...orders[0], status: 'recibida_parcial' }];
  const received = [{ ...items[0], received_qty: 50 }, items[1]];
  const events = [{ order_id: 'o1', kind: 'recibida', at: '2026-09-18T15:00:00Z', detail: { renglones: [{ sku: 'PM253-2-1', qty: 50 }] } }];
  const done = effectiveStatus(request, { orders: partialOrder, items: received, events });
  assert.deepEqual([done.status, done.ingreso], ['ingresado', '2026-09-18']);
  assert.match(done.ingresoSource, /OC-1/);
  // Si llegó una parte, sigue En camino y lo dice.
  const half = effectiveStatus(request, { orders: partialOrder, items: [{ ...items[0], received_qty: 20 }, items[1]], events });
  assert.equal(half.status, 'en_camino');
  assert.match(half.partialText, /20 de 50/);
  // Orden cancelada: vuelve a lo marcado a mano.
  assert.equal(effectiveStatus({ ...request, status: 'cotizando' }, { orders: [{ ...orders[0], status: 'cancelada' }], items }).status, 'cotizando');
  // Sin orden: la fecha a mano.
  assert.deepEqual(effectiveStatus({ status: 'ingresado', ingreso: '2026-09-18' }, {}).ingresoSource, 'a mano');
});

test('órdenes candidatas: primero las que tienen el SKU, nunca práctica ni canceladas', () => {
  const orders = [{ id: 'a', created_at: '2026-12-01' }, { id: 'b', created_at: '2026-12-02' }, { id: 'c', is_test: true }, { id: 'd', status: 'cancelada' }];
  const items = [{ order_id: 'a', sku: 'PM253-2-1' }, { order_id: 'c', sku: 'PM253-2-1' }];
  const { matching, rest } = candidateOrders({ sku: 'pm253-2-1' }, { orders, items });
  assert.deepEqual(matching.map((o) => o.id), ['a']);
  assert.deepEqual(rest.map((o) => o.id), ['b']);
});

test('cruce por SKU: foto del catálogo, nuestra publicación que más vende, competidor aparte, ventas y stock', () => {
  const ml = [
    { id: 'MLA1', title: 'Canilla ardilla', permalink: 'https://ml/1', status: 'active', sold_quantity: 10, picture_url: 'https://ml/f1.jpg', sku: 'PM253-2-1' },
    { id: 'MLA2', title: 'Canilla ardilla x2', permalink: 'https://ml/2', status: 'active', sold_quantity: 90, picture_url: 'https://ml/f2.jpg', sku: '', variation_skus: [{ id: 1, sku: 'PM253-2-1' }] },
    { id: 'MLA3', title: 'Pausada', status: 'paused', sold_quantity: 500, sku: 'PM253-2-1' },
    { id: 'MLA9', title: 'Vaso medidor', permalink: 'https://ml/9', status: 'active', sold_quantity: 3, picture_url: 'https://ml/f9.jpg', sku: 'VASOMEDIDOR385ML-1' },
  ];
  const best = bestListingBySku(ml);
  assert.equal(best.get('PM253-2-1').id, 'MLA2');
  const today = '2026-12-07';
  const sales30 = salesLastDays([
    { codigo: 'PM253-2-1', fecha: '2026-12-01', cantidad: 5, signo: 1 },
    { codigo: 'PM253-2-1', fecha: '2026-12-02', cantidad: 1, signo: -1, tipo: 'NCB' },
    { codigo: 'PM253-2-1', fecha: '2026-10-01', cantidad: 99, signo: 1 },
  ], { today });
  assert.equal(sales30.get('PM253-2-1'), 4);
  const requests = [
    { id: '1', sku: 'PM253-2-1', name: '', status: 'solicitud', createdAt: '2026-12-01' },
    { id: '2', sku: '', name: 'Rodillo Puntas 5 cm', mlId: 'MLA777', mlUrl: 'https://articulo.mercadolibre.com.ar/MLA-777-rodillo', mlTitle: 'Rodillo', status: 'solicitud', createdAt: '2026-12-02' },
    { id: '3', sku: '', name: '', mlId: 'MLA9', mlUrl: 'https://ml/9', status: 'cotizando', qty: 1000, createdAt: '2026-12-03' },
  ];
  const rows = buildImportRows(requests, {
    catalogBySku: new Map([['PM253-2-1', { name: 'Canilla válvula tipo ardilla 2', photo: 'https://cat/f.jpg' }]]),
    bestBySku: best, mlById: new Map([['MLA9', ml[3]]]),
    needsBySku: new Map([['PM253-2-1', { perMonth: 4, suggested: 50 }]]),
    stock: new Map([['PM253-2-1', { vd: 3, mdq: 1, gen: 0 }]]), sales30,
  });
  assert.deepEqual([rows[0].photo, rows[0].photoSource, rows[0].displayName, rows[0].ourUrl], ['https://cat/f.jpg', 'catálogo', 'Canilla válvula tipo ardilla 2', 'https://ml/2']);
  assert.deepEqual([rows[0].suggestion.qty, rows[0].sold30, rows[0].stock], [50, 4, 4]);
  // Competidor sin SKU: queda el link como referencia y el nombre escrito.
  assert.deepEqual([rows[1].noSku, rows[1].competitorUrl, rows[1].ourUrl, rows[1].sold30], [true, 'https://articulo.mercadolibre.com.ar/MLA-777-rodillo', '', null]);
  // Link de una publicación NUESTRA: toma el SKU, el título y la foto de la publicación.
  assert.deepEqual([rows[2].sku, rows[2].skuSource, rows[2].displayName, rows[2].photo, rows[2].competitorUrl], ['VASOMEDIDOR385ML-1', 'de nuestra publicación', 'Vaso medidor', 'https://ml/f9.jpg', '']);
  assert.equal(rows[2].suggestion.qty, 1000);
  const counts = statusCounts(rows);
  assert.deepEqual([counts.abiertas, counts.cotizando, counts.sinSku], [3, 1, 1]);
  assert.equal(filterImportRows(rows, { onlyNoSku: true }).length, 1);
  assert.equal(filterImportRows(rows, { text: 'ardilla' }).length, 1);
  // CSV y hoja para el proveedor: sin precios ni ventas ni stock.
  const csv = importCsv(rows);
  assert.match(csv, /^﻿SKU;Descripción;Cantidad/);
  assert.match(csv, /sin SKU;Rodillo Puntas 5 cm/);
  assert.doesNotMatch(csv, /precio|USD|\$/i);
  const html = importPrintHtml(rows, { today });
  assert.match(html, /PM253-2-1/);
  assert.doesNotMatch(html, /precio|USD/i);
});

function fakeStore(initial = []) {
  const state = { detail: { items: initial } };
  return {
    state,
    http: async (url, options = {}) => {
      if ((options.method || 'GET') === 'GET') return new Response(JSON.stringify([{ detail: state.detail }]), { status: 200 });
      const body = JSON.parse(options.body);
      state.detail = body[0].detail;
      return new Response('[]', { status: 201 });
    },
  };
}

test('servidor: solo administradores o quien tiene Compras; guarda, suma en lote y borra', async () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const store = fakeStore();
  const deps = (email, hasCompras) => ({
    authenticate: async () => ({ id: 'u', email }),
    isAdmin: (who) => who === 'felipe@grupopoliplast.com.ar',
    scope: async () => ({ admin: false, known: true, role: 'comercial', denied: new Set(), granted: new Set(hasCompras ? ['compras'] : []) }),
  });
  const no = await purchaseImportAdmin({ body: { op: 'list' } }, env, store.http, deps('ventas@grupopoliplast.com.ar', false));
  assert.equal(no.status, 403);
  const exp = await purchaseImportAdmin({ body: { op: 'list' } }, env, store.http, deps('expedicion@grupopoliplast.com.ar', true));
  assert.equal(exp.status, 403);
  const saved = await purchaseImportAdmin({ body: { op: 'save', item: { sku: 'PM253-2-1', qty: 50 } } }, env, store.http, deps('juan@grupopoliplast.com.ar', true));
  assert.equal(saved.status, 200);
  assert.equal(saved.body.items.length, 1);
  const bulk = await purchaseImportAdmin({ body: { op: 'bulk', items: [{ name: 'Silicona 40 Shore' }, {}] } }, env, store.http, deps('felipe@grupopoliplast.com.ar', false));
  assert.equal(bulk.status, 200);
  assert.equal(bulk.body.items.length, 2);
  assert.equal(bulk.body.errors.length, 1);
  const id = saved.body.saved[0].id;
  const removed = await purchaseImportAdmin({ body: { op: 'remove', id } }, env, store.http, deps('juan@grupopoliplast.com.ar', true));
  assert.equal(removed.body.items.length, 1);
  assert.equal(store.state.detail.items[0].name, 'Silicona 40 Shore');
});
