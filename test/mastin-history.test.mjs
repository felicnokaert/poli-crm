import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, familyOf, findDips, isBonus, isPromo, productStatus, promoStop, monthCompare } from '../src/mastin-history.mjs';
import { GERENCIA_TABS } from '../src/gerencia-tabs.mjs';

test('familias por código de Contabilium', () => {
  assert.equal(familyOf('ISOPMTAM'), 'iso-pm');
  assert.equal(familyOf('IF-1517'), 'iso-flex');
  assert.equal(familyOf('ISO1500'), 'iso-flex');
  assert.equal(familyOf('ISO9999'), 'iso-otro');
  assert.equal(familyOf('PF-426'), 'visco');
  assert.equal(familyOf('SP-618'), 'spray');
  assert.equal(familyOf('770IR'), 'inyeccion');
  assert.equal(familyOf('608T'), 'acustico');
  assert.equal(familyOf('PP560'), 'piel');
  assert.equal(familyOf('000106-POLIOL-BLOQUE'), 'bloque');
  assert.equal(familyOf('RS2780'), 'spray');
  assert.equal(familyOf('MC4035B'), 'poliurea');
  assert.equal(familyOf('MC4035A'), 'poliurea');
  assert.equal(familyOf(null, 'POLI-PLUS 650 SP'), 'spray');
  assert.equal(familyOf(null, 'KILOS APLICADOS DE POLIURETANO'), '');
  assert.equal(familyOf(null, 'KIT 47 KG VO710'), '');
  assert.equal(familyOf(null, 'VISCOPLAST'), 'visco');
  assert.equal(familyOf('IMPINTERNO'), '');
  assert.equal(familyOf('KT-618-47'), '');
});

test('COT y NCT son la cuenta promo; un tambor con importe 0 es bonificado', () => {
  assert.ok(isPromo('COT') && isPromo('nct') && !isPromo('FCA'));
  assert.ok(isBonus({ cantidad: 250, neto: 0, neto_usd: 0, signo: 1 }));
  assert.ok(!isBonus({ cantidad: 250, neto: 1000, neto_usd: 4, signo: 1 }));
  assert.ok(!isBonus({ cantidad: 20, neto: 0, neto_usd: 0, signo: 1 }));
});

test('suma por año y familia, separa facturado y promo, resta notas de crédito', () => {
  const rows = [
    { fecha: '2025-09-01', tipo: 'FCA', signo: 1, codigo: 'ISOPMTAM', cantidad: 1000, neto_usd: 4500 },
    { fecha: '2025-09-02', tipo: 'COT', signo: 1, codigo: 'SP-618', cantidad: 440, neto_usd: 2200 },
    { fecha: '2025-09-03', tipo: 'NCA', signo: -1, codigo: 'ISOPMTAM', cantidad: 250, neto_usd: 1125 },
    { fecha: '2025-09-04', tipo: 'FCA', signo: 1, codigo: 'ISOPMTAM', cantidad: 250, neto: 0, neto_usd: 0 },
    { fecha: '2025-09-04', tipo: 'FCA', signo: 1, codigo: 'IMPINTERNO', cantidad: 1, neto_usd: 900 },
  ];
  const h = buildHistory(rows);
  const y = h.years[0];
  assert.equal(y.year, '2025');
  assert.equal(y.kg, 1440);
  assert.equal(y.kgCot, 440);
  assert.equal(y.fam['iso-pm'].kg, 1000);
  assert.equal(y.fam['g:iso'].kg, 1000);
  assert.equal(y.fam.spray.kgCot, 440);
  assert.equal(y.fam['g:rigido'].kg, 440);
  assert.equal(y.usd, 5575);
  assert.equal(h.bonus.sistemas, 1);
});

test('meses sin ventas se completan con cero', () => {
  const h = buildHistory([
    { fecha: '2025-01-10', tipo: 'FCA', signo: 1, codigo: 'SP-618', cantidad: 220, neto_usd: 1000 },
    { fecha: '2025-04-10', tipo: 'FCA', signo: 1, codigo: 'SP-618', cantidad: 220, neto_usd: 1000 },
  ]);
  assert.deepEqual(h.months.map((m) => m.month), ['2025-01', '2025-02', '2025-03', '2025-04']);
  assert.equal(h.months[1].kg, 0);
});

test('caídas fuertes contra los 6 meses anteriores (el mes en curso no cuenta)', () => {
  const months = ['01', '02', '03', '04', '05', '06', '07', '08'].map((m, i) => ({ month: `2025-${m}`, kg: i === 6 ? 10000 : i === 7 ? 5000 : 50000 }));
  const dips = findDips(months, '2025-08-15');
  assert.deepEqual(dips.map((d) => d.month), ['2025-07']);
});

