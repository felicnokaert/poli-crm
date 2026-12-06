import test from 'node:test';
import assert from 'node:assert/strict';
import { lineasDelPedido, motivoDe, RECLAMOS_BUDGET_MS, resumenDe, sincronizarReclamos } from '../lib/ml-reclamos.mjs';
import { variacionDe } from '../lib/etiquetas.mjs';
import { queFaltaPreparar } from '../src/logistica/preparar.mjs';
import { cambioInterno, filtrarReclamos, resumenReclamos, textoParaComercial } from '../src/logistica/reclamos.mjs';
import { etiquetasTabs } from '../src/logistica/etiquetas-tabs.mjs';

// Caso real del 27/11 (FOAMFACTORY): 6 baldes ROJOS, la publicación se llama «… Blanco …», salieron blancos.
const PEDIDO_BALDES = { id: 2000019803366752, shipping: { id: 48643395301 }, order_items: [{ quantity: 6, item: { id: 'MLA1669795454', title: 'Balde Plástico 10 L Blanco Con Tapa - Hermético', seller_sku: 'BLRO-10-1', variation_id: 189774507787, variation_attributes: [{ id: 'COLOR', name: 'Color', value_name: 'Rojo' }] } }] };

test('reclamos: motivo en castellano y categoría; resumen sin HTML ni datos de entrega', () => {
  assert.deepEqual(motivoDe('different_color_or_size', 'Llegó bien', 'PDD9941'), { texto: 'No es el color, tamaño o modelo que eligió', categoria: 'preparacion' });
  assert.equal(motivoDe('delivery_date_was_not_met', '', 'PNR9521').categoria, 'envio');
  assert.equal(motivoDe('algo_nuevo', 'Detalle', 'PNR1').categoria, 'envio', 'PNR = no recibido');
  assert.equal(motivoDe('repentant_buyer').categoria, 'arrepentido');
  const r = resumenDe([
    { sender_role: 'respondent', message: 'confirmo', date_created: '2026-11-30T10:32' },
    { sender_role: 'mediator', message: '<p>Hola, soy el asistente virtual de Mercado Libre.</p> El comprador compró 25 y recibió 12.\n\nDatos de entrega:\nJuan Pérez, Calle 123', date_created: '2026-11-29T09:24' },
  ]);
  assert.equal(r, 'El comprador compró 25 y recibió 12.');
  assert.ok(!/Pérez|Calle/.test(r), 'nunca datos personales');
});

test('reclamos: las líneas del pedido traen la variación elegida (el color de los baldes)', () => {
  assert.deepEqual(lineasDelPedido(PEDIDO_BALDES), [{ qty: 6, sku: 'BLRO-10-1', titulo: 'Balde Plástico 10 L Blanco Con Tapa - Hermético', variacion: 'Color: Rojo', item_id: 'MLA1669795454' }]);
  assert.equal(variacionDe(PEDIDO_BALDES.order_items[0].item), 'Color: Rojo');
  assert.equal(variacionDe({}), '');
  const filas = queFaltaPreparar([{ id: '1', date_created: '2026-12-02', lines: [{ sku: 'BLRO-10-1', qty: 6, description: 'Balde Plástico 10 L Blanco', variacion: 'Color: Rojo' }] }], { hoy: '2026-12-02' });
  assert.equal(filas[0].producto, 'Balde Plástico 10 L Blanco — Color: Rojo', 'en «Qué falta preparar» el color elegido va con el producto');
});

function fakeHttp(routes, log = []) {
  return async (url) => {
    log.push(url);
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    const body = hit ? hit[1] : null;
    return { ok: Boolean(hit), status: hit ? 200 : 404, json: async () => body };
  };
}
function fakeStore(known = []) {
  const writes = { upsert: [], update: [] };
  return {
    writes,
    select: async () => known,
    upsert: async (t, rows) => { writes.upsert.push(...rows); },
    update: async (t, filter, values) => { writes.update.push({ filter, values }); },
  };
}

