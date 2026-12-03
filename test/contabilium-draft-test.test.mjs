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

import { currencyFields, conceptAccount, findVentasAccount, draftBody, MONEDAS_POLIPLAST } from '../lib/contabilium-draft-test.mjs';

test('moneda: pesos y dólares con el dólar BNA del día', () => {
  assert.deepEqual(currencyFields('USD', 1640), { moneda: 'USD', IDMoneda: 12756, TipoDeCambio: 1640, aviso: undefined });
  assert.equal(currencyFields('ARS', 1640).IDMoneda, 12661);
  assert.equal(currencyFields('ARS', 1640).TipoDeCambio, 1640);
  assert.ok(currencyFields('USD', null).error, 'en dólares sin tipo de cambio no se manda');
  const pesos = currencyFields('ARS', null);
  assert.equal(pesos.TipoDeCambio, 1);
  assert.ok(pesos.aviso);
});

test('cuenta contable: la del producto; si no, «Ventas»', () => {
  assert.equal(conceptAccount({ IDPlanDeCuenta: '4.1.02' }), '4.1.02');
  assert.equal(conceptAccount({ IDPlanDeCuenta: '' }), '');
  assert.equal(conceptAccount({}), '');
  assert.equal(findVentasAccount({ Items: [{ Id: 7, Nombre: 'Costo de ventas' }, { Id: 9, Nombre: 'VENTAS' }] }), '9');
  assert.equal(findVentasAccount([{ Id: 1, Nombre: 'Caja' }]), '');
});

test('el cuerpo lleva IDMoneda, TipoDeCambio e IDPlanDeCuenta en el renglón', () => {
  const body = draftBody({ puntoVenta: 1, idCliente: 2, concepto: { Id: 3, Codigo: 'X', Nombre: 'X' }, precioNeto: 10, iva: 21, fecha: '2026-12-03', idMoneda: MONEDAS_POLIPLAST.USD, tipoDeCambio: 1640, cuenta: '9' });
  assert.equal(body.IDMoneda, 12756);
  assert.equal(body.TipoDeCambio, 1640);
  assert.equal(body.Items[0].IDPlanDeCuenta, '9');
  assert.ok(!('IDPlanDeCuenta' in draftBody({ puntoVenta: 1, idCliente: 2, concepto: { Id: 3 }, precioNeto: 10, iva: 21, fecha: '2026-12-03' }).Items[0]));
});

function httpWithPlan(planResponse, calls) {
  return async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    const json = (status, body) => ({ ok: status === 200, status, text: async () => JSON.stringify(body) });
    if (url.includes('/conceptos/search')) return json(200, { Items: [{ Id: 55, Codigo: 'P1001', Nombre: 'PINCEL' }] });
    if (url.includes('/planDeCuentas/')) return planResponse ? json(200, planResponse) : json(404, {});
    if (url.endsWith('/api/comprobantes/crear')) return json(200, 999);
    if (/\/api\/comprobantes\/\d+$/.test(url)) return json(200, { Numero: '0011-00000000', Cae: null, IDMoneda: 12661, TipoDeCambio: 1640 });
    throw new Error(`ruta inesperada ${url}`);
  };
}

test('prueba completa: moneda, tipo de cambio del día y cuenta «Ventas» del plan de cuentas', async () => {
  const calls = [];
  const result = await runDraftTest({ credentials, token, store: fakeStore(), confirm: DRAFT_TEST_CONFIRM, http: httpWithPlan({ Items: [{ Id: 41, Nombre: 'Ventas' }] }, calls), dollar: async () => 1640, now: () => Date.parse('2026-12-03T15:00:00Z') });
  const body = JSON.parse(calls.find((c) => c.method === 'POST').body);
  assert.equal(body.IDMoneda, 12661);
  assert.equal(body.TipoDeCambio, 1640);
  assert.equal(body.Items[0].IDPlanDeCuenta, '41');
  assert.equal(result.moneda, 'ARS');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});

test('sin plan de cuentas usa CONTABILIUM_CUENTA_VENTAS; en dólares sin dólar del día no crea nada', async () => {
  const calls = [];
  await runDraftTest({ credentials, token, store: fakeStore(), confirm: DRAFT_TEST_CONFIRM, http: httpWithPlan(null, calls), dollar: async () => 1640, cuentaVentas: '4.1.01' });
  assert.equal(JSON.parse(calls.find((c) => c.method === 'POST').body).Items[0].IDPlanDeCuenta, '4.1.01');
  const calls2 = [];
  const result = await runDraftTest({ credentials, token, store: fakeStore(), confirm: DRAFT_TEST_CONFIRM, http: httpWithPlan(null, calls2), dollar: async () => null, overrides: { moneda: 'USD' } });
  assert.ok(result.error);
  assert.equal(calls2.filter((c) => c.method === 'POST').length, 0);
});
