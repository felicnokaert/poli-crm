// 6/12 (pedidos de Felipe): número de preguntas en el menú, firma «Saludos, <empresa>», mensaje claro cuando ML no deja
// responder (qué cuenta y qué paso), «Esta respuesta está mal: no usarla» y el % limpio de ML sin la experiencia de
// compra que Mercado Libre calcula por la categoría.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { answerPermissionMessage, badgeText, questionBadgeCount, scopeAbilities, signatureName, withSignature, BLOCKED_ANSWERS_KEY } from '../src/ml-question-rules.mjs';
import { answerKey, repeatedAnswer, withoutBlocked } from '../src/ml-question-suggest.mjs';
import { mlAnswerError, mlQuestionsAdmin } from '../lib/ml-questions.mjs';
import { scopeInfo } from '../lib/mercadolibre.mjs';
import { mlEntries, pxFromCategory } from '../src/improvement-center.mjs';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

// Los permisos tal como los guarda hoy (6/12) la base para las 6 cuentas: «write» genérico, pero las áreas en solo lectura.
const REAL_SCOPES = ['offline_access', 'read', 'urn:global:admin:info:/read-write', 'urn:ml:all:comunication:/read-only', 'urn:ml:all:publish-sync:/read-only', 'urn:ml:mktp:ads:/read-only', 'urn:ml:mktp:comunication:/read-only', 'urn:ml:mktp:orders-shipments:/read-only', 'urn:ml:mktp:publish-sync:/read-only', 'write'];

test('permisos: «write» no alcanza; responder y publicar dependen de cada área', () => {
  assert.deepEqual(scopeAbilities(REAL_SCOPES), { answer: false, publish: false });
  assert.deepEqual(scopeAbilities([...REAL_SCOPES, 'urn:ml:mktp:comunication:/read-write']), { answer: true, publish: false });
  assert.deepEqual(scopeAbilities('offline_access read write'), { answer: null, publish: null });
  const info = scopeInfo(REAL_SCOPES.join(' '));
  assert.equal(info.write, true);
  assert.equal(info.answer, false, 'el token tiene «write» pero no puede responder');
});

test('mensaje de error: dice qué cuenta, por qué y el paso concreto', () => {
  const text = answerPermissionMessage('PURMAC', scopeAbilities(REAL_SCOPES));
  assert.match(text, /cuenta PURMAC/);
  assert.match(text, /«Comunicación pre y post venta» solo en lectura/);
  assert.match(text, /developers\.mercadolibre\.com\.ar/);
  assert.match(text, /Configuración → Datos → Mercado Libre/);
  assert.match(mlAnswerError(403, {}, { nickname: 'COMARG', abilities: { answer: false } }), /cuenta COMARG/);
  assert.match(mlAnswerError(401, {}, { nickname: 'COMARG' }), /cuenta COMARG/);
  assert.match(mlAnswerError(400, { message: 'forbidden_words' }), /datos de contacto/, 'los otros errores no cambian');
});

test('servidor: si ML niega la respuesta, dice la cuenta y deja anotado el paso que falló (sin token)', async () => {
  const crm = [{ key: 'ml-scope:333', detail: { scopes: REAL_SCOPES } }];
  const store = {
    async select(path) {
      if (path.startsWith('ml_accounts')) return [{ seller_id: '333', nickname: 'PURMAC', access_token: 'tok-333', expires_at: '2099-01-01T00:00:00Z' }];
      if (path.startsWith('ml_questions_pending')) return [{ seller_id: '333' }];
      if (path.startsWith('crm_system_status')) {
        const key = path.match(/key=eq\.([\w:-]+)/)?.[1];
        return key ? crm.filter((row) => row.key === key) : crm.filter((row) => row.key.startsWith('ml-scope:'));
      }
      return [];
    },
    async upsert(table, rows) { if (table === 'crm_system_status') for (const row of rows) { const index = crm.findIndex((old) => old.key === row.key); if (index >= 0) crm[index] = row; else crm.push(row); } },
    async patch() {},
  };
  const http = async (url, init = {}) => (init.method === 'POST' ? json({ message: 'forbidden' }, 403) : json({ id: 5, seller_id: 333, status: 'UNANSWERED', item_id: 'MLA9' }));
  const result = await mlQuestionsAdmin({ body: { op: 'answer', questionId: '12345', text: 'Hola! Sí, sirve.' } }, { ML_CLIENT_ID: 'a', ML_CLIENT_SECRET: 'b' }, http, {
    authenticate: async () => ({ id: 'u', email: 'brenda@grupopoliplast.com.ar' }),
    scope: async () => ({ admin: true }), store, now: () => '2026-12-06T10:00:00Z',
  });
  assert.equal(result.status, 502);
  assert.match(result.body.error, /cuenta PURMAC.*solo en lectura/);
  assert.equal(result.body.step, 'mandar la respuesta');
  const log = crm.find((row) => row.key === 'ml-answers-errors').detail.log[0];
  assert.equal(log.seller, 'PURMAC');
  assert.equal(log.status, 403);
  assert.equal(log.answerScope, false);
  assert.ok(!JSON.stringify(log).includes('tok-333'), 'nunca el token');
});

