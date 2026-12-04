import test from 'node:test';
import assert from 'node:assert/strict';

import { canalesPorRazon } from '../src/gerencia-vendedores.mjs';
test('canalesPorRazon: directa, Mercado Libre y Shopify por razón social con %', () => {
  const rows = canalesPorRazon([
    { company: 'POLIPLAST', canal: 'directo', usd: 189064 }, { company: 'POLIPLAST', canal: 'ml', usd: 58243 }, { company: 'POLIPLAST', canal: 'shopify', usd: 734 },
    { company: 'POLIOCHO', canal: 'directo', usd: 335397 }, { company: 'COMARG', canal: 'ml', usd: 4112 }, { company: 'COMARG', canal: 'directo', usd: 22 },
    { company: 'OTRA', canal: 'ml', usd: 999 },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['POLIOCHO', 'POLIPLAST', 'COMARG']);
  const poli = rows.find((r) => r.id === 'POLIPLAST');
  assert.equal(poli.total, 248041);
  assert.equal(poli.parts.find((p) => p.canal === 'ml').pct, 23.5);
  assert.deepEqual(rows.find((r) => r.id === 'POLIOCHO').parts.map((p) => p.canal), ['directo']);
});
