import test from 'node:test';
import assert from 'node:assert/strict';
import { bcraAdmin, bcraRow, consultCuit, parseCheques, parseDeudas, parseHistoricas, validCuit } from '../lib/bcra.mjs';
import { bcraChip, bcraDebt, bcraHeadline, bcraTone } from '../src/bcra-view.mjs';
import { contactPatch, writeEnabled } from '../lib/contabilium-client-write.mjs';

const DEUDAS = { status: 200, results: { identificacion: 30712345678, denominacion: 'ACME SRL', periodos: [
  { periodo: '202609', entidades: [{ entidad: 'BANCO A', situacion: 1, monto: 10 }] },
  { periodo: '202610', entidades: [{ entidad: 'BANCO A', situacion: 1, monto: 120.5, diasAtrasoPago: 0 }, { entidad: 'BANCO B', situacion: 3, monto: 30, diasAtrasoPago: 95 }] },
] } };
const CHEQUES = { status: 200, results: { causales: [{ causal: 'SIN FONDOS', entidades: [{ entidad: 11, detalle: [{ nroCheque: 1, monto: 1000, fechaPago: '2026-01-01' }, { nroCheque: 2, monto: 500, fechaPago: null }] }] }] } };

test('CUIT con dígito verificador', () => {
  assert.equal(validCuit('30-71576484-5'), true); // Poliplast
  assert.equal(validCuit('30715764846'), false);
  assert.equal(validCuit('123'), false);
});

test('lee el último período, el histórico y los cheques', () => {
  const d = parseDeudas(DEUDAS);
  assert.equal(d.denominacion, 'ACME SRL');
  assert.deepEqual({ periodo: d.last.periodo, situacion: d.last.situacion_max, deuda: d.last.deuda_total, entidades: d.last.entidades }, { periodo: '202610', situacion: 3, deuda: 150.5, entidades: 2 });
  assert.equal(parseHistoricas(DEUDAS)[0].periodo, '202610');
  assert.deepEqual(parseCheques(CHEQUES), { total: 2, sinPagar: 1 });
});

test('fila: sin datos (404) es «sin deudas», no error', () => {
  const ok = bcraRow('30712345678', { deudas: { status: 200, body: DEUDAS }, historicas: { status: 200, body: DEUDAS }, cheques: { status: 200, body: CHEQUES } });
  assert.equal(ok.estado, 'ok');
  assert.equal(ok.cheques_sin_pagar, 1);
  const none = bcraRow('30712345678', { deudas: { status: 404, body: {} }, historicas: { status: 404 }, cheques: { status: 404 } });
  assert.equal(none.estado, 'sin-deudas');
  assert.equal(none.deuda_total, 0);
  const fail = bcraRow('30712345678', { deudas: { status: 0, error: 'No se pudo llegar al BCRA (ECONNREFUSED)' }, historicas: { status: 0 }, cheques: { status: 0 } });
  assert.equal(fail.estado, 'error');
  assert.match(fail.error, /No se pudo llegar/);
});

function fakeStore(initial = []) {
  const rows = new Map(initial.map((r) => [r.cuit, r]));
  return { rows, async select(path) { const cuit = /cuit=eq\.(\d+)/.exec(path)?.[1]; return rows.has(cuit) ? [rows.get(cuit)] : []; }, async upsert(_t, list) { for (const r of list) rows.set(r.cuit, r); } };
}
const fakeHttp = (calls) => async (url) => { calls.push(url); if (url.includes('Cheques')) return { status: 200, json: async () => CHEQUES }; return { status: 200, json: async () => DEUDAS }; };

test('caché de 7 días y «volver a consultar» no antes de una hora', async () => {
  const calls = [];
  const store = fakeStore();
  const now = Date.parse('2026-12-03T12:00:00Z');
  const first = await consultCuit('30712345678', store, fakeHttp(calls), { now: () => now });
  assert.equal(first.cached, false);
  assert.equal(calls.length, 3);
  assert.equal(calls[0], 'https://api.bcra.gob.ar/centraldedeudores/v1.0/Deudas/30712345678');
  const second = await consultCuit('30712345678', store, fakeHttp(calls), { now: () => now + 30 * 60000, force: true });
  assert.equal(second.cached, true);
  await consultCuit('30712345678', store, fakeHttp(calls), { now: () => now + 8 * 86400000 });
  assert.equal(calls.length, 6);
});

test('un error del BCRA no pisa un dato bueno', async () => {
  const good = { cuit: '30712345678', estado: 'ok', situacion_max: 1, consultado_at: '2026-11-01T00:00:00Z' };
  const store = fakeStore([good]);
  const result = await consultCuit('30712345678', store, async () => { throw new Error('boom'); }, { now: () => Date.parse('2026-12-03T00:00:00Z') });
  assert.equal(result.row.estado, 'ok');
  assert.match(result.error, /No se pudo llegar/);
});

test('acción: sin sesión 401, expedición 403, CUIT inválido 400', async () => {
  const env = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.equal((await bcraAdmin({ body: {} }, env, fetch, { authenticate: async () => null })).status, 401);
  assert.equal((await bcraAdmin({ body: {} }, env, fetch, { authenticate: async () => ({ id: 1, email: 'expedicion@grupopoliplast.com.ar' }) })).status, 403);
  assert.equal((await bcraAdmin({ body: { op: 'consulta', cuit: '123' } }, env, fetch, { authenticate: async () => ({ id: 1, email: 'brenda@grupopoliplast.com.ar' }) })).status, 400);
});

test('semáforo en pantalla', () => {
  assert.equal(bcraTone({ estado: 'ok', situacion_max: 1 }), 'ok');
  assert.equal(bcraTone({ estado: 'ok', situacion_max: 2 }), 'warn');
  assert.equal(bcraTone({ estado: 'ok', situacion_max: 1, cheques_sin_pagar: 1 }), 'bad');
  assert.equal(bcraTone(null), 'none');
  assert.equal(bcraHeadline({ estado: 'sin-deudas' }), 'Sin deudas informadas');
  assert.equal(bcraChip({ estado: 'ok', situacion_max: 3 }), 'BCRA 3');
  assert.match(bcraDebt({ deuda_total: 150.5 }), /150\.500/);
});

test('cargar en Contabilium: apagado por defecto y solo completa lo vacío', () => {
  assert.equal(writeEnabled({}), false);
  assert.equal(writeEnabled({ CONTABILIUM_CLIENT_WRITE: '1' }), true);
  assert.deepEqual(contactPatch({ Telefono: '', Email: 'x@y.com' }, { telefono: '1155551234', email: 'otro@y.com' }), { Telefono: '1155551234' });
  assert.deepEqual(contactPatch({ Telefono: '1', Email: '' }, { email: 'malo' }), {});
});
