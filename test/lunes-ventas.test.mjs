// 05/12 · Hoja de ruta de Felipe: preguntas de ML (botón a la publicación, Usar / No usar que enseña), sonido y vibración
// de los avisos, y Gerencia → Ventas → «Qué dicen los clientes».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { draftWarnings, editedMuch, outsideAmba, placeNamed, shippingContext, suggestionFeedback, suggestionPrompt } from '../src/ml-question-suggest.mjs';
import { cleanSounds, pickAlert, soundFor, ring, TONE_SPECS } from '../src/notify-sound.mjs';
import { cleanPrefs, entregasNews, mostradorNews } from '../src/notification-prefs.mjs';
import { buildVoiceReport, minutesText, mostradorLosses, outOfStockAsked, questionTopic, questionTopics, rejectionReasons, responseTimes, voiceText } from '../src/client-voice.mjs';
import { VOICE_PROMPT, buildVoiceMessages } from '../lib/assistant-ai.mjs';
import { gerenciaTabsFor } from '../src/gerencia-tabs.mjs';

// ── A. Preguntas de Mercado Libre ────────────────────────────────────────────────────────────────────────────────
test('envío: nombra Santa Cruz y la publicación tiene gratis en algunas zonas → aclararlo', () => {
  const item = { title: 'Resina', shipping: { free_shipping: true } };
  const question = 'Hola, el envío a Santa Cruz es gratis?';
  assert.equal(placeNamed(question).toLowerCase(), 'santa cruz');
  assert.ok(outsideAmba(question));
  assert.ok(!outsideAmba('Llega gratis a CABA?'));
  assert.match(shippingContext(item, question), /ACLARÁ.*Santa Cruz/);
  assert.ok(draftWarnings('Hola! Sí, tenemos stock.', question, item).some((w) => /Santa Cruz/.test(w)));
  assert.deepEqual(draftWarnings('Hola! El costo lo ves poniendo tu código postal.', question, item), []);
});

test('«No usar»: la IA recibe las descartadas para no repetirlas', () => {
  const prompt = suggestionPrompt({ item: { title: 'X' }, question: 'rinde?', rejected: ['Hola! Rinde 2 m2.'] });
  assert.match(prompt, /DESCARTÓ[\s\S]*Rinde 2 m2/);
  assert.ok(!/DESCARTÓ/.test(suggestionPrompt({ item: {}, question: 'rinde?' })));
});

test('Usar / No usar / editada quedan como feedback para que Poli aprenda', () => {
  const item = { title: 'Espuma PU-46', sku: 'PS-PU46-1' };
  const suggestion = { source: 'ia', text: 'Hola! Rinde unos 40 litros de espuma.' };
  const used = suggestionFeedback({ question: '¿Cuánto rinde?', item, suggestion, vote: 'usada' });
  assert.equal(used.vote, 1);
  assert.equal(used.source, 'ml-sugerencia-usada');
  assert.match(used.question, /\[ML · Espuma PU-46 · SKU PS-PU46-1\] ¿Cuánto rinde\?/);
  const no = suggestionFeedback({ question: 'x', item, suggestion, vote: 'no-usada' });
  assert.equal(no.vote, -1);
  const edited = suggestionFeedback({ question: 'x', item, suggestion, vote: 'editada', sent: 'Hola! Rinde 45 litros.' });
  assert.match(edited.answer, /Sugerida \[Poli\][\s\S]*Respondida: Hola! Rinde 45 litros\./);
  assert.equal(editedMuch('Hola! Rinde unos 40 litros de espuma.', 'hola, rinde unos 40 litros de espuma'), false);
  assert.equal(editedMuch('Hola! Rinde unos 40 litros de espuma.', 'Hola! No tenemos ese dato, consultanos la superficie.'), true);
});

