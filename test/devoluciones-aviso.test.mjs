import test from 'node:test';
import assert from 'node:assert/strict';
import { avisarDevoluciones, avisoDevoluciones, pendientesDeAviso, DEV_KEY } from '../lib/devoluciones-aviso.mjs';
import { __setCalendarForTests, fixedCalendar } from '../lib/working-day.mjs';

// 5/12: estas pruebas son de días hábiles (los días no hábiles se prueban en test/working-day.test.mjs).
__setCalendarForTests(fixedCalendar());

const DEV = { id: 'd1', resultado: 'revisar', resuelto_at: null, prueba: false, activo: true, etiqueta: '45001', cuenta: 'POLIPLAST SRL', comprador: 'JUAN_X', motivo: 'Llegó dañado', transportista: 'Correo Argentino', lineas: [{ sku: 'RE-608-1', descripcion: 'Resina 1 kg', esperado: 2, recibido: 1, estado: 'roto', nota: 'tapa rota' }], nota: 'falta una', por: 'Marcos', deposito: 'Villa Domínico', creado: '2026-11-30T13:00:00Z', fotos: ['a.jpg'] };
const env = { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' };

test('solo avisa las «revisar» sin resolver, no de prueba y no avisadas antes', () => {
  const rows = [DEV, { ...DEV, id: 'd2', resultado: 'ok' }, { ...DEV, id: 'd3', resuelto_at: 'x' }, { ...DEV, id: 'd4', prueba: true }, { ...DEV, id: 'd5' }];
  assert.deepEqual(pendientesDeAviso(rows, ['d5']).map((row) => row.id), ['d1']);
});

test('el mail trae cuenta, etiqueta, motivo, productos y dónde verla', () => {
  const { subject, body } = avisoDevoluciones([DEV]);
  assert.match(subject, /POLIPLAST SRL/);
  assert.match(body, /etiqueta 45001/);
  assert.match(body, /Motivo: Llegó dañado/);
  assert.match(body, /RE-608-1 · Resina 1 kg — esperado 2, recibido 1 — roto \(tapa rota\)/);
  assert.match(body, /Logística → Etiquetas → Devoluciones/);
  assert.match(avisoDevoluciones([DEV, { ...DEV, id: 'd9' }]).subject, /^2 devoluciones/);
});

test('manda un mail a Yuliani y Brenda y no repite la misma devolución', async () => {
  const sent = [];
  const saved = [];
  let state = null;
  const store = {
    select: async (path) => (path.startsWith('gmail_accounts') ? [{ refresh_token: 'r' }] : state ? [{ detail: state }] : []),
    upsert: async (table, rows) => { saved.push([table, rows[0].key]); state = rows[0].detail; },
  };
  const http = async (url, init) => {
    if (url.includes('etq_devoluciones')) return { ok: true, json: async () => [DEV] };
    if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 'a' }) };
    sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8'));
    return { ok: true, json: async () => ({ id: 'm' }) };
  };
  const first = await avisarDevoluciones(store, env, http);
  assert.equal(first.nuevas, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /To: yuliani@grupopoliplast\.com\.ar,brenda@grupopoliplast\.com\.ar/);
  assert.deepEqual(saved[0], ['crm_system_status', DEV_KEY]);
  const second = await avisarDevoluciones(store, env, http);
  assert.equal(second.nuevas, 0);
  assert.equal(sent.length, 1);
});