test('detecta desde cuándo se cortó la promo', () => {
  const months = [
    { month: '2026-07', kg: 110000, kgCot: 35000 },
    { month: '2026-08', kg: 120000, kgCot: 33000 },
    { month: '2026-09', kg: 145000, kgCot: 54000 },
    { month: '2026-10', kg: 79000, kgCot: 10000 },
    { month: '2026-11', kg: 74000, kgCot: 0 },
    { month: '2026-12', kg: 35000, kgCot: 0 },
  ];
  const stop = promoStop(months);
  assert.equal(stop.lastMonth, '2026-10');
  assert.equal(stop.monthsSince, 2);
  assert.equal(promoStop(months.slice(0, 3)), null);
});

test('Gerencia → Ventas tiene la parte Histórico MAS TIN', () => {
  const ventas = GERENCIA_TABS.find((tab) => tab.id === 'ventas');
  assert.ok(ventas.parts.some((part) => part.id === 'mastin-historico' && part.needs === 'sales'));
});

test('promo por volumen: el 3 % y el 5 % salen del precio por kilo del poliol contra el de lista del mes', async () => {
  const { promoDiscounts } = await import('../src/mastin-history.mjs');
  const line = (id, price, cantidad = 220, moneda = 'USD') => ({ company: 'POLIOCHO', comprobante_id: id, fecha: '2026-10-10', tipo: 'FCA', codigo: 'SP-618', cantidad, neto: price * cantidad, moneda });
  const rows = [line('a', 4), line('b', 4), line('c', 4), line('d', 3.88, 660), line('e', 3.8, 1100), line('f', 0)];
  const [tres, cinco] = promoDiscounts(rows);
  assert.equal(tres.pct, 3);
  assert.equal(tres.sistemas, 3);
  assert.equal(tres.kg, 3 * 470);
  assert.equal(tres.facturas, 1);
  assert.equal(cinco.sistemas, 5);
  assert.equal(cinco.facturas, 1);
});

test('todo suma: también los productos de otras marcas del mismo sistema', () => {
  const h = buildHistory([
    { fecha: '2021-03-01', tipo: 'FCA', signo: 1, codigo: 'RS2780', cantidad: 220, neto_usd: 800 },
    { fecha: '2021-03-01', tipo: 'FCA', signo: 1, codigo: '608T', cantidad: 220, neto_usd: 800 },
  ], { today: '2026-12-09' });
  assert.equal(h.total.kg, 440);
  assert.equal(h.products.length, 2);
  assert.ok(h.products.every((prod) => prod.status.id === 'dejo'));
});

test('estado de cada producto', () => {
  assert.equal(productStatus({ first: '2020-01-01', last: '2026-12-01' }, '2026-12-09').id, 'vende');
  assert.equal(productStatus({ first: '2026-06-01', last: '2026-12-01' }, '2026-12-09').id, 'nuevo');
  assert.equal(productStatus({ first: '2020-01-01', last: '2026-03-01' }, '2026-12-09').id, 'quieto');
  assert.equal(productStatus({ first: '2020-01-01', last: '2024-08-01' }, '2026-12-09').id, 'dejo');
});

test('comparación mes a mes: contra el mes anterior y el mismo mes del año anterior', () => {
  const rows = [
    { fecha: '2025-10-05', tipo: 'FC', codigo: 'SP-618', cantidad: 1000 },
    { fecha: '2026-09-05', tipo: 'COT', codigo: 'SP-618', cantidad: 2000 },
    { fecha: '2026-10-05', tipo: 'FC', codigo: 'ISOPM', cantidad: 500 },
  ];
  const h = buildHistory(rows);
  const [oct] = monthCompare(h.months, { today: '2026-10-20' });
  assert.equal(oct.month, '2026-10');
  assert.equal(oct.partial, true);
  assert.deepEqual(oct.vsPrev, { kg: -1500, pct: -0.75 });
  assert.deepEqual(oct.vsLastYear, { kg: -500, pct: -0.5 });
  const [octRigido] = monthCompare(h.months, { group: 'rigido' });
  assert.equal(octRigido.kg, 0);
  assert.equal(octRigido.lastYear, 1000);
  const [octPromo] = monthCompare(h.months, { measure: 'kgCot' });
  assert.equal(octPromo.prev, 2000);
});

test('uso propio: lo facturado a una empresa del grupo suma y se separa', async () => {
  const { esInterno } = await import('../src/mastin-history.mjs');
  assert.equal(esInterno('IMPERPUR'), true);
  assert.equal(esInterno('POLIURETANO Y PLASTICO PROYECTADO S.R.L.'), true);
  assert.equal(esInterno('CARROCERIAS 02 SRL'), false);
  const h = buildHistory([
    { fecha: '2026-03-01', tipo: 'FCA', codigo: 'SP-618', cantidad: 220, neto_usd: 1000 },
    { fecha: '2026-03-02', tipo: 'FCA', codigo: 'SP-618', cantidad: 440, neto_usd: 2000, propio: true },
  ]);
  assert.equal(h.years[0].kg, 660);
  assert.equal(h.years[0].kgPropio, 440);
});
