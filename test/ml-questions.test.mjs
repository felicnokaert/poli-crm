import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { MAX_ANSWER, answerProblems, ago, filterQuestions, isLate, listingContext, listingUrl, pendingRow, questionNews } from '../src/ml-question-rules.mjs';
import { SYNC_KEY, mlAnswerError, mlQuestionsAdmin, scopeCanAnswer } from '../lib/ml-questions.mjs';
import { saveQuestionState, syncPendingQuestions } from '../lib/ml-questions-sync.mjs';
import { processOne } from '../lib/ml-notifications.mjs';
import { ML_ANSWER_PROMPT, assistantAi } from '../lib/assistant-ai.mjs';

const NOW = Date.parse('2026-12-04T15:00:00Z');
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

// Base de mentira con la misma forma que db() de lib/mercadolibre.mjs.
function memoryStore({ pendingMissing = false, pending = [], accounts = [] } = {}) {
  const calls = [];
  const tables = { ml_questions_pending: [...pending], ml_accounts: accounts, ml_items: [{ id: 'MLA1', seller_id: '111', title: 'Espuma PU-46', price: 1000, currency: 'ARS', available_quantity: 7, status: 'active', thumbnail: 'https://http2.mlstatic.com/x.jpg', permalink: 'https://articulo.mercadolibre.com.ar/MLA-1' }], crm_system_status: [] };
  const missing = () => { throw new Error('relation "public.ml_questions_pending" does not exist (42P01)'); };
  return {
    calls,
    tables,
    async select(path) {
      calls.push(['select', path]);
      const table = path.split('?')[0];
      if (table === 'ml_questions_pending' && pendingMissing) missing();
      if (table === 'ml_questions_pending') {
        const id = path.match(/[?&]id=eq\.(\d+)/)?.[1];
        const seller = path.match(/seller_id=eq\.(\d+)/)?.[1];
        const before = path.match(/asked_at=lt\.([^&]+)/)?.[1];
        const inList = path.match(/[?&]id=in\.\(([\d,]+)\)/)?.[1]?.split(',');
        const via = path.match(/answered_via=eq\.([^&]+)/)?.[1];
        return tables.ml_questions_pending.filter((row) => (!id || row.id === id) && (!inList || inList.includes(row.id)) && (!via || row.answered_via === via) && (!seller || row.seller_id === seller) && (path.includes('status=eq.pendiente') ? row.status === 'pendiente' : true) && (!before || String(row.asked_at || '') < decodeURIComponent(before)));
      }
      return tables[table] || [];
    },
    async upsert(table, rows) {
      calls.push(['upsert', table, rows]);
      if (table === 'ml_questions_pending' && pendingMissing) missing();
      if (table === 'ml_questions_pending') for (const row of rows) { const index = tables.ml_questions_pending.findIndex((old) => old.id === row.id); if (index >= 0) tables.ml_questions_pending[index] = { ...tables.ml_questions_pending[index], ...row }; else tables.ml_questions_pending.push(row); }
      if (table === 'crm_system_status') tables.crm_system_status = rows;
    },
    async patch(table, filter, values) {
      calls.push(['patch', table, filter, values]);
      if (table === 'ml_questions_pending' && pendingMissing) missing();
      if (table === 'ml_questions_pending') {
        const ids = filter.match(/id=(?:eq\.(\d+)|in\.\(([\d,]+)\))/);
        const list = ids?.[1] ? [ids[1]] : (ids?.[2] || '').split(',');
        for (const row of tables.ml_questions_pending) if (list.includes(row.id) && (!filter.includes('status=eq.pendiente') || row.status === 'pendiente')) Object.assign(row, values);
      }
    },
  };
}

