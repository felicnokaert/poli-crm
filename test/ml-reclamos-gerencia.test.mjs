import test from 'node:test';
import assert from 'node:assert/strict';
import { quejaEn, revisarMensajes, marcarEscaneado } from '../lib/ml-mensajes.mjs';
import { diagnosticar, porPublicacion, porCausa, mesesDe, nombreCausa } from '../src/logistica/reclamos-causas.mjs';
import { etiquetasTabs } from '../src/logistica/etiquetas-tabs.mjs';

test('quejas en mensajes: detecta lo que dice un cliente, ignora charla normal', () => {
  assert.equal(quejaEn('Buenos días, no es lo que pedí.').tipo, 'otro');
  assert.equal(quejaEn('Me llegó otro producto').tipo, 'otro');
  assert.equal(quejaEn('me faltan 13 espumas').tipo, 'faltante');
  assert.equal(quejaEn('Llegó roto el balde').tipo, 'roto');
  assert.equal(quejaEn('se salió todo el polvo').tipo, 'roto');
  assert.equal(quejaEn('pedí el rojo y vino blanco').tipo, 'color');
  assert.equal(quejaEn('Me mandaron otro color').tipo, 'color');
  for (const ok of ['Hola, ¿cuándo llega?', 'Gracias, llegó perfecto', 'Bárbaro. Sí, cuento con pistola.', '¿Tienen factura A?']) assert.equal(quejaEn(ok), null, ok);
});

const PEDIDO = { id: 2000019892637140, pack_id: null, shipping: { id: 48683186551 }, order_items: [{ quantity: 1, item: { id: 'MLA4143369156', title: 'Kit Easyspray Penosil +limpiador', seller_sku: 'KT-PS-3EASY+LIMPIADOR' } }] };
function fakeHttp(routes, log = []) {
  return async (url) => {
    log.push(url);
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    return { ok: Boolean(hit), status: hit ? 200 : 404, json: async () => (hit ? hit[1] : null) };
  };
}
function fakeStore(rows = {}) {
  const writes = { upsert: [] };
  return { writes, select: async (path) => (path.startsWith('crm_system_status') ? rows.estado || [] : rows.reclamos || []), upsert: async (t, r) => { writes.upsert.push({ t, r }); } };
}

