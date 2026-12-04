// 02/12 · Saldos al día: releer los comprobantes con saldo (solo lectura en Contabilium) y prueba de cuenta corriente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ccProbePaths, pendingPath, probeCuentaCorriente, refreshOpenSaldos, saldoOf } from '../lib/contabilium-saldos.mjs';
import { resetDetailPath } from '../lib/contabilium-items.mjs';

const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', CONTABILIUM_POLIPLAST_CLIENT_ID: 'a', CONTABILIUM_POLIPLAST_CLIENT_SECRET: 'b' };
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => '' } });

test('saldoOf: texto de Contabilium, número, cero y sin dato', () => {
  assert.equal(saldoOf({ Saldo: '155.939,96' }), 155939.96);
  assert.equal(saldoOf({ Saldo: 441045 }), 441045);
  assert.equal(saldoOf({ Saldo: '0,00' }), 0);
  assert.equal(saldoOf({ Saldo: 0 }), 0, 'cero es un dato: quedó cobrado');
  assert.equal(saldoOf({}), null);
  assert.equal(saldoOf({ Saldo: 'x' }), null);
});

test('qué se relee: con saldo, sin borradores ni notas de crédito viejas, lo más viejo primero', () => {
  const path = pendingPath(40);
  assert.match(path, /or=\(saldo\.gt\.0\.5,saldo\.lt\.-0\.5\)/);
  assert.match(path, /numero=not\.like\.\*-00000000/);
  assert.match(path, /order=synced_at\.asc/);
});

test('releer saldos: guarda el que cambió, cuenta el cobrado y solo usa GET en Contabilium', async () => {
  resetDetailPath();
  const calls = []; const patches = [];
  const rows = [
    { company: 'POLIPLAST', id: '181643686', tipo: 'FCA', numero: '0006-00011294', saldo: 526011.2, synced_at: '2026-10-20T00:00:00Z' },
    { company: 'POLIPLAST', id: '188825109', tipo: 'FCA', numero: '0006-00011661', saldo: 155939.96, synced_at: '2026-11-28T00:00:00Z' },
  ];
  const details = { 181643686: { Id: 181643686, Saldo: '0,00' }, 188825109: { Id: 188825109, Saldo: '155.939,96' } };
  const http = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url.endsWith('/token')) return json({ access_token: 't' });
    if (url.startsWith('https://rest.contabilium.com/api/comprobantes/')) return json(details[url.replace(/\D+/g, '')]);
    if (options.method === 'PATCH') { patches.push({ url, body: JSON.parse(options.body) }); return json(null, 204); }
    return json([]);
  };
  const db = { select: async () => rows, upsert: async () => {} };
  const out = await refreshOpenSaldos(ENV, http, db, { now: () => Date.parse('2026-12-02T15:00:00Z') });
  assert.deepEqual({ leidos: out.leidos, cambiaron: out.cambiaron, cobrados: out.cobrados, sinSaldo: out.sinSaldo, errores: out.errores }, { leidos: 2, cambiaron: 1, cobrados: 1, sinSaldo: 0, errores: 0 });
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[0].body, { saldo: 0, synced_at: '2026-12-02T15:00:00.000Z' });
  assert.match(patches[0].url, /company=eq\.POLIPLAST&id=eq\.181643686/);
  const contabilium = calls.filter((call) => call.url.includes('contabilium.com') && !call.url.endsWith('/token'));
  assert.ok(contabilium.every((call) => call.method === 'GET'), 'en Contabilium solo se lee');
});

test('releer saldos: si el detalle no trae Saldo no se toca nada', async () => {
  resetDetailPath();
  let patched = 0;
  const http = async (url, options = {}) => {
    if (url.endsWith('/token')) return json({ access_token: 't' });
    if (options.method === 'PATCH') { patched += 1; return json(null, 204); }
    return json({ Id: 1, Items: [] });
  };
  const db = { select: async () => [{ company: 'POLIPLAST', id: '1', saldo: 10 }, { company: 'POLIPLAST', id: '2', saldo: 10 }], upsert: async () => {} };
  const out = await refreshOpenSaldos(ENV, http, db, {});
  assert.equal(patched, 0);
  assert.equal(out.leidos, 0);
  assert.ok(out.sinSaldo >= 1);
});

test('prueba de cuenta corriente: solo GET y guarda formas, no importes', async () => {
  const methods = new Set(); let saved = null;
  const http = async (url, options = {}) => {
    if (url.endsWith('/token')) return json({ access_token: 't' });
    methods.add(options.method || 'GET');
    return url.includes('/api/clientes/4282668') && !url.includes('uenta') ? json({ Id: 4282668, RazonSocial: 'MAS TIN', Saldo: 156219.1 }) : json({ Message: 'no' }, 404);
  };
  const db = { select: async () => [{ id: '188825109', cliente_id: '4282668' }], upsert: async (table, rows) => { saved = rows[0]; } };
  const result = await probeCuentaCorriente(ENV, http, db, {});
  assert.deepEqual([...methods], ['GET']);
  assert.equal(result.results.length, ccProbePaths('1').length + 2, '+ cobranzas de la última semana (04/12) + el detalle');
  assert.ok(result.results.some((row) => row.path.includes('cobranzas/search (última semana)')));
  const text = JSON.stringify(saved);
  assert.ok(!text.includes('MAS TIN') && !text.includes('156219') && !text.includes('4282668'), 'sin nombres, importes ni id del cliente');
  assert.equal(result.results[0].shape.Saldo, 'number');
});
