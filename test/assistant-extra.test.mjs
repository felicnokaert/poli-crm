import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraContext, purchaseLine, purchaseNameWords, purchaseSummary, rivalsFor } from '../src/assistant-extra.mjs';

const competitors = [
  { id: 1, name: 'Kilcom', families: ['Poliuretano'], summary: 'Sistemas PU' },
  { id: 2, name: 'Graco', families: ['PURMAC'], summary: 'Máquinas' },
  { id: 3, name: 'Cliente X', kind: 'cliente', families: ['Poliuretano'] },
];

test('competidores: por familia y con las palabras de la gente', () => {
  assert.equal(rivalsFor(competitors, 'rendimiento epoxi'), null);
  assert.deepEqual(rivalsFor(competitors, 'competidores de espuma').list.map((rival) => rival.name), ['Kilcom']);
  assert.deepEqual(rivalsFor(competitors, '¿Quién es la competencia en máquinas?').list.map((rival) => rival.name), ['Graco']);
  assert.equal(rivalsFor(competitors, 'competencia').list.length, 2);
});

test('cuándo compró un cliente: nombre, última factura, 24 meses y cotización', () => {
  assert.deepEqual(purchaseNameWords('¿Cuándo compró Lavopa?'), ['lavopa']);
  assert.deepEqual(purchaseNameWords('rinde la epoxi'), []);
  const rows = [
    { company: 'POLIPLAST', tipo: 'FCA', numero: '1', fecha: '2026-09-01', cliente: 'LAVOPA ROLANDO', total: 1000, saldo: 0 },
    { company: 'POLIPLAST', tipo: 'COT', numero: '2', fecha: '2026-10-01', cliente: 'LAVOPA ROLANDO', total: 500 },
    { company: 'POLIPLAST', tipo: 'FCA', numero: '3', fecha: '2023-01-01', cliente: 'LAVOPA ROLANDO', total: 9000, saldo: 200 },
  ];
  const [summary] = purchaseSummary(rows, { today: '2026-10-21' });
  // 30/11 (Felipe): la COT es una venta sin factura: es la última compra.
  assert.equal(summary.last.numero, '2');
  assert.equal(summary.purchases24, 2);
  assert.equal(summary.billed24, 1500);
  const line = purchaseLine(summary, { today: '2026-10-21' });
  assert.match(line, /Última compra: 01\/10\/2026 \(hace 20 días/);
  assert.doesNotMatch(line, /última cotización/);
  // 03/12: el saldo de 2023 quedó compensado (corte 01/01/2026): no es saldo pendiente.
  assert.doesNotMatch(line, /saldo pendiente/);
  const withDebt = purchaseSummary([...rows, { company: 'POLIPLAST', tipo: 'FCA', numero: '4', fecha: '2026-03-01', cliente: 'LAVOPA ROLANDO', total: 300, saldo: 300 }], { today: '2026-10-21' })[0];
  assert.match(purchaseLine(withDebt, { today: '2026-10-21' }), /saldo pendiente \$ 300/);
  assert.match(extraContext({ purchases: [summary], today: '2026-10-21' }), /LAVOPA ROLANDO \(POLIPLAST\)/);
});

test('perfil de compra: cada cuántos días compra y si ya le toca', () => {
  const rows = ['2026-01-10', '2026-03-10', '2026-05-10', '2026-07-10'].map((fecha, index) => ({ company: 'POLIPLAST', tipo: 'FCA', fecha, cliente: 'ACME', total: 1000, id: String(index) }));
  rows.push({ company: 'POLIPLAST', tipo: 'FCA', fecha: '2025-03-01', cliente: 'ACME', total: 500, id: 'x' });
  const [summary] = purchaseSummary(rows, { today: '2026-10-21' });
  assert.ok(summary.everyDays >= 59 && summary.everyDays <= 62);
  const line = purchaseLine(summary, { today: '2026-10-21' });
  assert.match(line, /suele comprar cada ~\d+ días \(ya pasaron \d+ días de cuando solía volver/);
  assert.match(line, /\+\d+ % contra los 12 anteriores/);
});
