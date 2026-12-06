import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectIntent } from '../src/assistant-answer.mjs';
import { asksApplicators } from '../src/assistant-rapyp.mjs';
import { asksClient } from '../src/assistant-client.mjs';

// Revisión del 23/10: preguntas típicas que el asistente entendía mal.
test('asistente: tema de preguntas típicas', () => {
  const cases = [
    ['cuanto rinde el easyspray', 'rendimiento'],
    ['cuantos kilos necesito para 20 m2', 'rendimiento'],
    ['sirve para tanques de agua potable?', 'alimentos'],
    ['cuanto tarda en llegar el envio a cordoba', 'envios'],
    ['con que pistola se aplica', 'aplicacion'],
    ['cuanto tarda en secar la poxiplast', 'tiempos'],
  ];
  for (const [query, key] of cases) assert.equal(detectIntent(query)?.key, key, query);
  assert.equal(detectIntent('cuanto sale la resina epoxi de 1 kg'), null);
});

test('asistente: aplicadores solo cuando se piden', () => {
  assert.ok(asksApplicators('que aplicadores me recomendas en cordoba'));
  assert.ok(asksApplicators('me recomendas un aplicador en rosario'));
  assert.ok(asksApplicators('quien lo aplica en mendoza'));
  assert.ok(!asksApplicators('con que pistola se aplica'));
  assert.ok(!asksApplicators('que me recomendas para el techo'));
});

test('asistente: pedidos de ficha de cliente', () => {
  assert.ok(asksClient('que sabes del cliente Pinturerias Rex'));
  assert.ok(asksClient('hablame de Lavopa'));
  assert.ok(asksClient('contame todo de Acme'));
});

// Revisión del 24/10: preguntas nuevas de Mercado Libre, Shopify y alertas.
import { asksMlEconomics } from '../src/ml-economics-view.mjs';
import { asksMlCompetition } from '../src/ml-competition-view.mjs';
import { asksMlImprove } from '../src/ml-improve.mjs';
import { asksPrice } from '../src/assistant-prices.mjs';
import { asksRivals } from '../src/assistant-extra.mjs';
import { asksOps, asksTacos, opsContext } from '../src/assistant-ops.mjs';

test('asistente: ganancia, catálogo y clips se entienden sin nombrar el tema exacto', () => {
  assert.ok(asksMlEconomics('cuanto gano por el balde de 20 litros en mercado libre'));
  assert.equal(detectIntent('cuanto gano por el balde de 20 litros en mercado libre'), null); // no es rendimiento
  assert.ok(asksMlCompetition('quien me gana en el catalogo'));
  assert.ok(asksMlImprove('que publicaciones no tienen clip'));
  assert.ok(!asksMlCompetition('quien es la competencia en espuma de poliuretano')); // esa es la de Academia
  assert.ok(asksRivals('quien es la competencia en espuma de poliuretano'));
  assert.ok(!asksClient('quien es la competencia en espuma de poliuretano'));
});

test('asistente: "cuantas cotizaciones se cierran" no busca precios de lista', () => {
  assert.ok(!asksPrice('cuantas cotizaciones se cierran'));
  assert.ok(asksPrice('cotizame 3 kilos de resina'));
  assert.ok(asksPrice('cuanto sale la resina epoxi de 1 kg'));
});