test('tarjeta de pregunta: botón a la publicación con nombre y SKU, sin precio', async () => {
  const { QuestionCard } = await loadJsxModule('src/MlQuestions.jsx');
  const inserts = [];
  const supabase = {
    from: (table) => ({
      insert: async (row) => { inserts.push({ table, row }); return { error: null }; },
      select: () => { const chain = { eq: () => chain, in: () => chain, order: () => chain, limit: async () => ({ data: [] }), ilike: () => chain, maybeSingle: async () => ({ data: null }) }; return chain; },
    }),
  };
  const row = { id: 'q1', seller_id: '1', item_id: 'MLA123', question: 'Tienen stock?', asked_at: new Date().toISOString() };
  const item = { title: 'Balde 20 L', sku: 'BL-20', price: 12345, currency: 'ARS', permalink: 'https://articulo.mercadolibre.com.ar/MLA-123', available_quantity: 4, status: 'active' };
  try {
    render(React.createElement(QuestionCard, { row, item, nickname: { 1: 'POLIPLAST' }, supabase, session: null, onAnswered: () => {} }));
    const link = document.querySelector('a.ml-q-go');
    assert.ok(link, 'hay botón a la publicación');
    assert.match(link.getAttribute('aria-label'), /Balde 20 L, SKU BL-20/);
    assert.match(link.textContent, /Ir a la publicación/);
    assert.ok(!/12\.345|12345/.test(document.body.textContent), 'no muestra el precio');
  } finally { cleanup(); }
});

// ── B. Sonido y vibración ────────────────────────────────────────────────────────────────────────────────────────
test('sonidos: por defecto nada; cada uno elige tono y vibración por tipo', () => {
  assert.deepEqual(cleanSounds({}), {});
  assert.deepEqual(cleanSounds({ 'ml-pregunta': { tone: 'fuerte', vibrate: true }, inventado: { tone: 'normal' }, mostrador: { tone: 'raro' } }), { 'ml-pregunta': { tone: 'fuerte', vibrate: true } });
  assert.deepEqual(soundFor({}, 'remito'), { tone: 'ninguno', vibrate: false });
  const prefs = cleanPrefs({ sounds: { remito: { tone: 'suave' } } });
  assert.deepEqual(prefs.sounds, { remito: { tone: 'suave', vibrate: false } });
  assert.ok(Object.keys(TONE_SPECS).every((tone) => TONE_SPECS[tone].notes.length > 0));
});

test('sonidos: suena solo por lo nuevo, sin leer y del tipo elegido; gana el más fuerte', () => {
  const items = [
    { id: 'ml-pregunta:1', group: 'Mercado Libre' },
    { id: 'mostrador:7', group: 'Mostrador', sound: 'mostrador' },
    { id: 'task:1', group: 'Tareas' },
  ];
  const sounds = { 'ml-pregunta': { tone: 'suave' }, mostrador: { tone: 'fuerte', vibrate: true } };
  assert.deepEqual(pickAlert(items, { seen: new Set(), sounds }), { kind: 'mostrador', tone: 'fuerte', vibrate: true, count: 2 });
  assert.equal(pickAlert(items, { seen: new Set(['mostrador:7', 'ml-pregunta:1']), sounds }), null, 'lo ya visto no suena');
  assert.equal(pickAlert(items, { seen: new Set(), read: ['mostrador:7', 'ml-pregunta:1'], sounds }), null, 'lo leído no suena');
  assert.equal(pickAlert(items, { seen: new Set(), sounds: {} }), null, 'sin elegir, no suena');
});

test('sonidos: vibra solo si el navegador lo permite y no suena sin un toque previo', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const calls = [];
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate: (pattern) => { calls.push(pattern); return true; } }, configurable: true });
  try {
    assert.equal(ring({ tone: 'ninguno', vibrate: true }), true);
    assert.equal(calls.length, 1);
    assert.equal(ring({ tone: 'normal', vibrate: false }), false, 'sin gesto previo el audio no se destraba');
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
    assert.equal(ring({ tone: 'ninguno', vibrate: true }), false, 'sin navigator.vibrate no rompe');
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
  }
});

