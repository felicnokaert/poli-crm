import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanNightlyConfig, nightlyPick, runNightlyFixes } from '../lib/ml-fix.mjs';

const desc = 'Descripción completa del producto con todo lo que hace falta saber para comprarlo bien, rendimiento, usos, superficies, '.repeat(3);
const items = [
  { id: 'MLA1000001', seller_id: '1', status: 'active', sku: 'A-1', sold_quantity: 50, description: desc, description_length: desc.length, pictures_count: 5, picture_urls: [] },
  { id: 'MLA1000002', seller_id: '1', status: 'active', sku: 'A-1', sold_quantity: 9, description: '', description_length: 0, pictures_count: 5, picture_urls: [] },
  { id: 'MLA1000003', seller_id: '1', status: 'active', sku: 'A-1', sold_quantity: 3, description: '', description_length: 0, pictures_count: 5, picture_urls: [] },
];

test('arreglos nocturnos: apagado de fábrica y tope por noche', () => {
  const config = cleanNightlyConfig({});
  assert.equal(config.enabled, false);
  assert.equal(config.perNight, 10);
  assert.equal(cleanNightlyConfig({ perNight: 500 }).perNight, 40);
});

test('arreglos nocturnos: no repite lo que falló hace menos de 7 días', async () => {
  const now = Date.parse('2026-12-11T05:40:00Z');
  const { proposeFixes } = await import('../lib/ml-fix.mjs');
  const plan = proposeFixes(items);
  const config = cleanNightlyConfig({ enabled: true, perNight: 5, failed: { MLA1000002: '2026-12-09T05:40:00Z' } });
  assert.deepEqual(nightlyPick(plan, config, now).descriptions, ['MLA1000003']);
});

test('arreglos nocturnos: aplica y anota las fallas; sin permiso corta', async () => {
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push(`${options.method || 'GET'} ${url}`);
    if (url.includes('MLA1000003')) return { ok: false, status: 403, json: async () => ({ message: 'forbidden' }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const patched = [];
  const store = { patch: async (table, filter) => patched.push(filter) };
  const config = cleanNightlyConfig({ enabled: true });
  const { result, failed } = await runNightlyFixes({ items, config, tokenFor: async () => 'tok', http, store, now: () => Date.parse('2026-12-11T05:40:00Z') });
  assert.equal(result.descriptions, 1);
  assert.equal(result.denied, true);
  assert.ok(failed.MLA1000003);
  assert.deepEqual(patched, ['id=eq.MLA1000002']);
});
