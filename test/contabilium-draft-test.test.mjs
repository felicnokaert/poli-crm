import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDraftTest, draftVerdict, DRAFT_TEST_CONFIRM, DRAFT_TEST_REF } from '../lib/contabilium-draft-test.mjs';

function fakeStore(initial = null) {
  const rows = initial ? [{ detail: initial }] : [];
  return { rows, async select() { return rows; }, async upsert(_t, list) { rows.splice(0, rows.length, { detail: list[0].detail }); } };
}

function fakeHttp(created, detail, calls) {
  return async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    const json = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    if (url.includes('/conceptos/search')) return json({ Items: [{ Id: 55, Codigo: 'P1001', Nombre: 'PINCEL' }] });
    if (url.endsWith('/api/comprobantes/crear')) return json(created);
    if (/\/api\/comprobantes\/\d+$/.test(url)) return json(detail);
    throw new Error(`ruta inesperada ${url}`);
  };
}
const token = async () => 'tok';
const credentials = { id: 'a', secret: 'b' };

test('borrador: un solo POST a crear, sin emitir, y lo lee como borrador', async () => {
  const calls = [];
  const store = fakeStore();
  const result = await runDraftTest({ credentials, token, store, confirm: DRAFT_TEST_CONFIRM, http: fakeHttp(999, { Numero: '0011-00000000', Cae: null, Modo: 'Electrónica', RefExterna: DRAFT_TEST_REF }, calls), now: () => Date.parse('2026-12-03T15:00:00Z') });
  assert.equal(result.verdict.estado, 'borrador');
  const posts = calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.endsWith('/api/comprobantes/crear'));
  const body = JSON.parse(posts[0].body);
  assert.equal(body.RefExterna, DRAFT_TEST_REF);
  assert.equal(body.PuntoVenta, 112391);
  assert.equal(body.Items.length, 1);
  assert.ok(!calls.some((c) => /emitir|obtenerPdf/i.test(c.url)));
});

test('si quedó emitido, lo dice con número y CAE', () => {
  const verdict = draftVerdict({ Numero: '0011-00001900', Cae: '86495864957594' });
  assert.equal(verdict.estado, 'EMITIDO');
});

test('candado: la segunda vez no vuelve a crear', async () => {
  const calls = [];
  const store = fakeStore({ attempted: true, id: 1 });
  const result = await runDraftTest({ credentials, token, store, confirm: DRAFT_TEST_CONFIRM, http: fakeHttp(1, {}, calls) });
  assert.equal(result.alreadyDone, true);
  assert.equal(calls.length, 0);
});

test('sin la frase exacta no hace nada', async () => {
  const calls = [];
  const result = await runDraftTest({ credentials, token, store: fakeStore(), confirm: 'si', http: fakeHttp(1, {}, calls) });
  assert.ok(result.error);
  assert.equal(calls.length, 0);
});