test('reclamos: sincronizar arma el reclamo, lo vincula con el envío y con quién lo escaneó', async () => {
  const log = [];
  const http = fakeHttp({
    'claims/search?status=opened': { paging: { total: 1 }, data: [{ id: 5621941541, resource: 'order', resource_id: 2000019803366752, reason_id: 'PDD9941', stage: 'dispute', status: 'opened', type: 'mediations', claimed_quantity: 6, date_created: '2026-11-27T21:44:11.000-04:00' }] },
    'claims/reasons/PDD9941': { id: 'PDD9941', name: 'different_color_or_size', detail: 'No es el color, tamaño o modelo que elegí' },
    '/orders/2000019803366752': PEDIDO_BALDES,
    'claims/5621941541/messages': [{ sender_role: 'mediator', message: 'La compra registrada es de 6 baldes de 10 L con tapa, color rojo. La compradora aclaró que recibió los 6 en color blanco.', date_created: '2026-11-27T21:44' }],
    'etq_escaneos?': [{ envio: '48643395301', por: 'Juan M.', creado: '2026-11-27T15:22:34Z', deposito: 'Villa Domínico', estado: 'preparado' }],
  }, log);
  const store = fakeStore();
  const out = await sincronizarReclamos({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'FOAMFACTORY', seller_id: '1669508845' }] });
  assert.equal(out.reclamos, 1);
  assert.deepEqual(out.errores, []);
  const fila = store.writes.upsert[0];
  assert.equal(fila.claim_id, '5621941541');
  assert.equal(fila.shipment_id, '48643395301');
  assert.equal(fila.categoria, 'preparacion');
  assert.equal(fila.preparo, 'Juan');
  assert.equal(fila.deposito, 'Villa Domínico');
  assert.equal(fila.lineas[0].variacion, 'Color: Rojo');
  assert.ok(!('motivo_real' in fila) && !('nota' in fila) && !('estado' in fila), 'la sincronización nunca pisa lo que carga Diego');
  assert.ok(log.every((u) => !/\/(claims|orders)\/[^?]*\/(pay|refund|actions)/.test(u)), 'solo lectura');
});