test('revisar mensajes: crea el caso solo (caso real 48683186551), sin marcar leído y sin duplicar', async () => {
  const urls = [];
  const http = fakeHttp({
    '/messages/unread': { results: [{ resource: '/packs/2000019892637140/sellers/150731396', count: 1 }] },
    '/orders/search': { results: [{ id: 111, pack_id: null }] },
    '/messages/packs/2000019892637140/': { messages: [{ from: { user_id: 213089496 }, text: 'Buenos días, no es lo que pedí.', message_date: { created: '2026-12-02T16:24:00Z' } }] },
    '/messages/packs/111/': { messages: [{ from: { user_id: 5 }, text: 'Gracias, llegó perfecto' }] },
    '/orders/2000019892637140': PEDIDO,
    'claims/search?resource=order': { data: [] },
    'etq_escaneos?': [{ envio: '48683186551', por: 'Juan M.', creado: '2026-12-01T13:44:04Z', deposito: 'Villa Domínico', lineas: [{ sku: 'KT-PS-3EASY+LIMPIADOR', item_id: 'MLA4143369156' }] }],
  }, urls);
  const store = fakeStore();
  const out = await revisarMensajes({ http, store, tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL', seller_id: '150731396' }] });
  assert.equal(out.casos, 1);
  assert.equal(out.mirados, 2);
  const caso = store.writes.upsert.find((w) => w.t === 'ml_reclamos').r[0];
  assert.equal(caso.claim_id, 'msg-2000019892637140');
  assert.equal(caso.tipo, 'mensaje');
  assert.equal(caso.motivo_codigo, 'mensaje_otro');
  assert.equal(caso.preparo, 'Juan');
  assert.equal(caso.lineas[0].sku_escaneado, 'KT-PS-3EASY+LIMPIADOR');
  assert.ok(urls.filter((u) => u.includes('/messages/packs/')).every((u) => u.includes('mark_as_read=false')), 'nunca marca leído');
  assert.ok(store.writes.upsert.some((w) => w.t === 'crm_system_status'), 'recuerda qué miró');
  assert.equal(diagnosticar(caso).causa, 'mal_preparado', 'etiqueta bien, contenido mal');
  // ya tiene caso → no duplica
  const otra = fakeStore({ reclamos: [{ order_id: '2000019892637140', shipment_id: '48683186551' }] });
  assert.equal((await revisarMensajes({ http, store: otra, tokenFor: async () => 't', accounts: [{ nickname: 'POLIPLAST SRL', seller_id: '150731396' }] })).casos, 0);
});

test('diagnóstico automático: título confuso, SKU mal cargado, mal preparado, embalaje, transporte', () => {
  const baldes = { categoria: 'preparacion', motivo_codigo: 'different_color_or_size', lineas: [{ qty: 6, sku: 'BLRO-10-1', titulo: 'Balde Plástico 10 L Blanco Con Tapa', variacion: 'Color: Rojo', item_id: 'MLA1669795454' }] };
  const d = diagnosticar(baldes);
  assert.equal(d.causa, 'titulo_confuso');
  assert.match(d.queHacer, /sacar «Blanco»/);
  assert.equal(diagnosticar({ ...baldes, lineas: [{ ...baldes.lineas[0], sku: 'BLBL-10-1' }] }).causa, 'sku_mal_cargado', 'variación Rojo con SKU de blanco');
  assert.equal(diagnosticar({ categoria: 'preparacion', lineas: [{ sku: 'A-1', sku_escaneado: 'B-1' }] }).causa, 'sku_mal_cargado', 'se escaneó otro SKU');
  assert.equal(diagnosticar({ categoria: 'preparacion', motivo_codigo: 'missing_item', lineas: [{ sku: 'PS-810ML-1', titulo: 'Espuma' }] }).causa, 'mal_preparado');
  assert.equal(diagnosticar({ categoria: 'preparacion', motivo_codigo: 'broken_item', lineas: [] }).causa, 'embalaje');
  assert.equal(diagnosticar({ categoria: 'envio' }).causa, 'transporte');
  assert.equal(diagnosticar({ categoria: 'arrepentido' }).causa, 'arrepentido');
  const confirmado = diagnosticar({ ...baldes, motivo_real: 'mal_preparado' });
  assert.deepEqual([confirmado.causa, confirmado.confirmada], ['mal_preparado', true], 'lo que confirma Diego manda');
  assert.equal(nombreCausa('variante_equivocada'), 'Mal preparado', 'los valores viejos siguen andando');
});

test('reporte para Gerencia: por publicación, por causa y por mes', () => {
  const b = (fecha) => ({ fecha, cuenta: 'FOAMFACTORY', categoria: 'preparacion', motivo_codigo: 'different_color_or_size', lineas: [{ sku: 'BLRO-10-1', titulo: 'Balde 10 L Blanco', variacion: 'Color: Rojo', item_id: 'MLA1' }] });
  const filas = [b('2026-11-27T10:00:00Z'), b('2026-12-01T10:00:00Z'), { fecha: '2026-12-02T10:00:00Z', categoria: 'envio', lineas: [{ item_id: 'MLA2', titulo: 'Kit' }] }];
  const pubs = porPublicacion(filas);
  assert.deepEqual(pubs.map((p) => [p.item_id, p.total, p.principal]), [['MLA1', 2, 'titulo_confuso'], ['MLA2', 1, 'transporte']]);
  assert.match(pubs[0].accion, /Cambiar el título/);
  assert.equal(porPublicacion(filas, '2026-11').length, 1);
  assert.deepEqual(porCausa(filas, '2026-12').map(([id, , n]) => [id, n]), [['titulo_confuso', 1], ['transporte', 1]]);
  assert.deepEqual(mesesDe(filas), ['2026-12', '2026-11']);
  assert.deepEqual(marcarEscaneado([{ item_id: 'X', sku: 'A' }], [{ item_id: 'X', sku: 'b' }])[0].sku_escaneado, 'B');
});

test('Reclamos (6/12): Gerencia y admin lo ven en Mercado Libre, no en Etiquetas; el Jefe de depósito sigue en Etiquetas; Expedición nunca', async () => {
  const { reclamosEnMercadoLibre } = await import('../src/logistica/etiquetas-tabs.mjs');
  assert.ok(!etiquetasTabs({ role: 'gerencia' }).includes('reclamos'));
  assert.ok(reclamosEnMercadoLibre({ role: 'gerencia' }));
  assert.ok(!etiquetasTabs({ role: 'admin' }).includes('reclamos'));
  assert.ok(reclamosEnMercadoLibre({ role: 'admin' }));
  assert.ok(etiquetasTabs({ role: 'deposito' }).includes('reclamos'));
  assert.ok(!reclamosEnMercadoLibre({ role: 'deposito' }));
  assert.ok(!etiquetasTabs({ role: 'expedicion' }).includes('reclamos'));
  assert.ok(!reclamosEnMercadoLibre({ role: 'expedicion' }));
});

test('reporte: cada caso trae la misma fila que «Etiquetas escaneadas» del archivo en vivo', async () => {
  const { filaEscaneo, porPublicacion } = await import('../src/logistica/reclamos-causas.mjs');
  const r = { claim_id: 'msg-1', tipo: 'mensaje', shipment_id: '48683186551', preparo: 'Juan M.', preparado_at: '2026-12-01T13:44:04Z', deposito: 'Villa Domínico', cuenta: 'POLIPLAST SRL', categoria: 'preparacion', motivo_codigo: 'mensaje_otro', lineas: [{ qty: 1, sku: 'KT-PS-3EASY+LIMPIADOR', titulo: 'Kit Easyspray Penosil Aislacion Termoacustica +limpiador', item_id: 'MLA4143369156' }] };
  const e = filaEscaneo(r, r.lineas[0]);
  assert.deepEqual([e.fecha, e.hora, e.envio, e.escaneo, e.deposito, e.empresa, e.sku, e.publicacion, e.cant, e.estado], ['01/12/2026', '10:44:04', '48683186551', 'Juan M.', 'Villa Domínico', 'POLIPLAST SRL', 'KT-PS-3EASY+LIMPIADOR', 'MLA4143369156', 1, 'Preparado']);
  assert.equal(e.link, 'https://articulo.mercadolibre.com.ar/MLA-4143369156');
  assert.equal(porPublicacion([r])[0].casos[0].escaneo.envio, '48683186551');
  assert.equal(filaEscaneo({}, {}).estado, 'Sin escaneo');
});

test('de quién fue: vendedor/publicación vs preparador (Diego, Jefe de Logística)', async () => {
  const { diagnosticar, porResponsable, nombreResponsable } = await import('../src/logistica/reclamos-causas.mjs');
  const baldes = { categoria: 'preparacion', motivo_codigo: 'different_color_or_size', lineas: [{ sku: 'BLRO-10-1', titulo: 'Balde 10 L Blanco', variacion: 'Color: Rojo' }] };
  assert.equal(diagnosticar(baldes).responsable, 'vendedor', 'título confuso es de la publicación');
  assert.equal(diagnosticar({ categoria: 'preparacion', motivo_codigo: 'missing_item' }).responsable, 'preparador');
  assert.equal(diagnosticar({ categoria: 'preparacion', motivo_codigo: 'broken_item' }).responsable, 'preparador');
  assert.equal(diagnosticar({ categoria: 'envio' }).responsable, 'transporte');
  assert.equal(diagnosticar({ ...baldes, motivo_real: 'error_venta' }).responsable, 'vendedor', 'Diego lo marca como error de la venta');
  assert.equal(diagnosticar({ ...baldes, motivo_real: 'faltante' }).responsable, 'preparador', 'valores viejos también');
  assert.deepEqual(porResponsable([baldes, { categoria: 'envio' }, { categoria: 'preparacion', motivo_codigo: 'missing_item' }]).map(([id, , n]) => [id, n]), [['vendedor', 1], ['preparador', 1], ['transporte', 1]]);
  assert.equal(nombreResponsable('vendedor'), 'Vendedor / publicación');
});
