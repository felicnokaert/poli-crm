import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sellerDirectory } from '../src/seller-directory.mjs';

test('vendedores: cuenta comprobantes por número, empresas y puntos de venta; «0» va al final', () => {
  const rows = [
    { company: 'POLIPLAST', vendedor: '19719', pv: '18228' },
    { company: 'POLIPLAST', vendedor: '19719', pv: '18228' },
    { company: 'FOAMFACTORY', vendedor: '19719', pv: '112393' },
    { company: 'POLIPLAST', vendedor: '0', pv: '18228' },
    { company: 'POLIPLAST', vendedor: null, pv: '' },
    { company: 'POLIPLAST', vendedor: '34829', pv: '112391' },
  ];
  const list = sellerDirectory(rows, { 19719: 'Felipe' });
  assert.deepEqual(list.map((row) => row.id), ['19719', '34829', '0']);
  assert.equal(list[0].name, 'Felipe');
  assert.equal(list[0].count, 3);
  assert.deepEqual(list[0].points[0], { key: '18228', count: 2 });
  assert.deepEqual(list[0].companies.map((item) => item.key), ['POLIPLAST', 'FOAMFACTORY']);
  assert.equal(list[2].count, 2);
  assert.equal(list[1].name, '');
});
