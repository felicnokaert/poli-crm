// Mercado Libre → Preguntas, mejoras del 04/12: historial con filtros, «Sugerir» ilimitado (repetida sin IA, Usar /
// Descartar), envío sin prometer gratis y lo respondido desde la app en el conocimiento de Poli. Sin llamar a ML ni a la IA.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { answerKey, draftWarnings, fichaSnippet, mentionsPlace, promisesFreeShipping, repeatedAnswer, shippingContext, shippingSensitive, similarity, suggestionPrompt } from '../src/ml-question-suggest.mjs';
import { cleanHistoryFilters, mergeByDate, rangeDates, responderLabel, safeSearch, shortDate } from '../src/ml-question-history.mjs';
import { historyQuestions, mlQuestionsAdmin } from '../lib/ml-questions.mjs';
import { itemRow, shippingOf, upsertItemRows } from '../lib/mercadolibre.mjs';
import { ML_ANSWER_PROMPT, assistantAi } from '../lib/assistant-ai.mjs';
import { arToday } from '../src/ar-date.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

// ---------- Sugerir ----------

test('similitud: preguntas parecidas por sus palabras con contenido (sin saludos)', () => {
  assert.ok(similarity('Hola, ¿cuánto rinde por m2?', 'Buenas! cuanto rinde x m2') >= 0.5);
  assert.ok(similarity('¿Viene con pistola?', '¿Cuánto rinde?') < 0.3);
  assert.equal(answerKey('Hola! Rinde 1 kg por m2. Saludos'), answerKey('hola, rinde 1 kg por m2!'));
});

test('respuesta repetida 3+ veces en ESTA publicación se ofrece sin IA; con 2 no alcanza', () => {
  const rows = [
    { question: '¿Cuánto rinde por m2?', answer: 'Hola! Rinde 1 kg por m2 a 1 mm de espesor. Saludos', answered_at: '2026-11-01' },
    { question: 'Cuanto rinde x m2?', answer: 'Hola, rinde 1 kg por m2 a 1 mm de espesor.', answered_at: '2026-11-20' },
    { question: '¿rinde por metro cuadrado cuanto?', answer: 'Buenas tardes! Rinde 1 kg por m2 a 1 mm de espesor', answered_at: '2026-10-01' },
    { question: '¿Viene con pistola?', answer: 'Hola! No, la pistola se compra aparte.', answered_at: '2026-11-02' },
  ];
  const found = repeatedAnswer('Hola, ¿cuánto rinde por m2?', { sameItem: rows });
  assert.equal(found.count, 3);
  assert.equal(found.scope, 'publicacion');
  assert.match(found.text, /1 kg por m2/);
  assert.equal(repeatedAnswer('Hola, ¿cuánto rinde por m2?', { sameItem: rows.slice(0, 2) }), null);
  // En el mismo producto (otra publicación con el mismo SKU) también cuenta.
  assert.equal(repeatedAnswer('Hola, ¿cuánto rinde por m2?', { sameItem: [], sameProduct: rows }).scope, 'producto');
});

test('respuestas cortas sin dato no cuentan como «la que ya usamos»', () => {
  const rows = Array.from({ length: 4 }, () => ({ question: '¿Tienen stock del producto?', answer: 'Hola, sí!' }));
  assert.equal(repeatedAnswer('¿Tienen stock?', { sameItem: rows }), null);
});

test('envío: una respuesta vieja que promete envío gratis NO se ofrece si preguntan por envío o nombran otro lugar', () => {
  const rows = Array.from({ length: 4 }, (_, index) => ({ question: '¿El envío a Córdoba es gratis?', answer: `Hola! Sí, el envío es gratis a todo el país ${index > 1 ? '' : 'por Mercado Envíos'}`.trim() }));
  assert.ok(shippingSensitive('¿Llega a Córdoba?'));
  assert.ok(mentionsPlace('¿envían a Mendoza capital?'));
  assert.ok(promisesFreeShipping('Hola! El envío es gratis.'));
  assert.ok(!promisesFreeShipping('El costo de envío lo ves en la publicación.'));
  assert.equal(repeatedAnswer('¿El envío a Córdoba es gratis?', { sameItem: rows }), null);
  assert.equal(draftWarnings('Hola! Sí, el envío es gratis.', 'Hola, ¿llega a Salta?').length, 1);
  assert.equal(draftWarnings('Hola! Sí, el envío es gratis.', '¿Cuánto rinde?').length, 0, 'si no es de envío, no avisa');
});