test('respuesta: vacía, muy larga, mail, teléfono, links y otros canales se avisan; importes y links de ML pasan', () => {
  assert.deepEqual(answerProblems('   '), ['Escribí la respuesta.']);
  assert.deepEqual(answerProblems('Hola! Sí, rinde 1 kg/m² a 1 mm. Precio $ 30.320 y 1.500.000 de algo. Saludos'), []);
  assert.match(answerProblems('x'.repeat(MAX_ANSWER + 1))[0], /muy larga/);
  assert.ok(answerProblems('Escribinos a ventas@poliplast.com.ar').some((text) => /mail/.test(text)));
  assert.ok(answerProblems('Llamanos al 11 5262 7555').some((text) => /teléfono/.test(text)));
  assert.ok(answerProblems('Mirá https://grupopoliplast.com.ar/ficha').some((text) => /link/.test(text)));
  assert.ok(answerProblems('Está en grupopoliplast.com.ar').some((text) => /página web/.test(text)));
  assert.deepEqual(answerProblems('Mirá la otra publicación https://articulo.mercadolibre.com.ar/MLA-123'), []);
  assert.ok(answerProblems('Escribinos por WhatsApp').some((text) => /otro canal/.test(text)));
});

test('preguntas: fila sin quién preguntó, hace cuánto, más de 24 h, filtro y aviso de la campanita', () => {
  const row = pendingRow({ id: 9001, text: '¿Rinde para 10 m²?', item_id: 'MLA1', date_created: '2026-12-03T10:00:00Z', status: 'UNANSWERED', from: { id: 555 } }, 111, '2026-12-04T00:00:00Z');
  assert.deepEqual(row, { id: '9001', seller_id: '111', item_id: 'MLA1', question: '¿Rinde para 10 m²?', asked_at: '2026-12-03T10:00:00Z', status: 'pendiente', synced_at: '2026-12-04T00:00:00Z' });
  assert.equal(pendingRow({ id: 1, text: 'x', answer: { text: 'sí' } }, 1).status, 'respondida');
  assert.equal(pendingRow({ id: 1, text: 'x', status: 'CLOSED_UNANSWERED' }, 1).status, 'cerrada');
  assert.equal(ago('2026-12-04T14:55:00Z', NOW), 'hace 5 min');
  assert.equal(ago('2026-12-04T12:00:00Z', NOW), 'hace 3 h');
  assert.equal(ago('2026-12-02T15:00:00Z', NOW), 'hace 2 días');
  assert.equal(isLate('2026-12-03T10:00:00Z', NOW), true);
  assert.equal(isLate('2026-12-04T10:00:00Z', NOW), false);
  const rows = [row, { id: '2', seller_id: '222', item_id: 'MLA2', question: '¿Tienen en blanco?', asked_at: '2026-12-04T10:00:00Z', status: 'pendiente' }];
  assert.deepEqual(filterQuestions(rows, { seller: '222' }).map((item) => item.id), ['2']);
  assert.deepEqual(filterQuestions(rows, { text: 'espuma', items: { MLA1: { title: 'Espuma PU-46' } } }).map((item) => item.id), ['9001']);
  assert.deepEqual(filterQuestions(rows, { order: 'nuevas' }).map((item) => item.id), ['2', '9001']);
  const news = questionNews([...rows, { ...row, id: '3', status: 'respondida' }], { nickname: { 111: 'POLIPLAST SRL' }, now: NOW });
  assert.equal(news.length, 2, 'la respondida ya no avisa');
  assert.equal(news[0].id, 'ml-pregunta:9001');
  assert.equal(news[0].group, 'Mercado Libre');
  assert.equal(news[0].mlTab, 'responder');
  assert.equal(news[0].kind, 'action');
  assert.match(news[0].title, /^Pregunta nueva en ML: «¿Rinde para 10 m²\?»$/);
  assert.match(news[0].detail, /POLIPLAST SRL · hace 1 día/);
});

test('contexto para sugerir: precio y stock solo de la publicación, sin links, con lo ya respondido', () => {
  const text = listingContext({ title: 'Espuma PU-46', price: 30320, currency: 'ARS', available_quantity: 4, sku: 'PS-PU46', description: 'Rinde mucho. Mirá https://x.com' }, [{ question: '¿Es expansiva?', answer: 'Sí, expande 40 veces.' }]);
  assert.match(text, /Precio publicado: \$ 30\.320/);
  assert.match(text, /Stock disponible en la publicación: 4/);
  assert.doesNotMatch(text, /https?:/);
  assert.match(text, /LO QUE YA RESPONDIMOS/);
  assert.match(ML_ANSWER_PROMPT, /SOLO los de la sección PUBLICACIÓN/);
  assert.match(ML_ANSWER_PROMPT, /PROHIBIDO/);
});

