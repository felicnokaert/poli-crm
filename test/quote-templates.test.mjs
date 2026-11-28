import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteTemplate, readTemplates, saveTemplate, templateFrom } from '../src/quote-templates.mjs';

const memory = () => { const data = {}; return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } }; };

test('plantillas: guarda sin precios, reemplaza por nombre y borra', () => {
  const storage = memory();
  const t = templateFrom(' Kit techo ', [{ id: 'v1', sku: 'A', name: 'Kit', quantity: 2, row: { gross: 9 } }, { name: 'sin id' }]);
  assert.equal(t.name, 'Kit techo');
  assert.deepEqual(t.items.map((i) => [i.id, i.quantity]), [['v1', 2]]);
  assert.ok(!('row' in t.items[0]));
  saveTemplate(t, storage);
  saveTemplate(templateFrom('kit techo', [{ id: 'v2', quantity: 1 }]), storage);
  assert.equal(readTemplates(storage).length, 1);
  assert.equal(readTemplates(storage)[0].items[0].id, 'v2');
  assert.equal(deleteTemplate(readTemplates(storage)[0].id, storage).length, 0);
  assert.deepEqual(readTemplates({ getItem: () => { throw new Error('x'); } }), []);
});

import { sharedFromRow } from '../src/quote-templates.mjs';
test('plantillas compartidas: fila de la base → plantilla', () => {
  const t = sharedFromRow({ id: 'x', name: 'Techo', items: [{ id: 'v1', quantity: 3 }], created_by_email: 'yo@x', created_at: '2026-11-28' });
  assert.equal(t.shared, true);
  assert.equal(t.items.length, 1);
  assert.equal(sharedFromRow({ items: null }).items.length, 0);
});