test('envío: el contexto usa lo que dice la publicación y siempre manda al código postal', () => {
  const text = shippingContext({ logistic_type: 'fulfillment', shipping: { free_shipping: true, local_pick_up: false } }, '¿El envío a Rosario es gratis?');
  assert.match(text, /Full/);
  assert.match(text, /ALGUNAS zonas/);
  assert.match(text, /código postal/);
  assert.match(text, /nombra un lugar/);
  assert.doesNotMatch(shippingContext({}, '¿Rinde?'), /Tipo de envío/, 'sin datos no inventa el tipo de envío');
  assert.match(ML_ANSWER_PROMPT, /NUNCA prometas envío gratis/);
});

test('ficha técnica: toma las frases que hablan de lo que preguntan', () => {
  const text = 'Espuma de poliuretano. Rendimiento: 1 kg cubre 2 m2 a 2 cm. Tiempo de secado 24 horas. Ver https://x.com';
  assert.match(fichaSnippet(text, '¿Cuál es el rendimiento?'), /Rendimiento: 1 kg/);
  assert.doesNotMatch(fichaSnippet(text, '¿rendimiento?'), /https/);
});

test('contexto para la IA en el orden pedido: respuestas, ficha, publicación y envío', () => {
  const text = suggestionPrompt({
    item: { title: 'Espuma PU-46', price: 1000, currency: 'ARS', sku: 'PS-PU46-1' },
    question: '¿Cuánto rinde?',
    sameItem: [{ question: '¿Rinde mucho?', answer: 'Rinde 1 kg por m2.' }],
    sameProduct: [{ question: '¿cuánto rinde?', answer: 'Rinde 1 kg por m2 (otra cuenta).' }],
    ficha: { title: 'Ficha PU-46', text: 'Rendimiento 1 kg/m2.' },
    listing: 'Ficha de la publicación en Mercado Libre:\n- Datos: Marca: Penosil',
  });
  const order = ['PUBLICACIÓN', 'LO QUE YA RESPONDIMOS EN ESTA PUBLICACIÓN', 'MISMO PRODUCTO', 'FICHA TÉCNICA', 'Marca: Penosil', 'ENVÍO'].map((needle) => text.indexOf(needle));
  assert.ok(order.every((index) => index >= 0), 'trae todas las partes');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'en orden');
});

test('la IA de preguntas de ML no tiene tope diario (Felipe: ilimitada)', async () => {
  const environment = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', SUPABASE_ANON_KEY: 'a' };
  // Brenda ya pasó el tope del día: igual le contesta en el modo de preguntas de ML; en el chat común, no.
  const http = async (url) => {
    const text = String(url);
    if (text.includes('anthropic')) return json({ content: [{ type: 'text', text: 'Hola! Rinde 1 kg.' }], usage: {} });
    if (text.includes('/auth/v1/user')) return json({ id: 'u1', email: 'brenda@grupopoliplast.com.ar', email_confirmed_at: '2026-01-01' });
    if (text.includes('key=eq.assistant-usage')) return json([{ detail: { day: arToday(), counts: { 'brenda@grupopoliplast.com.ar': 999 } } }]);
    return json([]);
  };
  const ml = await assistantAi({ headers: { authorization: 'Bearer t' }, body: { mode: 'ml-pregunta', question: '¿Cuánto rinde?', contextParts: [{ module: 'mercadolibre', text: 'PUBLICACIÓN: Espuma' }] } }, environment, http);
  assert.equal(ml.body.ok, true, JSON.stringify(ml.body));
  const chat = await assistantAi({ headers: { authorization: 'Bearer t' }, body: { question: '¿Cuánto rinde?' } }, environment, http);
  assert.equal(chat.body.reason, 'tope');
});