test('reclamos: un reclamo ya armado solo actualiza el estado; uno que ya no viene se pide para saber cómo cerró', async () => {
  const http = fakeHttp({
    'claims/search?status=opened': { data: [{ id: 1, status: 'opened', stage: 'dispute', last_updated: 'x' }] },
    '/post-purchase/v1/claims/2': { id: 2, status: 'closed', stage: 'dispute', last_updated: 'y' },
    'etq_escaneos?': [],
  });
  const store = fakeStore([
    { claim_id: '1', estado_ml: 'opened', order_id: '9', cuenta: 'POLIPLAST SRL', preparo: 'Neyen', shipment_id: '5' },
    { claim_id: '2', estado_ml: 'opened', order_id: '8', cuenta: 'POLIPLAST SRL', preparo: null, shipment_id: '6' },
  ]);
  await sincronizarReclamos({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL', seller_id: '150731396' }] });
  assert.equal(store.writes.upsert.length, 0, 'no se vuelve a armar lo que ya está');
  const cerro = store.writes.update.find((u) => u.filter === 'claim_id=eq.2');
  assert.equal(cerro.values.estado_ml, 'closed');
});

test('reclamos: sin permiso de post-venta lo dice claro', async () => {
  const http = async () => ({ ok: false, status: 403, json: async () => ({}) });
  const out = await sincronizarReclamos({ http, store: fakeStore(), tokenFor: async () => 't', accounts: [{ nickname: 'COMARG' }] });
  assert.match(out.errores[0], /COMARG: ML contestó 403 \(falta permiso de post-venta\)/);
});

test('reclamos (pantalla): filtros, resumen por quién preparó, lo que se guarda y el texto para el comercial', () => {
  const filas = [
    { claim_id: '1', categoria: 'preparacion', preparo: 'Juan M.', estado: 'nuevo', motivo_cliente: 'No es el color', lineas: [{ qty: 6, sku: 'BLRO-10-1', titulo: 'Balde', variacion: 'Color: Rojo' }], cuenta: 'FOAMFACTORY', order_id: '9', shipment_id: '5' },
    { claim_id: '2', categoria: 'preparacion', preparo: null, estado: 'investigando', motivo_real: 'faltante', lineas: [] },
    { claim_id: '3', categoria: 'envio', preparo: 'Neyen', estado: 'nuevo', lineas: [] },
  ];
  assert.deepEqual(filtrarReclamos(filas).map((r) => r.claim_id), ['1', '2'], 'por defecto, solo los de preparación');
  assert.deepEqual(filtrarReclamos(filas, { vista: 'todos', preparo: '-' }).map((r) => r.claim_id), ['2']);
  assert.deepEqual(filtrarReclamos(filas, { vista: 'todos', q: 'blro rojo' }).map((r) => r.claim_id), ['1']);
  const res = resumenReclamos(filas);
  assert.deepEqual([res.preparacion, res.sinRevisar, res.sinEscaneo], [2, 1, 1]);
  assert.deepEqual(res.porMotivo, [['Mal preparado', 1]], 'el valor viejo «faltante» se agrupa como Mal preparado');
  const c = cambioInterno({ motivo_real: 'inventado', nota: ' x ', estado: 'raro' }, 'Diego');
  assert.deepEqual([c.motivo_real, c.nota, c.estado, c.revisado_por], [null, 'x', 'nuevo', 'Diego']);
  const t = textoParaComercial(filas[0]);
  assert.match(t, /6 × BLRO-10-1 Balde \(Color: Rojo\)/);
  assert.match(t, /Preparó: Juan M\./);
});

test('reclamos: administradores y Jefe de depósito (02/12, como la base); Expedición no. 6/12: el admin los ve en Mercado Libre', () => {
  assert.ok(!etiquetasTabs({ role: 'admin' }).includes('reclamos'));
  assert.ok(!etiquetasTabs({ role: 'expedicion' }).includes('reclamos'));
  assert.ok(etiquetasTabs({ role: 'deposito' }).includes('reclamos'));
});

test('reclamos v2: también trae los cerrados recientes (ML cierra muchos en el día)', async () => {
  const hoy = new Date().toISOString();
  const http = fakeHttp({
    'claims/search?status=opened': { data: [] },
    'claims/search?status=closed': { data: [{ id: 7, status: 'closed', stage: 'claim', resource: 'order', resource_id: 99, reason_id: 'PDD9955', date_created: hoy }, { id: 8, status: 'closed', date_created: '2020-01-01T00:00:00Z' }] },
    'claims/reasons/PDD9955': { name: 'missing_item' },
    '/orders/99': { shipping: { id: 555 }, order_items: [] },
    'claims/7/messages': [],
    'etq_escaneos?': [],
  });
  const store = fakeStore();
  const out = await sincronizarReclamos({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL', seller_id: '1' }] });
  assert.equal(out.reclamos, 1, 'el de 2020 no');
  assert.equal(store.writes.upsert[0].estado_ml, 'closed');
  assert.equal(store.writes.upsert[0].motivo_cliente, 'Faltan unidades o productos');
});

test('reclamos v2: cargar a mano por número de envío (caso real 48683186551: sin reclamo, el cliente escribió por mensajes)', async () => {
  const { cargarManual, mensajeDelCliente } = await import('../lib/ml-reclamos.mjs');
  const urls = [];
  const http = fakeHttp({
    '/shipments/48683186551/items': [{ order_id: '2000019892637140', item_id: 'MLA4143369156', quantity: 1, description: 'Kit Easyspray' }],
    'claims/search?resource=order': { data: [] },
    '/orders/2000019892637140': { pack_id: null, order_items: [{ quantity: 1, item: { id: 'MLA4143369156', title: 'Kit Easyspray Penosil Aislacion Termoacustica +limpiador', seller_sku: 'KT-PS-3EASY+LIMPIADOR' } }] },
    '/messages/packs/2000019892637140/sellers/150731396': { messages: [
      { from: { user_id: 150731396 }, text: 'Buenas tardes, desde ya le pedimos disculpas.', message_date: { created: '2026-12-02T16:28' } },
      { from: { user_id: 213089496 }, text: 'Buenos días, no es lo que pedí.', message_date: { created: '2026-12-02T16:24' } },
    ] },
    'etq_escaneos?': [{ envio: '48683186551', por: 'Juan M.', creado: '2026-12-01T13:44:04Z', deposito: 'Villa Domínico' }],
  }, urls);
  const store = fakeStore();
  const out = await cargarManual({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL', seller_id: '150731396' }], envio: ' 4868 3186 551 ', quePaso: 'Le llegó otro kit', quien: 'Diego' });
  assert.deepEqual(out, { ok: true, claim_id: 'envio-48683186551', reclamo_ml: false, con_mensaje: true });
  const fila = store.writes.upsert[0];
  assert.equal(fila.tipo, 'manual');
  assert.equal(fila.preparo, 'Juan');
  assert.equal(fila.resumen, 'Mensaje del cliente: Buenos días, no es lo que pedí.', 'solo lo que escribió el cliente');
  assert.equal(fila.lineas[0].sku, 'KT-PS-3EASY+LIMPIADOR');
  assert.equal(fila.estado, 'investigando');
  assert.ok(urls.some((u) => u.includes('mark_as_read=false')), 'no le marca el mensaje como leído a Brenda');
  assert.equal(await mensajeDelCliente(async () => ({ ok: false, status: 403, json: async () => ({}) }), 't', '1', '2'), null);
  const mal = await cargarManual({ http, store, tokenFor: async () => 't', accounts: [], envio: '123' });
  assert.equal(mal.ok, false);
});

test('reclamos v2: si el envío SÍ tiene reclamo de ML, se guarda el reclamo (no uno a mano)', async () => {
  const { cargarManual } = await import('../lib/ml-reclamos.mjs');
  const http = fakeHttp({
    '/shipments/111111111/items': [{ order_id: '222' }],
    'claims/search?resource=order&resource_id=222': { data: [{ id: 333, resource: 'order', resource_id: 222, reason_id: 'X', status: 'opened' }] },
    'claims/reasons/X': { name: 'different_item_other' },
    '/orders/222': { shipping: { id: 111111111 }, order_items: [] },
    'claims/333/messages': [],
    'etq_escaneos?': [],
  });
  const store = fakeStore();
  const out = await cargarManual({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'COMARG', seller_id: '9' }], envio: '111111111', quePaso: 'avisó Brenda' });
  assert.deepEqual([out.claim_id, out.reclamo_ml], ['333', true]);
  assert.equal(store.writes.upsert[0].nota, 'avisó Brenda');
});

test('reclamos: la tanda deja margen para guardar antes del corte de 60 s de Vercel (caso 03/12 21:00)', async () => {
  assert.ok(RECLAMOS_BUDGET_MS <= 40000, 'después del tope todavía se buscan preparadores y se guarda fila por fila');
  // Si el tope vence mientras ML contesta la primera página, no se piden más páginas de búsqueda.
  const log = [];
  const base = fakeHttp({ 'claims/search': { data: Array.from({ length: 50 }, (_, i) => ({ id: i + 1, status: 'opened' })) }, 'etq_escaneos?': [] }, log);
  const http = async (url) => { if (url.includes('claims/search')) await new Promise((r) => setTimeout(r, 60)); return base(url); };
  await sincronizarReclamos({ http, store: fakeStore(), tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL' }], deadline: Date.now() + 30 });
  assert.equal(log.filter((u) => u.includes('claims/search')).length, 1);
});
