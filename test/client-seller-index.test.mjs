import test from 'node:test';
import assert from 'node:assert/strict';
import { SIN_VENDEDOR, matchesSeller, salesBySeller, sellerFilterOptions, sellerIndex } from '../src/client-seller-index.mjs';

const ventas = [
  { company: 'POLIPLAST', cliente_id: 1, vendedor: '25011' },
  { company: 'POLIPLAST', cliente_id: 1, vendedor: '25011' },
  { company: 'POLIPLAST', cliente_id: 1, vendedor: '19719' },
  { company: 'POLIOCHO', cliente_id: 9, vendedor: '18003' }, // Nicolás factura POLIOCHO: no es vendedor
  { company: 'POLIPLAST', cliente_id: 2, vendedor: '0' },
];

test('vendedor = quien más le facturó; Nicolás, Nahuel y el 0 no cuentan', () => {
  const sales = salesBySeller(ventas);
  const index = sellerIndex([
    { id: 'a', contabilium: { fichas: ['POLIPLAST:1'] } },
    { id: 'b', contabilium: { fichas: ['POLIOCHO:9'] } },
    { id: 'c', contabilium: { fichas: ['POLIPLAST:2'] } },
    { id: 'd' },
  ], { sales });
  assert.deepEqual(index.get('a'), ['25011']);
  assert.deepEqual(index.get('b'), []);
  assert.deepEqual(index.get('c'), []);
  assert.deepEqual(index.get('d'), []);
});

test('el vendedor asignado en la ficha manda sobre la facturación', () => {
  const sales = salesBySeller(ventas);
  const manual = new Map([['cuit:20293416134', ['34829']]]);
  const index = sellerIndex([{ id: 'a', cuit: '20-29341613-4', contabilium: { fichas: ['POLIPLAST:1'] } }], { sales, manual });
  assert.deepEqual(index.get('a'), ['34829']);
  const porFicha = sellerIndex([{ id: 'x', contabilium: { fichas: ['POLIOCHO:9'] } }], { manual: new Map([['ficha:POLIOCHO:9', ['25011', '19719']]]) });
  assert.deepEqual(porFicha.get('x'), ['25011', '19719']);
});

test('opciones del filtro con su cantidad y «Sin vendedor»', () => {
  const index = new Map([['a', ['25011']], ['b', ['25011', '19719']], ['c', []]]);
  const { options, none } = sellerFilterOptions(index, { 25011: 'Brenda', 19719: 'Felipe' });
  assert.deepEqual(options.map((o) => `${o.label}:${o.count}`), ['Brenda:2', 'Felipe:1']);
  assert.equal(none, 1);
  assert.equal(matchesSeller([], SIN_VENDEDOR), true);
  assert.equal(matchesSeller(['25011'], '19719'), false);
  assert.equal(matchesSeller(['25011'], ''), true);
});