// ---------- Historial ----------

test('rangos de fechas en horario argentino', () => {
  const now = Date.parse('2026-12-04T15:00:00Z'); // viernes 4/12 12:00 ART
  assert.deepEqual(rangeDates('hoy', now), { from: '2026-12-04T03:00:00.000Z', to: '2026-12-05T03:00:00.000Z' });
  assert.deepEqual(rangeDates('semana-pasada', now), { from: '2026-11-23T03:00:00.000Z', to: '2026-11-30T03:00:00.000Z' });
  assert.deepEqual(rangeDates('mes-pasado', now), { from: '2026-11-01T03:00:00.000Z', to: '2026-12-01T03:00:00.000Z' });
  assert.equal(rangeDates('7dias', now).from, '2026-11-28T03:00:00.000Z');
  assert.deepEqual(rangeDates('todo', now), { from: '', to: '' });
  assert.deepEqual(rangeDates('fechas', now, { from: '2026-11-10', to: '2026-11-12' }), { from: '2026-11-10T03:00:00.000Z', to: '2026-11-13T03:00:00.000Z' });
  // A las 23:30 del 4/12 argentino (02:30 UTC del 5/12) «hoy» sigue siendo el 4.
  assert.equal(rangeDates('hoy', Date.parse('2026-12-05T02:30:00Z')).from, '2026-12-04T03:00:00.000Z');
});

test('filtros saneados: nada que rompa la consulta a la base', () => {
  const clean = cleanHistoryFilters({ text: 'rinde,(m2)*"x"%', item: 'MLA1;drop', seller: '12a', status: 'raro', by: 'Brenda@grupopoliplast.com.ar', page: '999' });
  assert.equal(clean.text, 'rinde m2 x');
  assert.equal(clean.item, 'MLA1drop');
  assert.equal(clean.seller, '');
  assert.equal(clean.status, 'respondidas', 'con «quién respondió» solo respondidas');
  assert.equal(clean.by, 'brenda@grupopoliplast.com.ar');
  assert.equal(clean.page, 39);
  assert.equal(safeSearch('a'.repeat(200)).length, 80);
  assert.equal(responderLabel({ status: 'respondida', by: 'brenda@grupopoliplast.com.ar' }), 'Brenda');
  assert.equal(responderLabel({ status: 'respondida' }), 'Mercado Libre');
  assert.equal(shortDate('2026-12-04T15:05:00Z'), '04/12/26 12:05');
  assert.deepEqual(mergeByDate([{ id: '1', asked_at: '2026-12-01' }], [{ id: '2', asked_at: '2026-12-03' }]).map((row) => row.id), ['2', '1']);
});