test('permiso: administradores y Comercial (Brenda); Gerencia, depósito y expedición no, salvo tildado', () => {
  const scope = (role, extra = {}) => ({ admin: false, role, known: true, denied: new Set(), granted: new Set(), roleChanges: {}, ...extra });
  assert.equal(scopeCanAnswer({ admin: true }), true);
  assert.equal(scopeCanAnswer(scope('comercial')), true);
  assert.equal(scopeCanAnswer(scope('gerencia')), false);
  assert.equal(scopeCanAnswer(scope('expedicion')), false);
  assert.equal(scopeCanAnswer(scope(null)), false, 'una cuenta sin perfil no la ve');
  assert.equal(scopeCanAnswer(scope('gerencia', { granted: new Set(['mercadolibre.preguntas']) })), true);
  assert.equal(scopeCanAnswer(scope('comercial', { denied: new Set(['mercadolibre.preguntas']) })), false);
  assert.equal(scopeCanAnswer(scope('comercial', { denied: new Set(['mercadolibre']) })), false);
  assert.equal(scopeCanAnswer(null), false);
});

const ENV = { ML_CLIENT_ID: 'app', ML_CLIENT_SECRET: 's', SUPABASE_URL: 'https://x.supabase.co' };
const ACCOUNTS = [{ seller_id: '111', nickname: 'POLIPLAST SRL', access_token: 'tok-111', expires_at: '2099-01-01T00:00:00Z' }, { seller_id: '222', nickname: 'FOAMFACTORY', access_token: 'tok-222', expires_at: '2099-01-01T00:00:00Z' }];
const brenda = async () => ({ id: 'u1', email: 'brenda@grupopoliplast.com.ar' });
const comercial = async () => ({ admin: false, role: 'comercial', known: true, denied: new Set(), granted: new Set(), roleChanges: {} });

async function call(body, { store, http, scope = comercial, authenticate = brenda } = {}) {
  // db() se reemplaza por la base de mentira: mlQuestionsAdmin usa db(environment, http) → se intercepta con SUPABASE_URL.
  return mlQuestionsAdmin({ body }, ENV, http, { authenticate, scope, store });
}

test('servidor: sin permiso → 403; sin sesión → 401', async () => {
  const http = async () => json({});
  assert.equal((await mlQuestionsAdmin({ body: {} }, ENV, http, { authenticate: async () => null })).status, 401);
  const result = await mlQuestionsAdmin({ body: { op: 'list' } }, ENV, http, { authenticate: brenda, scope: async () => ({ admin: false, role: 'expedicion', known: true, denied: new Set(), granted: new Set() }) });
  assert.equal(result.status, 403);
});

