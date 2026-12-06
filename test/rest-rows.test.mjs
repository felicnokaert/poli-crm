import test from 'node:test';
import assert from 'node:assert/strict';
import { sameKeys } from '../lib/rest-rows.mjs';
import { saveItems } from '../lib/mesa-chica.mjs';

test('sameKeys completa columnas faltantes con null', () => {
  const rows = sameKeys([{ a: 1, detalle: 'x' }, { a: 2 }, { a: 3, b: undefined }]);
  assert.deepEqual(rows, [{ a: 1, detalle: 'x', b: null }, { a: 2, detalle: null, b: null }, { a: 3, detalle: null, b: null }]);
});

test('saveItems manda un lote con las mismas columnas (propuesta + pregunta)', async () => {
  let sent;
  const store = { upsert: async (_path, rows) => { sent = rows; } };
  await saveItems(store, [{ clave: 'p', tipo: 'propuesta', detalle: 'd', para_quien: 'X' }, { clave: 'q', tipo: 'pregunta' }]);
  const keys = sent.map((row) => Object.keys(row).sort().join(','));
  assert.equal(new Set(keys).size, 1);
  assert.equal(sent[1].detalle, null);
});