// Base de mentira: guarda los caminos pedidos y filtra lo justo para estas pruebas.
function historyStore({ answered = [], pending = [], log = [], pendingMissing = false } = {}) {
  const calls = [];
  const filterRows = (rows, path) => {
    let out = rows;
    const seller = path.match(/seller_id=eq\.(\d+)/)?.[1];
    if (seller) out = out.filter((row) => row.seller_id === seller);
    const status = path.match(/status=eq\.(\w+)/)?.[1];
    if (status) out = out.filter((row) => row.status === status);
    if (/answered_via=eq\.app/.test(path)) out = out.filter((row) => row.answered_via === 'app');
    const email = path.match(/answered_by_email=eq\.([^&]+)/)?.[1];
    if (email) out = out.filter((row) => row.answered_by_email === decodeURIComponent(email));
    const ids = path.match(/[?&]id=in\.\(([^)]*)\)/)?.[1];
    if (ids) out = out.filter((row) => ids.split(',').includes(row.id));
    const notIds = path.match(/id=not\.in\.\(([^)]*)\)/)?.[1];
    if (notIds) out = out.filter((row) => !notIds.split(',').includes(row.id));
    const items = path.match(/item_id=in\.\(([^)]*)\)/)?.[1];
    if (items) out = out.filter((row) => items.split(',').includes(row.item_id));
    const from = path.match(/asked_at=gte\.([^&]+)/)?.[1];
    if (from) out = out.filter((row) => row.asked_at >= decodeURIComponent(from));
    const like = path.match(/question\.ilike\.\*([^,]*)\*/)?.[1];
    if (like) { const word = decodeURIComponent(like).replace(/\*/g, ' ').toLowerCase(); out = out.filter((row) => `${row.question} ${row.answer || ''}`.toLowerCase().includes(word)); }
    out = [...out].sort((a, b) => String(b.asked_at).localeCompare(String(a.asked_at)));
    const offset = Number(path.match(/offset=(\d+)/)?.[1] || 0);
    const limit = Number(path.match(/limit=(\d+)/)?.[1] || out.length);
    return out.slice(offset, offset + limit);
  };
  const tableOf = (path) => path.split('?')[0];
  return {
    calls,
    async select(path) {
      calls.push(path);
      const table = tableOf(path);
      if (table === 'ml_questions_pending' && pendingMissing) throw new Error('relation "public.ml_questions_pending" does not exist (42P01)');
      if (table === 'ml_questions') return filterRows(answered, path);
      if (table === 'ml_questions_pending') return filterRows(pending, path);
      if (table === 'crm_system_status') return [{ detail: { log } }];
      if (table === 'ml_items') return /sku\.ilike\.\*PU46/i.test(path) ? [{ id: 'MLA1' }] : [];
      return [];
    },
    async count(path) {
      if (tableOf(path) === 'ml_questions_pending' && pendingMissing) throw new Error('42P01');
      return filterRows(tableOf(path) === 'ml_questions' ? answered : pending, path.replace(/&limit=\d+|&offset=\d+/g, '')).length;
    },
  };
}