test('servidor: lista desde la tabla; sin la tabla la trae en vivo de ML y avisa «falta activar»', async () => {
  const withTable = memoryStore({ accounts: ACCOUNTS, pending: [{ id: '9001', seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', asked_at: '2026-12-03T10:00:00Z', status: 'pendiente' }, { id: '9002', seller_id: '111', item_id: 'MLA1', question: 'vieja', status: 'respondida' }] });
  withTable.tables.crm_system_status = [{ key: 'ml-questions-sync', last_run_at: new Date().toISOString() }];
  const ok = await call({ op: 'list' }, { store: withTable, http: async () => json({}) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.needsTable, false);
  assert.deepEqual(ok.body.rows.map((row) => row.id), ['9001']);
  assert.equal(ok.body.items.MLA1.title, 'Espuma PU-46');
  assert.equal(ok.body.nicknames['111'], 'POLIPLAST SRL');

  const seen = [];
  const http = async (url, init) => {
    seen.push([url.replace('https://api.mercadolibre.com', ''), init?.headers?.Authorization]);
    if (url.includes('seller_id=111')) return json({ total: 1, questions: [{ id: 7001, text: '¿Viene con pistola?', item_id: 'MLA1', status: 'UNANSWERED', date_created: '2026-12-04T09:00:00Z' }] });
    return json({ total: 0, questions: [] });
  };
  const live = await call({ op: 'list' }, { store: memoryStore({ accounts: ACCOUNTS, pendingMissing: true }), http });
  assert.equal(live.body.needsTable, true);
  assert.deepEqual(live.body.rows.map((row) => row.id), ['7001']);
  assert.ok(seen.some(([path, auth]) => path.startsWith('/questions/search?seller_id=111&status=UNANSWERED') && auth === 'Bearer tok-111'), 'cada cuenta con su token');
  assert.ok(seen.some(([path, auth]) => path.startsWith('/questions/search?seller_id=222') && auth === 'Bearer tok-222'));
});

test('servidor: responder manda POST /answers con la cuenta dueña, la saca de pendientes y deja quién y cuándo', async () => {
  const store = memoryStore({ accounts: ACCOUNTS, pending: [{ id: '9001', seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', asked_at: '2026-12-03T10:00:00Z', status: 'pendiente' }] });
  const sent = [];
  const http = async (url, init = {}) => {
    const path = url.replace('https://api.mercadolibre.com', '');
    sent.push({ path, method: init.method || 'GET', auth: init.headers?.Authorization, body: init.body });
    if (path.startsWith('/questions/9001')) return json({ id: 9001, seller_id: 111, item_id: 'MLA1', text: '¿Rinde?', status: 'UNANSWERED', date_created: '2026-12-03T10:00:00Z' });
    if (path === '/answers') return json({ id: 9001, status: 'ANSWERED' });
    return json({}, 404);
  };
  const result = await mlQuestionsAdmin({ body: { op: 'answer', questionId: '9001', sellerId: '222', text: 'Hola! Rinde 1 kg/m² a 1 mm. Saludos' } }, ENV, http, { authenticate: brenda, scope: comercial, store, now: () => '2026-12-04T15:00:00Z' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const post = sent.find((entry) => entry.path === '/answers');
  assert.equal(post.method, 'POST');
  assert.equal(post.auth, 'Bearer tok-111', 'la cuenta dueña sale de la tabla, no de lo que manda la pantalla');
  assert.deepEqual(JSON.parse(post.body), { question_id: 9001, text: 'Hola! Rinde 1 kg/m² a 1 mm. Saludos' });
  const row = store.tables.ml_questions_pending[0];
  assert.equal(row.status, 'respondida');
  assert.equal(row.answered_by_email, 'brenda@grupopoliplast.com.ar');
  assert.equal(row.answered_via, 'app');
  assert.equal(row.answered_at, '2026-12-04T15:00:00Z');
  assert.ok(store.calls.some(([kind, table, rows]) => kind === 'upsert' && table === 'ml_questions' && rows[0].answer.startsWith('Hola!')), 'queda como conocimiento del asistente');
  const log = store.tables.crm_system_status[0];
  assert.equal(log.key, 'ml-answers-log');
  assert.deepEqual(log.detail.log[0], { id: '9001', seller: 'POLIPLAST SRL', item: 'MLA1', by: 'brenda@grupopoliplast.com.ar', at: '2026-12-04T15:00:00Z', chars: 35 });
});

test('servidor: no manda si el texto tiene contacto, si ya la respondieron o si ML la rechaza', async () => {
  const accounts = ACCOUNTS;
  const posted = [];
  const store = () => memoryStore({ accounts, pending: [{ id: '9001', seller_id: '111', item_id: 'MLA1', question: '¿Rinde?', status: 'pendiente' }] });
  const bad = await mlQuestionsAdmin({ body: { op: 'answer', questionId: '9001', text: 'Llamá al 11 5262 7555' } }, ENV, async (url, init) => { posted.push(init?.method); return json({}); }, { authenticate: brenda, scope: comercial, store: store() });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /teléfono/);
  assert.equal(posted.length, 0, 'ni siquiera se consulta a ML');

  const already = store();
  const twice = await mlQuestionsAdmin({ body: { op: 'answer', questionId: '9001', text: 'Hola! Sí.' } }, ENV, async (url, init = {}) => {
    if (init.method === 'POST') throw new Error('no debería mandar');
    return json({ id: 9001, seller_id: 111, status: 'ANSWERED', answer: { text: 'Sí, rinde.' } });
  }, { authenticate: brenda, scope: comercial, store: already });
  assert.equal(twice.status, 409);
  assert.equal(twice.body.answered, true);
  assert.equal(already.tables.ml_questions_pending[0].status, 'respondida');

  const refused = await mlQuestionsAdmin({ body: { op: 'answer', questionId: '9001', text: 'Hola! Sí.' } }, ENV, async (url, init = {}) => {
    if (init.method === 'POST') return json({ message: 'The answer contains forbidden_words' }, 400);
    return json({ id: 9001, seller_id: 111, status: 'UNANSWERED' });
  }, { authenticate: brenda, scope: comercial, store: store() });
  assert.equal(refused.status, 502);
  assert.match(refused.body.error, /datos de contacto o un link/);
  assert.match(mlAnswerError(403, {}), /lectura y escritura/);
  assert.match(mlAnswerError(403, {}, { nickname: 'PURMAC', abilities: { answer: false } }), /cuenta PURMAC.*solo en lectura.*reconectá la cuenta PURMAC/);
});

test('sincronización: guarda las nuevas y da por respondidas las que ya no están (contestadas desde ML o Administrado)', async () => {
  const store = memoryStore({ pending: [{ id: '1', seller_id: '111', status: 'pendiente', question: 'vieja' }, { id: '2', seller_id: '111', status: 'pendiente', question: 'sigue' }] });
  const http = async () => json({ total: 2, questions: [{ id: 2, text: 'sigue', item_id: 'MLA1', status: 'UNANSWERED' }, { id: 3, text: 'nueva', item_id: 'MLA1', status: 'UNANSWERED' }] });
  const result = await syncPendingQuestions({ seller_id: '111' }, 'tok', { http, store, now: () => '2026-12-04T00:00:00Z' });
  assert.deepEqual(result, { pending: 2, closed: 1, complete: true, rechecked: 0 });
  const byId = Object.fromEntries(store.tables.ml_questions_pending.map((row) => [row.id, row]));
  assert.equal(byId['1'].status, 'respondida');
  assert.equal(byId['1'].answered_via, 'ml');
  assert.equal(byId['3'].status, 'pendiente');
});

test('tiempo real: pregunta sin responder queda pendiente; al responderla desde ML se va (no pisa a quien respondió desde la app)', async () => {
  const store = memoryStore();
  const account = { seller_id: '111' };
  const http = async () => json({ id: 55, item_id: 'MLA1', text: '¿Rinde?', status: 'UNANSWERED', date_created: '2026-12-04T10:00:00Z' });
  assert.equal((await processOne({ topic: 'questions', resource: '/questions/55' }, account, 't', { http, store })).note, 'ok');
  assert.equal(store.tables.ml_questions_pending[0].status, 'pendiente');
  assert.ok(!store.calls.some(([kind, table]) => kind === 'upsert' && table === 'ml_questions'), 'ml_questions sigue con solo respondidas');
  assert.equal(await saveQuestionState({ id: 55, text: '¿Rinde?', answer: { text: 'Sí', date_created: '2026-12-04T11:00:00Z' } }, '111', store), 'respondida');
  assert.equal(store.tables.ml_questions_pending[0].status, 'respondida');
  assert.equal(store.tables.ml_questions_pending[0].answer, 'Sí');
  // Sin la tabla, el aviso se procesa igual.
  assert.equal(await saveQuestionState({ id: 56, text: 'x', status: 'UNANSWERED' }, '111', memoryStore({ pendingMissing: true })), 'sin tabla');
});

test('asistente: modo ml-pregunta usa su prompt, sin herramientas, y separa «Para revisar»', async () => {
  let payload = null;
  const http = async (url, init = {}) => {
    if (String(url).includes('anthropic')) { payload = JSON.parse(init.body); return json({ content: [{ type: 'text', text: 'Hola! Sí, rinde 1 kg/m².\nPara revisar: confirmá el espesor.' }], usage: {} }); }
    if (String(url).includes('/auth/v1/user')) return json({ id: 'u1', email: 'brenda@grupopoliplast.com.ar', email_confirmed_at: '2026-01-01' });
    // 7/12: sin perfil asignado no recibiría nada del contexto; Brenda es comercial.
    if (String(url).includes('app_user_roles')) return json([{ role: 'comercial' }]);
    return json([]);
  };
  const environment = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', SUPABASE_ANON_KEY: 'a' };
  const result = await assistantAi({ headers: { authorization: 'Bearer t' }, body: { mode: 'ml-pregunta', question: '¿Rinde?', contextParts: [{ module: 'mercadolibre', text: 'PUBLICACIÓN: Espuma' }] } }, environment, http);
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true, JSON.stringify(result.body));
  assert.equal(result.body.draft, 'Hola! Sí, rinde 1 kg/m².');
  assert.equal(result.body.review, 'confirmá el espesor.');
  assert.equal(payload.system, ML_ANSWER_PROMPT);
  assert.equal(payload.tools, undefined);
  assert.match(payload.messages[0].content, /PUBLICACIÓN: Espuma/);
});

test('pantalla: lista las pendientes, sugiere con Poli, avisa contacto y al responder desaparece', async () => {
  const { MlQuestions } = await loadJsxModule('src/MlQuestions.jsx');
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    calls.push(body);
    if (body.action === 'ml-preguntas' && body.op === 'list') return json({ ok: true, needsTable: true, errors: [], nicknames: { 111: 'POLIPLAST SRL' }, items: { MLA1: { id: 'MLA1', title: 'Espuma PU-46', price: 30320, currency: 'ARS', available_quantity: 4, status: 'active' } }, rows: [{ id: '9001', seller_id: '111', item_id: 'MLA1', question: '¿Rinde para 10 m²?', asked_at: '2026-12-01T10:00:00Z', status: 'pendiente' }] });
    if (body.action === 'assistant') return json({ ok: true, draft: 'Hola! Sí, alcanza.', review: '' });
    if (body.action === 'ml-preguntas' && body.op === 'answer') return json({ ok: true, id: '9001' });
    return json({}, 404);
  };
  try {
    const view = render(React.createElement(MlQuestions, { supabase: null, session: { access_token: 't' } }));
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-card')));
    assert.match(view.container.textContent, /Falta activar el guardado/);
    assert.match(view.container.textContent, /POLIPLAST SRL/);
    assert.match(view.container.textContent, /más de 24 h sin respuesta/);
    assert.match(view.container.textContent, /Sin SKU/, 'sin SKU en la publicación se avisa');
    assert.equal(view.container.querySelector('a.ml-q-go')?.getAttribute('href'), 'https://articulo.mercadolibre.com.ar/MLA-1', 'link a la publicación aunque no haya permalink');
    const box = view.container.querySelector('textarea');
    fireEvent.change(box, { target: { value: 'Escribime al 11 5262 7555' } });
    assert.match(view.container.querySelector('.ml-q-problems').textContent, /teléfono/);
    const send = [...view.container.querySelectorAll('button')].find((button) => /Responder/.test(button.textContent));
    assert.equal(send.disabled, true);
    fireEvent.click([...view.container.querySelectorAll('button')].find((button) => /^\s*Sugerir$/.test(button.textContent)));
    await waitFor(() => assert.ok(view.container.querySelector('.ml-q-suggestion')));
    assert.match(view.container.querySelector('.ml-q-suggestion').textContent, /Sugerencia de Poli/);
    fireEvent.click([...view.container.querySelectorAll('.ml-q-suggestion button')].find((button) => /Usar/.test(button.textContent)));
    await waitFor(() => assert.equal(view.container.querySelector('textarea').value, 'Hola! Sí, alcanza. Saludos, Grupo Poliplast'));
    assert.ok(!view.container.querySelector('.ml-q-suggestion'), 'Usar cierra el cuadro');
    const asked = calls.find((body) => body.action === 'assistant');
    assert.equal(asked.mode, 'ml-pregunta');
    assert.match(asked.contextParts[0].text, /Precio publicado/);
    fireEvent.click([...view.container.querySelectorAll('button')].find((button) => /Responder/.test(button.textContent)));
    await waitFor(() => assert.ok(!view.container.querySelector('.ml-q-card')));
    assert.match(view.container.textContent, /Respondida/);
    const answer = calls.find((body) => body.op === 'answer');
    assert.deepEqual({ questionId: answer.questionId, sellerId: answer.sellerId, text: answer.text }, { questionId: '9001', sellerId: '111', text: 'Hola! Sí, alcanza. Saludos, Grupo Poliplast' });
  } finally {
    globalThis.fetch = original;
    cleanup();
  }
});

test('servidor: si nunca se releyó (o hace más de 3 min), «list» trae las pendientes de ML antes de mostrar', async () => {
  const store = memoryStore({ accounts: ACCOUNTS });
  const http = async (url) => {
    if (url.includes('/questions/search?seller_id=111')) return json({ total: 1, questions: [{ id: 7001, text: '¿Viene con pistola?', item_id: 'MLA1', status: 'UNANSWERED', date_created: '2026-12-04T09:00:00Z' }] });
    if (url.includes('/questions/search')) return json({ total: 0, questions: [] });
    return json({}, 404);
  };
  const first = await mlQuestionsAdmin({ body: { op: 'list' } }, ENV, http, { authenticate: brenda, scope: comercial, store, now: () => '2026-12-04T15:00:00Z' });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.rows.map((row) => row.id), ['7001'], 'la tabla vacía no dice «todas respondidas»');
  assert.equal(store.tables.crm_system_status.find((row) => row.key === SYNC_KEY)?.last_run_at, '2026-12-04T15:00:00Z');
  let calls = 0;
  const counting = async (url) => { calls += 1; return http(url); };
  await mlQuestionsAdmin({ body: { op: 'list' } }, ENV, counting, { authenticate: brenda, scope: comercial, store, now: () => '2026-12-04T15:02:00Z' });
  assert.equal(calls, 0, 'reciente: lee solo de la tabla');
  await mlQuestionsAdmin({ body: { op: 'list' } }, ENV, counting, { authenticate: brenda, scope: comercial, store, now: () => '2026-12-04T15:20:00Z' });
  assert.ok(calls > 0, 'más de 3 min: relee');
});

test('pantalla: link a la publicación (permalink o armado con el MLA), nunca a otra página', () => {
  assert.equal(listingUrl({ permalink: 'https://articulo.mercadolibre.com.ar/MLA-1-x' }, 'MLA1'), 'https://articulo.mercadolibre.com.ar/MLA-1-x');
  assert.equal(listingUrl(undefined, 'MLA123'), 'https://articulo.mercadolibre.com.ar/MLA-123');
  assert.equal(listingUrl({ permalink: 'https://malo.com/MLA-1' }, 'MLA9'), 'https://articulo.mercadolibre.com.ar/MLA-9');
  assert.equal(listingUrl({}, ''), '');
});


test('6/12 preguntas viejas: las de más de 24 h se releen una por una; respondidas, borradas o sacadas de la publicación dejan de estar pendientes', async () => {
  const { recheckOldPending } = await import('../lib/ml-questions-sync.mjs');
  const old = (id) => ({ id, seller_id: '111', status: 'pendiente', question: 'q', asked_at: '2026-09-29T00:25:12Z' });
  const store = memoryStore({ pending: [old('13666448096'), old('13666448097'), old('13666448098'), old('13666448099'), { ...old('13666448100'), asked_at: '2026-12-04T10:00:00Z' }] });
  const asked = [];
  const http = async (url) => {
    asked.push(url);
    const id = url.match(/questions\/(\d+)/)[1];
    if (id === '13666448096') return json({ id, text: 'q', status: 'ANSWERED', answer: { text: 'Sí, rinde.', date_created: '2026-10-01T00:00:00Z' } });
    if (id === '13666448097') return json({}, 404);
    if (id === '13666448098') return json({ id, text: 'q', status: 'UNANSWERED', deleted_from_listing: true });
    return json({ id, text: 'q', status: 'UNANSWERED' });
  };
  const result = await recheckOldPending({ seller_id: '111' }, 'tok', { http, store, now: () => '2026-12-04T15:00:00Z' });
  assert.equal(result.checked, 4, 'la de hace 5 h no se relee');
  assert.equal(result.closed, 3);
  const byId = Object.fromEntries(store.tables.ml_questions_pending.map((row) => [row.id, row.status]));
  assert.deepEqual(byId, { 13666448096: 'respondida', 13666448097: 'cerrada', 13666448098: 'cerrada', 13666448099: 'pendiente', 13666448100: 'pendiente' });
  assert.ok(asked.every((url) => url.includes('api_version=4')));
});

test('6/12 pendingRow: sacada de la publicación o retenida = cerrada; aviso de solo lectura con los pasos', async () => {
  const { pendingRow, readOnlyNotice, isVeryOld } = await import('../src/ml-question-rules.mjs');
  assert.equal(pendingRow({ id: 1, text: 'x', status: 'UNANSWERED' }, '1').status, 'pendiente');
  assert.equal(pendingRow({ id: 1, text: 'x', status: 'UNANSWERED', deleted_from_listing: true }, '1').status, 'cerrada');
  assert.equal(pendingRow({ id: 1, text: 'x', status: 'UNANSWERED', hold: true }, '1').status, 'cerrada');
  assert.equal(readOnlyNotice({ 1: { answer: true } }), null);
  const all = readOnlyNotice({ 1: { answer: false }, 2: { answer: false } }, { 1: 'POLIPLAST SRL' });
  assert.equal(all.all, true);
  assert.match(all.steps.join(' '), /Comunicación pre y post venta/);
  assert.match(all.steps.join(' '), /reconectá/);
  assert.equal(readOnlyNotice({ 1: { answer: false }, 2: { answer: true } }, { 1: 'POLIPLAST SRL' }).accounts[0], 'POLIPLAST SRL');
  assert.ok(isVeryOld('2026-09-29T00:00:00Z', Date.parse('2026-12-06T00:00:00Z')));
  assert.ok(!isVeryOld('2026-12-01T00:00:00Z', Date.parse('2026-12-06T00:00:00Z')));
});

test('«Ya está respondida»: la saca de la lista para todos y la sincronización no la vuelve a traer', async () => {
  const store = memoryStore({ accounts: ACCOUNTS, pending: [{ id: '13666448096', seller_id: '111', item_id: 'MLA1', question: 'Después que se lija…', asked_at: '2026-09-29T00:25:12Z', status: 'pendiente' }] });
  const http = async () => { throw new Error('no debería llamar a Mercado Libre'); };
  const bad = await mlQuestionsAdmin({ body: { op: 'dismiss', questionId: 'x' } }, ENV, http, { authenticate: brenda, scope: comercial, store });
  assert.equal(bad.status, 400);
  const done = await mlQuestionsAdmin({ body: { op: 'dismiss', questionId: '13666448096' } }, ENV, http, { authenticate: brenda, scope: comercial, store, now: () => '2026-12-07T12:00:00Z' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const row = store.tables.ml_questions_pending[0];
  assert.equal(row.status, 'cerrada');
  assert.equal(row.answered_via, 'a-mano');
  assert.equal(row.answered_by_email, 'brenda@grupopoliplast.com.ar');
  // Mercado Libre la sigue dando como UNANSWERED: no vuelve a pendiente.
  const ml = async () => json({ total: 1, questions: [{ id: 13666448096, text: 'Después que se lija…', item_id: 'MLA1', status: 'UNANSWERED' }] });
  const result = await syncPendingQuestions({ seller_id: '111' }, 'tok', { http: ml, store, now: () => '2026-12-07T13:00:00Z', recheckMax: 0 });
  assert.equal(result.pending, 0);
  assert.equal(store.tables.ml_questions_pending[0].status, 'cerrada');
  assert.equal(await saveQuestionState({ id: 13666448096, text: 'Después que se lija…', status: 'UNANSWERED' }, '111', store), 'cerrada');
  assert.equal(store.tables.ml_questions_pending[0].status, 'cerrada');
});
