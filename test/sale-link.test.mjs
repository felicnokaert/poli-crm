import test from 'node:test';
import assert from 'node:assert/strict';
import { docKey, saleDocKey, linkSales, pendingSales, linkCounts, sameClient, unifiedRows, findAppClient, suggestionPlan, compTotals } from '../src/sale-link.mjs';
import { normalizedSale, saleDocumentKey } from '../src/sales-model.mjs';
import { parseInvoiceText } from '../src/invoice-parser.mjs';

const sale = (over = {}) => ({ id: 's1', date: '2026-12-07', unit: 'Poliplast', documentType: 'Factura', pointOfSale: '0006', documentNumber: '01802', customer: 'LUCAS MAINERO', netAmount: 180, currency: 'USD', ...over });
const comp = (over = {}) => ({ company: 'POLIPLAST', id: '100', tipo: 'COT', numero: '0006-00001802', fecha: '2026-12-07', cliente: 'LUCAS MAINERO', neto: 198.9, total: 198.9, moneda: '12756', tc: '1450', ...over });

test('docKey arma el número como Contabilium', () => {
  assert.equal(docKey('6', '1802'), '0006-00001802');
  assert.equal(docKey('0003', '00001880'), '0003-00001880');
  assert.equal(docKey('', '123'), '');
  assert.equal(docKey('0006', '0'), '');
  assert.equal(saleDocKey(sale()), '0006-00001802');
  assert.equal(saleDocKey(sale({ documentKey: '0006-00123456', documentNumber: '23456' })), '0006-00123456');
});

test('mismo número en una FCA de 2022 y una COT de 2026: gana la de la fecha', () => {
  const links = linkSales([sale()], [comp({ id: '1', tipo: 'FCA', fecha: '2022-07-12', cliente: 'OTRO' }), comp()], { today: '2026-12-11' });
  const link = links.get('s1');
  assert.equal(link.state, 'vinculada');
  assert.equal(link.comp.id, '100');
});

test('dos con el mismo número y fecha: el del mismo cliente; si no, para confirmar', () => {
  const a = comp({ id: '1', company: 'POLIPLAST' });
  const b = comp({ id: '2', company: 'FOAMFACTORY', cliente: 'OTRA SA' });
  assert.equal(linkSales([sale()], [a, b]).get('s1').comp.id, '1');
  const c = comp({ id: '3', company: 'COMARG' });
  assert.equal(linkSales([sale()], [a, c]).get('s1').state, 'sugerida');
});

test('sin número: mismo cliente, fecha cercana e importe parecido se sugiere (nunca sola)', () => {
  const links = linkSales([sale({ documentNumber: '01791' })], [comp({ numero: '0006-00001799', fecha: '2026-12-09' })], { today: '2026-12-11' });
  assert.equal(links.get('s1').state, 'sugerida');
  assert.equal(links.get('s1').candidates.length, 1);
});

test('sin nada: esperando 10 días y después revisar', () => {
  assert.equal(linkSales([sale()], [], { today: '2026-12-11' }).get('s1').state, 'esperando');
  assert.equal(linkSales([sale({ date: '2026-11-12' })], [], { today: '2026-12-11' }).get('s1').state, 'revisar');
});

test('las notas de crédito y los borradores no vinculan', () => {
  assert.equal(linkSales([sale()], [comp({ tipo: 'NCA' })], { today: '2026-12-08' }).get('s1').state, 'esperando');
  assert.equal(linkSales([sale()], [comp({ numero: '0006-00000000' })], { today: '2026-12-08' }).get('s1').state, 'esperando');
});

test('confirmada a mano y rechazada', () => {
  const confirmed = linkSales([sale({ ctbLink: { company: 'POLIPLAST', id: '9', numero: '0006-00009999' } })], [comp()]);
  assert.equal(confirmed.get('s1').state, 'vinculada');
  assert.equal(confirmed.get('s1').comp.id, '9');
  const rejected = linkSales([sale({ ctbRejected: ['POLIPLAST:100'] })], [comp()], { today: '2026-12-08' });
  assert.equal(rejected.get('s1').state, 'esperando');
});