test('asistente: alertas, Shopify y TACoS salen de las alertas del CRM', () => {
  for (const query of ['que hay que atender hoy', 'tenemos pedidos sin despachar en shopify', 'cual es mi tacos', 'cuanto gaste en publicidad este mes']) assert.ok(asksOps(query), query);
  assert.ok(asksTacos('cual es mi tacos'));
  assert.ok(!asksOps('cuanto rinde el balde de poxiplast'));
  const now = Date.parse('2026-10-24T15:00:00Z');
  const text = opsContext([{ type: 'a', entity_id: '', severity: 'alta', title: 'Pedido #1174: retiro sin retirar hace 10 días', detail: 'Pagado.', first_seen: '2026-10-21T15:00:00Z' }], { tacos: true, now });
  assert.match(text, /Urgente: Pedido #1174/);
  assert.match(text, /hace 3 días/);
  assert.match(text, /NO está conectada/);
  assert.match(opsContext([], { now }), /No hay alertas guardadas/);
});

test('número de comprobante escrito en la pregunta (26/10)', async () => {
  const { invoiceNumbersOf, invoiceLine } = await import('../src/assistant-extra.mjs');
  assert.deepEqual(invoiceNumbersOf('YO TENGO 13/10/2026 FCA 0006-00011425').filter((n) => n === '0006-00011425'), ['0006-00011425']);
  assert.deepEqual(invoiceNumbersOf('la FCA 6-11425'), ['0006-00011425']);
  assert.deepEqual(invoiceNumbersOf('cuándo compró Thorne'), []);
  assert.match(invoiceLine({ fecha: '2026-10-13', tipo: 'FCA', numero: '0006-00011425', company: 'POLIPLAST', cliente: 'THORNE SRL', total: 114671.7 }), /13\/10\/2026 · FCA 0006-00011425 · POLIPLAST · THORNE SRL/);
});

// Examen del 30/11 (80 preguntas reales de Mercado Libre): temas que se entendían mal.
test('asistente: tema de las preguntas reales del examen del 30/11', () => {
  const cases = [
    ['Es apto alimentación', 'alimentos'],
    ['Le entra la bolsa de 15kg del perro pero sin pasar la comida?', 'medidas'],
    ['Hola, podria ser de 10 metros de largo?', 'medidas'],
    ['Necesito que venga sin cortes de 150cm x120cm', 'medidas'],
    ['Hola existe forma de darle un color a la mezcla final.?', 'color'],
    ['Ya viene con la boquilla incluida para usar con latex interior?', 'medidas'],
    ['Para un deck de 5 x 5 que está suspendido a 60 cm del suelo y lo quiero aislar desde abajo para que no trasmita el frio.', 'usos'],
    ['Hola,se puede fijar con en producto Fijaciones de Suprabon,es para una heladera "pozo de frio" de una embarcación', 'usos'],
    ['Necesito una resina para domes pero que tenga cierta flexibilidad ustedes venden?', 'usos'],
    ['Hola buenas tardes necesito comprar solamente 6 tarros y el limpiador. Me pasas el link?', 'aplicacion'],
  ];
  for (const [query, key] of cases) assert.equal(detectIntent(query)?.key, key, query);
  // «necesito» solo ya no es una pregunta de rendimiento; «cuántos kilos necesito para 20 m2» sí.
  assert.equal(detectIntent('cuantos kilos necesito para 20 m2')?.key, 'rendimiento');
});

// 06/12 (Felipe: «pulí el asistente»): batería de preguntas internas del equipo (comercial, gerencia, administración,
// depósito, ayuda de la app). Una prueba por cada cosa que caía mal.
import { asksClientAction, asksOffer, clientCards, offerContext } from '../src/assistant-client.mjs';
import { purchaseNameWords } from '../src/assistant-extra.mjs';
import { asksBusiness } from '../src/assistant-business.mjs';
import { workspaceAnswer } from '../src/assistant-workspace.mjs';
import { priceWords } from '../src/assistant-prices.mjs';
import { asksProductHub } from '../src/product-hub.mjs';
import { asksMetrics, metricsParts } from '../src/metricas.mjs';
import { clientGroupContext, withoutClientGroup, buildAiContext } from '../src/assistant-answer.mjs';

const CARTERA = [{ id: 'c1', company: 'Lavopa SA', phone: '11 5555-0000', cuit: '30-11111111-1' }, { id: 'c2', company: 'Thorne SRL' }, { id: 'c3', company: 'Resinas del Sur' }];

test('Poli interno: «qué le ofrezco», «pasame el teléfono», «armame un mensaje» encuentran la ficha del cliente', () => {
  for (const query of ['qué le ofrezco a Lavopa', 'pasame el teléfono de Lavopa', 'armame un mensaje para reactivar a Lavopa', 'cuál es el CUIT de Lavopa']) {
    assert.deepEqual(clientCards(CARTERA, query).map((card) => card.name), ['Lavopa SA'], query);
  }
  assert.ok(asksOffer('qué le ofrezco a Lavopa'));
  assert.ok(asksClientAction('recordame llamar mañana a Thorne'));
  // Una pregunta de producto no trae un cliente aunque una palabra se parezca a su nombre.
  assert.deepEqual(clientCards(CARTERA, 'cuánto rinde la resina epoxi'), []);
  assert.deepEqual(clientCards(CARTERA, 'precio de la resina'), []);
});

test('Poli interno: «qué le ofrezco» arma lo que compra y lo que se compra junto', () => {
  const history = { found: true, purchases12: 3, usd12: 1200, lastPurchase: '2026-11-20', products: [{ code: 'PU-46', name: 'Espuma PU-46', times: 3, last: '2026-11-20' }] };
  const text = offerContext('Lavopa SA', history, [{ code: 'PS-L47-1', name: 'Limpiador L-47', times: 9 }]);
  assert.match(text, /QUÉ COMPRA Lavopa SA/);
  assert.match(text, /Espuma PU-46 \(PU-46\)/);
  assert.match(text, /Limpiador L-47/);
  assert.match(offerContext('X', { found: false, products: [] }), /No hay renglones/);
});

test('Poli interno: «cuánto le debe» busca los comprobantes del cliente; las preguntas de la app y de toda la cartera no', () => {
  assert.deepEqual(purchaseNameWords('cuánto le debe Thorne'), ['thorne']);
  assert.deepEqual(purchaseNameWords('cuánto nos debe Thorne'), ['thorne']);
  assert.deepEqual(purchaseNameWords('cuánto nos deben'), []);
  assert.deepEqual(purchaseNameWords('dónde cargo un comprobante de pago de un cliente'), []);
  assert.deepEqual(purchaseNameWords('cómo cargo una orden de compra'), []);
  assert.deepEqual(purchaseNameWords('qué clientes dejaron de comprar'), []);
  assert.deepEqual(purchaseNameWords('cuándo compró Thorne'), ['thorne']);
});

test('Poli interno: preguntas de la operación no se toman como preguntas de producto', () => {
  for (const query of ['stock del balde de 20 litros', 'cuántas etiquetas de mercado libre faltan preparar', 'cómo viene el objetivo del mes', 'dónde está el pasillo del balde de 20 litros', 'cuánta comisión llevo este mes']) {
    assert.equal(detectIntent(query), null, query);
  }
  assert.equal(detectIntent('cuanto rinde el easyspray')?.key, 'rendimiento');
  assert.ok(!asksMlImprove('cuántas etiquetas de mercado libre faltan preparar'));
  assert.ok(!asksMlEconomics('cuánta comisión llevo este mes'));
  assert.ok(asksMlEconomics('cuánta comisión cobra mercado libre por el balde'));
});

test('Poli interno: agenda y clientes que se caen', () => {
  const tasks = [{ title: 'Llamar a Thorne', company: 'Thorne SRL', dueDate: '2026-12-06' }];
  assert.ok(workspaceAnswer('qué clientes tengo que llamar esta semana', { tasks, today: '2026-12-06' }).some((block) => block.key === 'tareas'));
  assert.ok(!workspaceAnswer('cheques que vencen esta semana', { tasks, today: '2026-12-06' }).some((block) => block.key === 'tareas'));
  for (const query of ['qué clientes se están cayendo', 'qué clientes tengo que llamar esta semana', 'qué clientes dejaron de comprar']) assert.ok(asksBusiness(query), query);
});

test('Poli interno: precio por SKU (también en minúscula)', () => {
  assert.deepEqual(priceWords('qué precio tiene el SKU RE-608-1'), ['re-608-1']);
  assert.deepEqual(priceWords('precio del re-608-1.5'), ['re-608-1.5']);
  assert.ok(asksProductHub('precio del re-608-1'));
  assert.deepEqual(priceWords('cuanto sale la resina epoxi de 1 kg'), ['resina', 'epoxi', 'kg']);
});

test('Poli interno: métricas para «cuánto nos deben», «cobros por revisar» y «objetivo», partidas por módulo', () => {
  for (const query of ['cuánto nos deben', 'cobros por revisar', 'cómo viene el objetivo del mes', 'cuánto vendimos en mercado libre este mes', 'pedidos de shopify sin despachar']) assert.ok(asksMetrics(query), query);
  assert.ok(!asksMetrics('cuánto rinde el easyspray'));
  const metricas = { at: '2026-12-06T10:00', values: { ventas: { facturacion: { texto: 'US$ 10.000' } }, cobranzas: { dso: { texto: '45 días' } }, rrhh: { dotacion: { texto: '30' } } } };
  const parts = metricsParts({ metricas });
  assert.deepEqual(parts.map((part) => part.module[0]), ['academy', 'academy']);
  assert.ok(parts.find((part) => /Cobranzas/.test(part.text)).module.includes('recibos'));
  assert.ok(!parts.some((part) => /RRHH/.test(part.text)), 'RRHH no va nunca');
});

test('Poli interno: los clientes del buscador van en su propia parte (módulo Clientes)', () => {
  const result = { groups: { clientes: [{ title: 'Lavopa SA', subtitle: '', snippet: 'Tel: 11 5555-0000' }], ayuda: [{ title: 'Tareas', snippet: 'Tus pendientes' }] }, order: ['clientes', 'ayuda'] };
  assert.match(clientGroupContext(result), /Lavopa SA: Tel: 11 5555-0000/);
  const rest = buildAiContext({ result: withoutClientGroup(result) });
  assert.doesNotMatch(rest, /Lavopa/);
  assert.match(rest, /Tareas/);
});
