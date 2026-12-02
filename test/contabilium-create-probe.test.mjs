import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probeCreate, verdict, typeShape, CREATE_PATHS } from '../lib/contabilium-create-probe.mjs';

test('la prueba de crear comprobantes nunca hace POST y no guarda valores', async () => {
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push([options.method || 'GET', url]);
    if ((options.method || 'GET') === 'POST') throw new Error('no debería hacer POST');
    if (url.includes('/api/comprobantes/crear')) return { ok: false, status: 405, headers: { get: () => 'POST' }, text: async () => '' };
    if (url.includes('/api/comprobantes/search')) return { ok: true, status: 200, json: async () => ({ Items: [{ Id: 9, RazonSocial: 'CLIENTE REAL SA', ImporteTotal: 1500 }] }) };
    if (url.endsWith('/api/comprobantes/9')) return { ok: true, status: 200, json: async () => ({ Id: 9, Cuit: '30715764845', Items: [{ Codigo: 'X', Cantidad: 2 }] }) };
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => 'Not found' };
  };
  const saved = [];
  const result = await probeCreate({ company: { key: 'POLIPLAST' }, credentials: { id: 'a', secret: 'b' }, token: async () => 'tok', http, store: { upsert: async (table, rows) => saved.push(rows) }, now: () => Date.parse('2026-12-01T12:00:00Z') });
  assert.ok(calls.every(([method]) => method === 'GET' || method === 'OPTIONS'));
  assert.equal(result.routes.length, CREATE_PATHS.length);
  assert.equal(result.routes.find((row) => row.path === '/api/comprobantes/crear').verdict, 'existe (espera POST)');
  assert.equal(result.routes.find((row) => row.path === '/api/remitos/crear').verdict, 'no existe');
  const json = JSON.stringify(saved);
  assert.ok(!json.includes('CLIENTE REAL') && !json.includes('30715764845') && !json.includes('1500'));
  assert.deepEqual(result.template.shape, { Id: 'number', Cuit: 'string', Items: [{ Codigo: 'string', Cantidad: 'number' }] });
});

test('veredictos', () => {
  assert.equal(verdict({ status: 401 }, { status: 401 }), 'sin permiso');
  assert.equal(verdict({ status: 400 }, { status: 405, allow: 'GET,PUT,DELETE' }), 'no existe (lo toma como /{id})');
  assert.equal(verdict({ status: 405 }, { status: 405, allow: 'POST' }), 'existe (espera POST)');
  assert.equal(verdict({ status: 200 }, { status: 200 }), 'responde');
  assert.equal(verdict({ status: 500 }, { status: 0 }), 'no se sabe');
  assert.deepEqual(typeShape({ a: null, b: [] }), { a: 'null', b: [] });
});