test('avisos: Mostrador pendiente y remito cargado traen su tipo de sonido; expedición ve todos los pedidos', () => {
  const items = mostradorNews([{ id: 'a', numero: 12, cliente: 'Náutica Sur', estado: 'pendiente', lineas: [{}, {}], vendedor_nombre: 'Ezequiel', deposito: 'Mar del Plata' }, { id: 'b', estado: 'respondido' }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].sound, 'mostrador');
  assert.match(items[0].title, /#12: Náutica Sur/);
  const remito = entregasNews([{ id: 5, tipo: 'estado', a_estado: 'cargado', created_at: '2026-12-05T12:00:00Z', user_email: 'brenda@grupopoliplast.com.ar', pedido: { codigo: 40, cliente: 'X', vendedor_email: 'brenda@grupopoliplast.com.ar' } }], { email: 'expedicion@grupopoliplast.com.ar', scope: 'todos' });
  assert.equal(remito[0].sound, 'remito');
  assert.equal(cleanPrefs({}, { entregasDefault: 'todos' }).entregas, 'todos');
  assert.equal(cleanPrefs({ entregas: 'mios' }, { entregasDefault: 'todos' }).entregas, 'mios', 'lo que eligió manda');
});

test('campanita: «Qué quiero recibir» muestra los tonos y guarda el elegido', async () => {
  const { NotificationBell } = await loadJsxModule('src/NotificationBell.jsx');
  let saved = null;
  try {
    render(React.createElement(NotificationBell, { items: [], read: [], onRead: () => {}, onNavigate: () => {}, prefs: cleanPrefs({}), onPrefs: (next) => { saved = next; } }));
    fireEvent.click(screen.getByRole('button', { name: /Notificaciones/ }));
    fireEvent.click(screen.getByRole('button', { name: /Qué quiero recibir/ }));
    const select = screen.getByRole('combobox', { name: /Sonido: Pregunta nueva de Mercado Libre/ });
    fireEvent.change(select, { target: { value: 'fuerte' } });
    assert.deepEqual(saved.sounds['ml-pregunta'], { tone: 'fuerte', vibrate: false });
  } finally { cleanup(); }
});

// ── C. Qué dicen los clientes ────────────────────────────────────────────────────────────────────────────────────
test('temas: stock y precio primero, después los del asistente', () => {
  assert.equal(questionTopic('Hola, tienen stock del blanco?'), 'stock');
  assert.equal(questionTopic('Cuánto sale por mayor?'), 'precio');
  assert.equal(questionTopic('Cuánto rinde por m2?'), 'rendimiento');
  assert.equal(questionTopic('Envían a Rosario?'), 'envios');
  assert.equal(questionTopic('Hola'), 'otro');
  const topics = questionTopics([{ question: 'hay stock?' }, { question: 'tienen stock?' }, { question: 'rinde?' }]);
  assert.equal(topics[0].key, 'stock');
  assert.equal(topics[0].count, 2);
  assert.equal(topics[0].pct, 67);
});

test('tiempos de respuesta por cuenta: mediana, % en 1 h y 24 h, y las que siguen abiertas', () => {
  const at = (h) => new Date(Date.UTC(2026, 11, 1, h)).toISOString();
  const answered = [
    { seller_id: '1', asked_at: at(10), answered_at: at(10.5) },
    { seller_id: '1', asked_at: at(10), answered_at: at(12) },
    { seller_id: '1', asked_at: at(10), answered_at: new Date(Date.UTC(2026, 11, 3, 10)).toISOString() },
  ];
  const [row] = responseTimes(answered, [{ seller_id: '1', asked_at: at(8), status: 'pendiente' }], { nickname: { 1: 'POLIPLAST' }, now: Date.UTC(2026, 11, 1, 20) });
  assert.equal(row.name, 'POLIPLAST');
  assert.equal(row.answered, 3);
  assert.equal(row.median, 120);
  assert.equal(row.within1h, 33);
  assert.equal(row.within24h, 67);
  assert.equal(row.open, 1);
  assert.equal(minutesText(row.median), '2 h');
  assert.equal(minutesText(30), '30 min');
});

test('por qué no compraron: motivos de la Cola del día y Prospección', () => {
  const result = rejectionReasons([
    { kind: 'contacto', outcome: 'Sin interés · Precio' },
    { kind: 'contacto', outcome: 'Precio' },
    { kind: 'contacto', outcome: 'Con interés' },
    { kind: 'contacto', outcome: 'Sin interés · Ya tiene proveedor' },
    { kind: 'historial', outcome: 'Precio' },
  ]);
  assert.equal(result.contacts, 4);
  assert.equal(result.interested, 1);
  assert.deepEqual(result.reasons[0], { reason: 'Precio', count: 2 });
});

test('Mostrador: faltantes por producto y si se ofreció otro', () => {
  const orders = [
    { estado: 'confirmado', lineas: [{ key: 'a', name: 'Resina 1 kg', sku: 'RE-1', quantity: 5 }], respuesta: { kind: 'faltantes', lines: [{ key: 'a', available: 2 }] }, lineas_finales: [{ key: 'a' }, { key: 'b' }] },
    { estado: 'rechazado', lineas: [{ key: 'a', name: 'Resina 1 kg', sku: 'RE-1', quantity: 1 }], respuesta: { kind: 'faltantes', lines: [{ key: 'a', available: 0 }] } },
    { estado: 'confirmado', lineas: [], respuesta: { kind: 'ok', lines: [] } },
  ];
  const result = mostradorLosses(orders);
  assert.equal(result.withShortage, 2);
  assert.equal(result.rejected, 1);
  assert.deepEqual(result.products[0], { name: 'Resina 1 kg', sku: 'RE-1', times: 2, units: 4, alternative: 1 });
});

test('informe completo: filtra por período, junta pendientes y arma el texto para la IA', () => {
  const range = { from: '2026-11-30T03:00:00.000Z', to: '2026-12-07T03:00:00.000Z' };
  const report = buildVoiceReport({
    range,
    questions: [
      { id: 'q1', seller_id: '1', item_id: 'MLA1', question: 'tienen stock?', asked_at: '2026-12-01T12:00:00Z', answered_at: '2026-12-01T12:20:00Z' },
      { id: 'q0', seller_id: '1', item_id: 'MLA1', question: 'viejo', asked_at: '2026-11-01T12:00:00Z', answered_at: '2026-11-01T13:00:00Z' },
    ],
    pending: [{ id: 'q2', seller_id: '1', item_id: 'MLA1', question: 'cuando entra?', asked_at: '2026-12-02T12:00:00Z', status: 'pendiente' }],
    notes: [{ kind: 'contacto', outcome: 'Dólar', noted_at: '2026-12-02T10:00:00Z' }],
    items: { MLA1: { title: 'Guantes de nitrilo', sku: 'GN-1', available_quantity: 0, status: 'active' } },
    nickname: { 1: 'POLIPLAST' },
    now: Date.parse('2026-12-03T12:00:00Z'),
  });
  assert.equal(report.totalQuestions, 2);
  assert.equal(report.noStock[0].questions, 2);
  assert.equal(report.noStock[0].stockQuestions, 2);
  const text = voiceText(report, { periodLabel: 'Semana pasada' });
  assert.match(text, /QUÉ DICEN LOS CLIENTES · Semana pasada/);
  assert.match(text, /Dólar: 1/);
  assert.match(text, /POLIPLAST: 1 respondidas, mediana 20 min/);
  assert.match(text, /Guantes de nitrilo \(SKU GN-1\)/);
  assert.equal(outOfStockAsked([{ item_id: 'X', question: 'a' }], {}).length, 0);
  assert.match(buildVoiceMessages({ context: text })[0].content, /INFORME:[\s\S]*Guantes/);
  assert.match(VOICE_PROMPT, /SOLO los números/);
});

test('Gerencia → Ventas trae «Qué dicen los clientes»', () => {
  const ventas = gerenciaTabsFor({ role: 'gerencia' }).find((tab) => tab.id === 'ventas');
  assert.ok(ventas.parts.some((part) => part.id === 'clientes' && part.label === 'Qué dicen los clientes'));
});

test('Qué dicen los clientes (pantalla): muestra las 4 secciones y «Resumir con IA» no se llama solo', async () => {
  const { GerenciaClientes } = await loadJsxModule('src/GerenciaClientes.jsx');
  const chain = (data) => { const c = { select: () => c, gte: () => c, lt: () => c, eq: () => c, order: () => c, in: () => c, limit: async () => ({ data }), range: async () => ({ data }) }; return c; };
  const supabase = {
    from: (table) => chain(table === 'ml_questions' ? [{ id: 'q', seller_id: '1', item_id: 'M', question: 'tienen stock?', asked_at: new Date(Date.now() - 86400000 * 8).toISOString(), answered_at: new Date().toISOString() }] : []),
    rpc: async () => ({ data: [{ seller_id: '1', nickname: 'POLIPLAST' }] }),
  };
  const originalFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => { fetched += 1; return { ok: true, status: 200, json: async () => ({ ok: true, text: 'x' }) }; };
  try {
    render(React.createElement(GerenciaClientes, { supabase }));
    await waitFor(() => assert.ok(document.querySelector('.voice-grid')));
    const titles = [...document.querySelectorAll('.voice-section h3')].map((node) => node.textContent);
    assert.deepEqual(titles, ['Qué piden', 'Por qué no compraron', 'Cómo respondemos', 'Lo pidieron y no había']);
    assert.equal(fetched, 0, 'la IA no se llama sola');
  } finally { cleanup(); globalThis.fetch = originalFetch; }
});