test('firma: termina con «Saludos, <empresa de la cuenta>», sin duplicar y sin el apodo de otro comprador', () => {
  assert.equal(signatureName('POLIPLAST SRL'), 'Grupo Poliplast');
  assert.equal(signatureName('FOAMFACTORY'), 'Foam Factory');
  assert.equal(signatureName('PURMAC'), 'Purmac');
  assert.equal(signatureName('CUENTA NUEVA'), 'Cuenta Nueva');
  assert.equal(withSignature('Sí, rinde 1 kg/m² a 1 mm.', 'POLIPLAST SRL'), 'Sí, rinde 1 kg/m² a 1 mm. Saludos, Grupo Poliplast');
  assert.equal(withSignature('Sí, rinde 1 kg/m² a 1 mm', 'FOAMFACTORY'), 'Sí, rinde 1 kg/m² a 1 mm. Saludos, Foam Factory');
  // Firma vieja de Brenda (otra cuenta) → se cambia por la de esta cuenta.
  assert.equal(withSignature('Hola BLACKMIX Sí o sí hay que lijar antes de aplicar. Saludos Brenda de Grupo Poliplast', 'FOAMFACTORY'), 'Hola! Sí o sí hay que lijar antes de aplicar. Saludos, Foam Factory');
  assert.equal(withSignature('Hola ESGA3225222 Es recomendable colocar masilla antes de la pintura final de Grupo Poliplast', 'POLIPLAST SRL'), 'Hola! Es recomendable colocar masilla antes de la pintura final. Saludos, Grupo Poliplast');
  assert.equal(withSignature('La demora es de 72 hs. Saludos, de Foam Factory', 'FOAMFACTORY'), 'La demora es de 72 hs. Saludos, Foam Factory');
  // Ya firmada: no se duplica.
  const once = withSignature('Sí, sirve. Saludos, Purmac', 'PURMAC');
  assert.equal(once, 'Sí, sirve. Saludos, Purmac');
  assert.equal(withSignature(once, 'PURMAC'), once);
  // «Hola, ¿cómo estás?» o un nombre común no se tocan.
  assert.match(withSignature('Hola, sí tenemos stock.', 'COMARG'), /^Hola, sí tenemos stock\. Saludos, Comarg$/);
  assert.equal(withSignature('', 'COMARG'), '');
});

test('«Esta respuesta está mal»: la bloqueada no se sugiere más (ni como repetida)', () => {
  const wrong = 'Se pinta directamente sobre la fibra lijada, no hace falta resina.';
  const rows = [1, 2, 3].map((n) => ({ question: '¿Hay que poner resina después de lijar la fibra?', answer: `Hola USER${n}0000 ${wrong}`, answered_at: `2026-11-0${n}` }));
  assert.ok(repeatedAnswer('¿Después de lijar la fibra hay que poner resina?', { sameItem: rows }), 'sin bloquear, se sugeriría');
  const blocked = new Set([answerKey(wrong)]);
  assert.equal(answerKey(rows[0].answer), answerKey(wrong), 'el apodo del comprador no cambia la clave');
  assert.equal(withoutBlocked(rows, blocked).length, 0);
  assert.equal(repeatedAnswer('¿Después de lijar la fibra hay que poner resina?', { sameItem: rows, blocked }), null);
  assert.equal(withoutBlocked(rows, null).length, 3, 'sin bloqueadas, igual');
  assert.equal(BLOCKED_ANSWERS_KEY, 'ml-answers-blocked');
});

test('servidor: «block-answer» guarda la respuesta bloqueada para todos y «list» la devuelve', async () => {
  const crm = [];
  const store = {
    async select(path) {
      if (path.startsWith('ml_accounts')) return [];
      if (path.startsWith('crm_system_status')) { const key = path.match(/key=eq\.([\w:-]+)/)?.[1]; return key ? crm.filter((row) => row.key === key) : []; }
      return [];
    },
    async upsert(table, rows) { for (const row of rows) { const index = crm.findIndex((old) => old.key === row.key); if (index >= 0) crm[index] = row; else crm.push(row); } },
    async patch() {},
  };
  const options = { authenticate: async () => ({ id: 'u', email: 'brenda@grupopoliplast.com.ar' }), scope: async () => ({ admin: true }), store, now: () => '2026-12-06T10:00:00Z' };
  const env = { ML_CLIENT_ID: 'a', ML_CLIENT_SECRET: 'b' };
  const text = 'Se pinta directamente sobre la fibra lijada, no hace falta resina.';
  const first = await mlQuestionsAdmin({ body: { op: 'block-answer', text, itemId: 'MLA1', source: 'repetida' } }, env, async () => json({}), options);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.blocked, [answerKey(text)]);
  await mlQuestionsAdmin({ body: { op: 'block-answer', text: `${text} ` } }, env, async () => json({}), options);
  assert.equal(crm.find((row) => row.key === BLOCKED_ANSWERS_KEY).detail.entries.length, 1, 'no se repite');
  assert.equal((await mlQuestionsAdmin({ body: { op: 'block-answer', text: 'ok' } }, env, async () => json({}), options)).status, 400);
  const listed = await mlQuestionsAdmin({ body: { op: 'list' } }, env, async () => json({ questions: [] }), options);
  assert.deepEqual(listed.body.blocked, [answerKey(text)]);
});