const ANSWERED = [
  { id: '1', seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', answer: 'Rinde 1 kg', asked_at: '2026-12-04T13:00:00Z', answered_at: '2026-12-04T14:00:00Z' },
  { id: '2', seller_id: '222', item_id: 'MLA2', question: '¿Color?', answer: 'Blanco', asked_at: '2026-12-02T13:00:00Z', answered_at: '2026-12-02T14:00:00Z' },
  { id: '3', seller_id: '111', item_id: 'MLA1', question: '¿Pistola?', answer: 'Aparte', asked_at: '2026-11-01T13:00:00Z', answered_at: '2026-11-01T14:00:00Z' },
];
const PENDING = [
  { id: '1', seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', answer: 'Rinde 1 kg', status: 'respondida', answered_via: 'app', answered_by_email: 'brenda@grupopoliplast.com.ar', asked_at: '2026-12-04T13:00:00Z' },
  { id: '9', seller_id: '111', item_id: 'MLA1', question: '¿Envían a Salta?', status: 'pendiente', asked_at: '2026-12-03T13:00:00Z' },
];

test('historial «todas»: junta respondidas y sin responder, más nuevas primero, con quién respondió', async () => {
  const store = historyStore({ answered: ANSWERED, pending: PENDING });
  const result = await historyQuestions(store, { status: 'todas' });
  assert.deepEqual(result.rows.map((row) => `${row.id}:${row.status}`), ['1:respondida', '9:pendiente', '2:respondida', '3:respondida']);
  assert.equal(result.total, 4);
  assert.equal(result.rows[0].by, 'brenda@grupopoliplast.com.ar');
  assert.equal(result.rows[0].via, 'app');
  assert.equal(result.rows[2].via, 'ml');
  assert.ok(!('answered_by_email' in result.rows[0]));
});

test('historial: filtros de fecha, cuenta, SKU, texto, quién respondió y sin responder', async () => {
  const store = historyStore({ answered: ANSWERED, pending: PENDING, log: [{ id: '1', by: 'brenda@grupopoliplast.com.ar' }] });
  assert.deepEqual((await historyQuestions(store, { status: 'respondidas', from: '2026-12-01T03:00:00.000Z' })).rows.map((row) => row.id), ['1', '2']);
  assert.deepEqual((await historyQuestions(store, { status: 'respondidas', seller: '222' })).rows.map((row) => row.id), ['2']);
  assert.deepEqual((await historyQuestions(store, { status: 'respondidas', item: 'PU46' })).rows.map((row) => row.id), ['1', '3'], 'por SKU busca las publicaciones');
  assert.deepEqual((await historyQuestions(store, { status: 'respondidas', item: 'NADA' })).rows, []);
  assert.deepEqual((await historyQuestions(store, { status: 'respondidas', text: 'pistola' })).rows.map((row) => row.id), ['3']);
  assert.deepEqual((await historyQuestions(store, { status: 'pendientes' })).rows.map((row) => row.id), ['9']);
  const app = await historyQuestions(store, { by: 'brenda@grupopoliplast.com.ar' });
  assert.deepEqual(app.rows.map((row) => row.id), ['1']);
  assert.deepEqual(app.responders, ['brenda@grupopoliplast.com.ar']);
  assert.deepEqual((await historyQuestions(store, { by: 'ml' })).rows.map((row) => row.id), ['2', '3'], 'en Mercado Libre = sin las respondidas desde la app');
});

test('historial paginado de a 25 y sin la tabla de pendientes avisa needsTable', async () => {
  const many = Array.from({ length: 30 }, (_, index) => ({ id: String(100 + index), seller_id: '111', item_id: 'MLA1', question: `¿P${index}?`, answer: 'R', asked_at: `2026-11-${String(index % 28 + 1).padStart(2, '0')}T10:00:00Z` }));
  const store = historyStore({ answered: many, pendingMissing: true });
  const first = await historyQuestions(store, { status: 'todas' });
  assert.equal(first.rows.length, 25);
  assert.equal(first.total, 30);
  assert.equal(first.needsTable, true);
  const second = await historyQuestions(store, { status: 'todas', page: 1 });
  assert.equal(second.rows.length, 5);
  assert.ok(!second.rows.some((row) => first.rows.find((other) => other.id === row.id)), 'sin repetir entre páginas');
});

test('op history: misma puerta que responder (expedición no)', async () => {
  const environment = { ML_CLIENT_ID: 'a', ML_CLIENT_SECRET: 'b', SUPABASE_URL: 'https://x.supabase.co' };
  const store = historyStore({ answered: ANSWERED, pending: PENDING });
  store.select = ((original) => async (path) => (path.startsWith('ml_accounts') ? [{ seller_id: '111', nickname: 'POLIPLAST SRL' }] : original(path)))(store.select);
  const denied = await mlQuestionsAdmin({ body: { op: 'history' } }, environment, fetch, { authenticate: async () => ({ id: 'x', email: 'expedicion@grupopoliplast.com.ar' }), scope: async () => ({ known: true, admin: false, role: 'expedicion', denied: new Set(), granted: new Set() }), store });
  assert.equal(denied.status, 403);
  const ok = await mlQuestionsAdmin({ body: { op: 'history', filters: { status: 'respondidas' } } }, environment, fetch, { authenticate: async () => ({ id: 'y', email: 'felipe@grupopoliplast.com.ar' }), scope: async () => ({ admin: true }), store });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.nicknames['111'], 'POLIPLAST SRL');
  assert.equal(ok.body.rows.length, 3);
});

// ---------- Envío en la publicación y conocimiento ----------

test('itemRow guarda el envío de la publicación (sin datos del comprador)', () => {
  const row = itemRow({ id: 'MLA1', shipping: { mode: 'me2', free_shipping: true, logistic_type: 'cross_docking', local_pick_up: false, tags: ['mandatory_free_shipping'], dimensions: '10x10x10,500' } }, 's1');
  assert.deepEqual(row.shipping, { mode: 'me2', free_shipping: true, logistic_type: 'cross_docking', local_pick_up: false, tags: ['mandatory_free_shipping'] });
  assert.equal(shippingOf({}), null);
});

test('sin la columna shipping (migración sin aplicar) la sincronización guarda igual el resto', async () => {
  const saved = [];
  const store = { async upsert(table, rows) { if (rows.some((row) => 'shipping' in row)) throw new Error("Could not find the 'shipping' column of 'ml_items' in the schema cache (PGRST204)"); saved.push(...rows); } };
  await upsertItemRows(store, [itemRow({ id: 'MLA1', shipping: { free_shipping: true } }, 's1', 'desc')]);
  assert.equal(saved.length, 1);
  assert.ok(!('shipping' in saved[0]));
  const strict = { async upsert() { throw new Error('otro error'); } };
  await assert.rejects(() => upsertItemRows(strict, [itemRow({ id: 'MLA1' }, 's1')]), /otro error/);
});

test('lo respondido desde la app entra al conocimiento de Poli (ml_questions → search_ml_knowledge)', () => {
  const server = readFileSync(new URL('../lib/ml-questions.mjs', import.meta.url), 'utf8');
  assert.match(server, /store\.upsert\('ml_questions'/);
  const migration = readFileSync(new URL('../supabase/migrations/20261020_mercadolibre.sql', import.meta.url), 'utf8');
  assert.match(migration, /search_ml_knowledge[\s\S]*from ml_questions/);
  const shipping = readFileSync(new URL('../supabase/migrations/20261204_ml_items_shipping.sql', import.meta.url), 'utf8');
  assert.match(shipping, /add column if not exists shipping jsonb/);
});

// ---------- Pantalla ----------

// Supabase de mentira: tablas en memoria con los métodos que usa la pantalla.
function fakeSupabase(tables) {
  const query = (table) => {
    let rows = [...(tables[table] || [])];
    const builder = {
      select: () => builder,
      eq: (column, value) => { rows = rows.filter((row) => row[column] === value); return builder; },
      ilike: () => { rows = []; return builder; },
      in: (column, values) => { rows = rows.filter((row) => values.includes(row[column])); return builder; },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => ({ data: rows[0] || null, error: null }),
      then: (resolve) => resolve({ data: rows, error: null }),
    };
    return builder;
  };
  return { from: query, rpc: async () => ({ data: [], error: null }) };
}

const LIST = { ok: true, needsTable: false, errors: [], nicknames: { 111: 'POLIPLAST SRL' }, items: { MLA1: { id: 'MLA1', title: 'Espuma PU-46', sku: 'PS-PU46-1', price: 30320, currency: 'ARS', available_quantity: 4, status: 'active' } }, rows: [{ id: '9001', seller_id: '111', item_id: 'MLA1', question: 'Hola, ¿cuánto rinde por m2?', asked_at: '2026-12-04T10:00:00Z', status: 'pendiente' }] };

test('pantalla: la respuesta ya usada 3 veces aparece al instante, sin IA; «No usar» la cierra y el próximo pide a Poli', async () => {
  const { MlQuestions } = await loadJsxModule('src/MlQuestions.jsx');
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    calls.push(body);
    if (body.action === 'ml-preguntas' && body.op === 'list') return json(LIST);
    if (body.action === 'assistant') return json({ ok: true, draft: 'Hola! Rinde 1 kg por m2. El costo de envío lo ves con tu código postal.', review: '' });
    return json({}, 404);
  };
  const supabase = fakeSupabase({
    ml_items: [{ id: 'MLA1', sku: 'PS-PU46-1', description: 'Rinde 1 kg/m2', attributes: [], logistic_type: 'fulfillment' }, { id: 'MLA7', sku: 'PS-PU46-1' }],
    ml_questions: [
      { item_id: 'MLA1', question: '¿Cuánto rinde por m2?', answer: 'Hola! Rinde 1 kg por m2 a 1 mm.', answered_at: '2026-11-01' },
      { item_id: 'MLA1', question: 'cuanto rinde x m2', answer: 'Hola, rinde 1 kg por m2 a 1 mm', answered_at: '2026-11-02' },
      { item_id: 'MLA7', question: 'rinde por m2 cuanto?', answer: 'Buenas! Rinde 1 kg por m2 a 1 mm.', answered_at: '2026-11-03' },
    ],
    technical_documents: [],
  });
  try {
    const view = render(React.createElement(MlQuestions, { supabase, session: { access_token: 't' } }));
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-card')));
    const sugerir = () => [...view.container.querySelectorAll('.ml-q-actions button')].find((button) => /Sugerir|Pedir a Poli/.test(button.textContent));
    // 2 en esta publicación + 1 en otra con el mismo SKU: la de esta publicación no llega a 3; la del producto sí.
    fireEvent.click(sugerir());
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-suggestion')));
    assert.match(view.container.querySelector('.ml-q-suggestion').textContent, /Respuesta que ya usamos 3 veces/);
    assert.match(view.container.querySelector('.ml-q-suggestion').textContent, /mismo producto/);
    assert.ok(!calls.some((body) => body.action === 'assistant'), 'sin IA');
    fireEvent.click([...view.container.querySelectorAll('.ml-q-suggestion button')].find((button) => /No usar/.test(button.textContent)));
    assert.ok(!view.container.querySelector('.ml-q-suggestion'));
    assert.equal(view.container.querySelector('textarea').value, '', 'descartar no toca el cuadro');
    assert.match(sugerir().textContent, /Pedir a Poli/);
    fireEvent.click(sugerir());
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-suggestion')));
    const asked = calls.find((body) => body.action === 'assistant');
    assert.ok(asked, 'ahora sí pide a la IA');
    assert.match(asked.contextParts[0].text, /ENVÍO/);
    assert.match(asked.contextParts[0].text, /Full/);
    assert.match(asked.contextParts[0].text, /MISMO PRODUCTO/);
    fireEvent.click([...view.container.querySelectorAll('.ml-q-suggestion button')].find((button) => /Usar/.test(button.textContent)));
    assert.match(view.container.querySelector('textarea').value, /Rinde 1 kg por m2/);
  } finally {
    globalThis.fetch = original;
    cleanup();
  }
});

test('pantalla: pestaña Historial con filtros y paginado', async () => {
  const { MlQuestions } = await loadJsxModule('src/MlQuestions.jsx');
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    calls.push(body);
    if (body.op === 'list') return json(LIST);
    if (body.op === 'history') {
      const page = body.filters.page || 0;
      return json({ ok: true, total: 30, page, pageSize: 25, responders: ['brenda@grupopoliplast.com.ar'], nicknames: {}, items: { MLA1: { id: 'MLA1', title: 'Espuma PU-46', sku: 'PS-PU46-1' } },
        rows: [{ id: `h${page}`, seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', answer: 'Rinde 1 kg', asked_at: '2026-12-04T13:00:00Z', answered_at: '2026-12-04T14:00:00Z', status: 'respondida', by: 'brenda@grupopoliplast.com.ar', via: 'app' }] });
    }
    return json({}, 404);
  };
  try {
    const view = render(React.createElement(MlQuestions, { supabase: null, session: { access_token: 't' } }));
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-tabs')));
    fireEvent.click([...view.container.querySelectorAll('.ml-q-tabs button')].find((button) => /Historial/.test(button.textContent)));
    await waitFor(() => assert.ok(view.container.querySelector('.ml-qh-row')));
    assert.match(view.container.textContent, /Desde la app · Brenda/);
    assert.match(view.container.textContent, /SKU PS-PU46-1/);
    assert.match(view.container.textContent, /Página 1 de 2/);
    const first = calls.find((body) => body.op === 'history');
    assert.equal(first.filters.status, 'todas');
    assert.ok(first.filters.from, 'por defecto últimos 7 días');
    fireEvent.click([...view.container.querySelectorAll('.ml-qh-pager button')].find((button) => /Siguiente/.test(button.textContent)));
    await waitFor(() => assert.match(view.container.textContent, /Página 2 de 2/));
    await waitFor(() => assert.ok(calls.some((body) => body.op === 'history' && body.filters.page === 1)));
    const status = [...view.container.querySelectorAll('.ml-qh-filters select')][2];
    fireEvent.change(status, { target: { value: 'pendientes' } });
    await waitFor(() => assert.ok(calls.some((body) => body.op === 'history' && body.filters.status === 'pendientes' && body.filters.page === 0)), 'cambiar un filtro vuelve a la página 1');
  } finally {
    globalThis.fetch = original;
    cleanup();
  }
});
