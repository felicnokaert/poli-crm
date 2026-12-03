import test from 'node:test';
import assert from 'node:assert/strict';
import { entregasApiHandler } from '../lib/entregas-api.mjs';
import { mostradorFilter, paraDeposito, respuestaPatch, tablaFaltante } from '../lib/mostrador-deposito.mjs';

const KEY = 'e'.repeat(32);
const env = { ENTREGAS_API_KEY: KEY, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's' };
const CONFIG = [{ operadores: ['Braian', 'Marcos'], depositos: ['Villa Domínico', 'Mar del Plata'] }];
const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json, text: async () => JSON.stringify(json) });
const res = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, end() { return r; } }; return r; };
const NOW = () => Date.parse('2026-12-03T15:00:00Z');
const PID = '11111111-2222-3333-4444-555555555555';
const ROW = { id: PID, numero: 7, deposito: 'Mar del Plata', estado: 'pendiente', cliente: 'Taller X', vendedor_nombre: 'Ezequiel',
  lineas: [{ key: 'a', sku: 'R-11', name: 'Resina R-11', unit: 'kg', quantity: 20, gross: 7.33, net: 6.06 }, { key: 'b', sku: '1001-MEK', name: 'MEK', unit: 'lt', quantity: 1, gross: 13.28 }], historial: [] };

function fakeHttp({ row = ROW, patched = null, missing = false } = {}) {
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.includes('entregas_config')) return reply(200, CONFIG);
    if (url.includes('entregas_api_log')) return reply(201, null);
    if (url.includes('mostrador_pedidos')) {
      if (missing) return reply(404, { code: 'PGRST205', message: "Could not find the table 'public.mostrador_pedidos'" });
      if (options.method === 'PATCH') return reply(200, patched ?? [{ ...row, ...JSON.parse(options.body) }]);
      return reply(200, row ? [row] : []);
    }
    return reply(404, {});
  };
  return { http, calls };
}
const call = async (method, route, params, http) => {
  const r = res();
  const request = method === 'GET' ? { method, headers: { 'x-api-key': KEY }, query: { entregas: route, ...params } } : { method, headers: { 'x-api-key': KEY }, query: { entregas: route }, body: params };
  await entregasApiHandler(request, r, env, http, NOW);
  return r;
};

test('lista del depósito: sin precios, filtrada por depósito; sin tabla avisa «falta activar»', async () => {
  const { http, calls } = fakeHttp();
  const r = await call('GET', 'mostrador', { operador: 'Braian', deposito: 'Mar del Plata' }, http);
  assert.equal(r.code, 200);
  assert.equal(r.body.pedidos[0].cliente, 'Taller X');
  assert.equal(r.body.pedidos[0].lineas[0].gross, undefined);
  assert.match(calls.find((c) => c.url.includes('mostrador_pedidos')).url, /deposito=eq\.Mar%20del%20Plata/);
  const missing = await call('GET', 'mostrador', { operador: 'Braian', deposito: 'Mar del Plata' }, fakeHttp({ missing: true }).http);
  assert.equal(missing.code, 200);
  assert.equal(missing.body.falta_activar, true);
});

test('responder: todo ok, faltantes por renglón, otro depósito y ya respondido', async () => {
  const { http, calls } = fakeHttp();
  let r = await call('POST', 'mostrador-respuesta', { pedido: PID, kind: 'faltantes', lines: [{ key: 'a', available: 12 }], nota: 'entra el jueves', operador: 'Braian', deposito: 'Mar del Plata' }, http);
  assert.equal(r.code, 200);
  const patch = calls.find((c) => c.options.method === 'PATCH');
  assert.match(patch.url, /estado=eq\.pendiente/);
  const body = JSON.parse(patch.options.body);
  assert.equal(body.estado, 'respondido');
  assert.deepEqual(body.respuesta.lines, [{ key: 'a', available: 12 }]);
  assert.equal(body.respuesta.by, 'Braian');
  assert.equal(body.respuesta.deposito, 'Mar del Plata');
  r = await call('POST', 'mostrador-respuesta', { pedido: PID, kind: 'ok', operador: 'Marcos', deposito: 'Villa Domínico' }, fakeHttp().http);
  assert.equal(r.code, 403);
  r = await call('POST', 'mostrador-respuesta', { pedido: PID, kind: 'ok', operador: 'Braian', deposito: 'Mar del Plata' }, fakeHttp({ patched: [] }).http);
  assert.equal(r.code, 400);
  assert.match(r.body.error, /ya fue respondido/);
  r = await call('POST', 'mostrador-respuesta', { pedido: PID, kind: 'ok', operador: 'Resumen diario', deposito: 'Mar del Plata' }, fakeHttp().http);
  assert.ok([400, 403].includes(r.code));
});

test('reglas de la respuesta', () => {
  const who = { operador: 'Braian', deposito: 'Mar del Plata' };
  assert.equal(respuestaPatch(null, {}, who).status, 404);
  assert.equal(respuestaPatch({ ...ROW, estado: 'respondido' }, { kind: 'ok' }, who).status, 400);
  assert.equal(respuestaPatch(ROW, { kind: 'quizas' }, who).status, 400);
  assert.equal(respuestaPatch(ROW, { kind: 'faltantes', lines: [{ key: 'zzz', available: 1 }] }, who).status, 400);
  assert.equal(respuestaPatch(ROW, { kind: 'faltantes', lines: [{ key: 'a', available: -1 }] }, who).status, 400);
  // «Faltantes» sin nada que falte y sin nota: se pide corregir
  assert.equal(respuestaPatch(ROW, { kind: 'faltantes', lines: [{ key: 'a', available: 20 }] }, who).status, 400);
  const ok = respuestaPatch(ROW, { kind: 'ok' }, who);
  assert.equal(ok.patch.respuesta.kind, 'ok');
  assert.equal(ok.patch.historial.length, 1);
  assert.match(mostradorFilter('Mar del Plata', NOW()), /or=\(estado\.eq\.pendiente,updated_at\.gte\.2026-11-30/);
  assert.equal(paraDeposito(ROW).lineas[1].quantity, 1);
  assert.ok(tablaFaltante(new Error('base (404): {"code":"PGRST205"}')));
});