test('menú: Mercado Libre muestra cuántas preguntas hay sin responder; con 0 no muestra nada', async () => {
  assert.equal(questionBadgeCount([{ id: '1', status: 'pendiente' }, { id: '2' }, { id: '3', status: 'respondida' }, null]), 2);
  assert.equal(badgeText(7), '7');
  assert.equal(badgeText(100), '99+');
  const { AppSidebar } = await loadJsxModule('src/AppSidebar.jsx');
  const props = { view: 'dashboard', onSelect: () => {}, collapsedNavGroups: [], setCollapsedNavGroups: () => {}, narrowScreen: false, overdueTaskCount: 0, inboxSignalCount: 0, email: 'felipe@grupopoliplast.com.ar' };
  const withQuestions = render(React.createElement(AppSidebar, { ...props, mlQuestionCount: 4 }));
  const button = withQuestions.container.querySelector('[data-tour="nav:mercadolibre"]');
  assert.ok(button, 'está Mercado Libre en el menú');
  assert.equal(button.querySelector('.nav-badge')?.textContent, '4');
  assert.match(button.querySelector('.nav-badge').getAttribute('aria-label'), /4 preguntas de Mercado Libre sin responder/);
  cleanup();
  const none = render(React.createElement(AppSidebar, { ...props, mlQuestionCount: 0 }));
  assert.ok(!none.container.querySelector('[data-tour="nav:mercadolibre"] .nav-badge'), 'con 0 no hay circulito');
  cleanup();
});

test('% limpio de ML: la experiencia de compra calculada por la categoría se muestra pero no ensucia', () => {
  const items = [
    { id: 'A', status: 'active', clips_count: 1, pictures_count: 5, description_length: 500, available_quantity: 3 },
    { id: 'B', status: 'active', clips_count: 1, pictures_count: 5, description_length: 500, available_quantity: 3 },
  ];
  const category = 'Como no tenemos suficiente información, lo calculamos a partir de tus ventas de productos en la misma categoría.';
  const health = [{ id: 'A', quality_level: 'Profesional', px_color: 'orange', px_reason: category }, { id: 'B', quality_level: 'Profesional', px_color: 'red', px_reason: 'Recibiste reclamos en esta publicación.' }];
  assert.equal(pxFromCategory(health[0]), true);
  assert.equal(pxFromCategory(health[1]), false);
  const ml = mlEntries(items, health);
  assert.equal(ml.clean, 1, 'A (por la categoría) cuenta como limpia; B no');
  const by = Object.fromEntries(ml.entries.map((entry) => [entry.key, entry]));
  assert.equal(by['experiencia-compra'].count, 1);
  assert.equal(by['experiencia-categoria'].count, 1);
  assert.equal(by['experiencia-categoria'].clean, false, 'informativo');
});

test('pantalla: «Esta respuesta está mal: no usarla» pide confirmar y lo enseñado solo lo borra un administrador', async () => {
  const { fireEvent } = await import('@testing-library/react');
  const { SuggestionBox } = await loadJsxModule('src/MlQuestions.jsx');
  let wrong = 0;
  const deleted = [];
  const suggestion = { source: 'ia', text: 'Se pinta directamente. Saludos, Grupo Poliplast', taught: [{ id: 'k1', product: 'Resina', answer: 'Se pinta directamente', by: 'ia-entrenamiento' }] };
  const view = render(React.createElement(SuggestionBox, { suggestion, onUse: () => {}, onDiscard: () => {}, onWrong: () => { wrong += 1; }, canDeleteTaught: true, onDeleteTaught: (entry) => deleted.push(entry.id) }));
  const find = (re) => [...view.container.querySelectorAll('button')].find((button) => re.test(button.textContent));
  fireEvent.click(find(/Esta respuesta está mal/));
  assert.equal(wrong, 0, 'primero pide confirmar');
  fireEvent.click(find(/Sí, no usarla/));
  assert.equal(wrong, 1);
  assert.match(view.container.textContent, /aprendido solo, sin revisar/);
  fireEvent.click(find(/Borrar lo enseñado/));
  assert.deepEqual(deleted, ['k1']);
  cleanup();
  const staff = render(React.createElement(SuggestionBox, { suggestion, onUse: () => {}, onDiscard: () => {}, onWrong: () => {}, canDeleteTaught: false }));
  assert.ok(![...staff.container.querySelectorAll('button')].some((button) => /Borrar lo enseñado/.test(button.textContent)), 'sin ser administrador no aparece borrar');
  cleanup();
});