test('las vinculadas dejan de contar aparte', () => {
  const sales = [sale(), sale({ id: 's2', documentNumber: '01900' })];
  const links = linkSales(sales, [comp()], { today: '2026-12-08' });
  assert.deepEqual(pendingSales(sales, links).map((s) => s.id), ['s2']);
  assert.equal(pendingSales(sales, null).length, 2);
  assert.deepEqual(linkCounts(sales, links), { todas: 2, vinculada: 1, sugerida: 0, esperando: 1, revisar: 0 });
});

test('mismo cliente con nombre de fantasía o forma societaria', () => {
  assert.ok(sameClient({ customer: 'Polymach (MARCELO ENRIQUE GARCIA)' }, { cliente: 'MARCELO ENRIQUE GARCIA' }));
  assert.ok(sameClient({ customer: 'SALTAPOR S.R.L.' }, { cliente: 'SALTAPOR  S.R.L.' }));
  assert.ok(!sameClient({ customer: 'LUCAS MAINERO' }, { cliente: 'MAQUIEIRA FUMIGACIONES' }));
  assert.ok(sameClient({ customer: 'X', customerCuit: '20-12345678-9' }, { cliente: 'Y', cuit: '20123456789' }));
});

test('lista unificada: Contabilium + cargadas a mano pendientes, sin duplicar', () => {
  const sales = [sale(), sale({ id: 's2', documentNumber: '01900', date: '2026-12-09' })];
  const comps = [comp()];
  const links = linkSales(sales, comps, { today: '2026-12-10' });
  const rows = unifiedRows({ comps, sales, links, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, 'manual');
  assert.equal(rows[1].state, 'vinculada');
  assert.equal(rows[1].sale.id, 's1');
});

test('ficha del cliente: por ficha de Contabilium, CUIT o nombre', () => {
  const clients = [{ id: 'a', name: 'Lucas Mainero' }, { id: 'b', cuit: '20-12345678-9' }, { id: 'c', contabilium: { fichas: ['POLIPLAST:55'] } }];
  assert.equal(findAppClient(clients, { company: 'POLIPLAST', clienteId: '55' }).id, 'c');
  assert.equal(findAppClient(clients, { cuit: '20123456789' }).id, 'b');
  assert.equal(findAppClient(clients, { name: 'MAINERO LUCAS' }).id, 'a');
});

test('plan de sugerencias y totales', () => {
  const links = linkSales([sale({ documentNumber: '01791' })], [], { today: '2026-12-11' });
  const plan = suggestionPlan([sale({ documentNumber: '01791' })], links);
  assert.equal(plan[0].word, 'mainero');
  assert.equal(plan[0].from, '2026-11-30');
  const totals = compTotals(comp());
  assert.equal(totals.currency, 'USD');
  assert.equal(totals.netoUsd, 198.9);
});

test('la venta guarda la clave completa y el CUIT', () => {
  const saved = normalizedSale({ ...sale({ documentKey: '0006-00011725', documentNumber: '11725', customerCuit: '20-12345678-9' }) });
  assert.equal(saved.documentKey, '0006-00011725');
  assert.equal(saved.customerCuit, '20123456789');
  // Una COT pierde el punto de venta en la venta, pero no en la clave.
  const cot = normalizedSale(sale({ documentType: 'COT', pointOfSale: '0006', documentNumber: '1802' }));
  assert.equal(cot.pointOfSale, '');
  assert.equal(cot.documentKey, '0006-00001802');
  // Si se edita el número, la clave se recalcula.
  assert.equal(saleDocumentKey({ pointOfSale: '0006', documentNumber: '11726', documentKey: '0006-00011725' }), '0006-00011726');
});

test('el PDF trae número completo y CUIT del cliente', () => {
  const text = 'CUIT: 30-71576484-5\nFACTURA\nNº: 0006-00011725\nFecha: 10/12/2026\nRazón social: ALEJANDRO JOSE FERRERO\nCUIT: 20-12345678-9\n2 RE-608 Resina 100,00 21 % 200,00\nImporte Neto Gravado: U$S 200,00';
  const parsed = parseInvoiceText(text, { '0006': 'Poliplast' });
  assert.equal(parsed.documentKey, '0006-00011725');
  assert.equal(parsed.customerCuit, '20123456789');
  assert.equal(parsed.documentNumber, '11725');
});
