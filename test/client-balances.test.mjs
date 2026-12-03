// 02/12 · Saldos por cliente: las notas de crédito restan, la factura anulada no cuenta, pesos y dólares separados.
// Casos tomados de la copia real de Contabilium (MAS TIN con su nombre; el resto, anonimizado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceMatches, clientBalances, formatCuit, plural, sumBalances } from '../src/client-balances.mjs';
import { saldosResumen, reporteGeneral } from '../src/gerencia-model.mjs';

const TODAY = '2026-12-02';
const USD = '12756'; const ARS = '12661';
const masTin = (extra = {}) => ({ company: 'POLIPLAST', cliente_id: '4282668', cliente: 'MAS TIN SOCIEDAD ANONIMA', synced_at: '2026-12-02T10:00:00Z', asociado: '0', ...extra });
// Lo que hay hoy en la copia (02/12): dos facturas de USD 155.939,96, la nota de crédito que anula la primera (su saldo
// viene POSITIVO), una factura en pesos y un borrador que no cuenta.
const MAS_TIN = [
  masTin({ id: '188825109', tipo: 'FCA', numero: '0006-00011661', fecha: '2026-11-27', total: 155939.96, saldo: 155939.96, moneda: USD, tc: '1605' }),
  masTin({ id: '188778372', tipo: 'FCA', numero: '0006-00011660', fecha: '2026-11-27', total: 155939.96, saldo: 155939.96, moneda: USD, tc: '1620' }),
  masTin({ id: '188824831', tipo: 'NCA', numero: '0006-00000528', fecha: '2026-11-27', total: -155939.96, saldo: 155939.96, moneda: USD, tc: '1620', asociado: '188778372' }),
  masTin({ id: '187982672', tipo: 'FCA', numero: '0006-00011620', fecha: '2026-11-19', total: 441045, saldo: 441045, moneda: ARS, tc: '1580' }),
  masTin({ id: '175026875', tipo: 'FCA', numero: '0006-00000000', fecha: '2026-06-10', total: 441045, saldo: 441045, moneda: ARS, tc: '1510' }),
];

test('MAS TIN: la nota de crédito anula su factura y el total da lo de Contabilium (U$S 156.219,10)', () => {
  const { clients, totals } = clientBalances(MAS_TIN, { today: TODAY });
  assert.equal(clients.length, 1, 'un solo cliente, no uno por moneda');
  const [c] = clients;
  assert.equal(c.debe.USD, 155939.96, 'antes daba 311.879,92: sumaba las dos facturas y no restaba la nota de crédito');
  assert.equal(c.debe.ARS, 441045);
  assert.deepEqual(c.favor, { ARS: 0, USD: 0 });
  assert.equal(c.usdEq, 156219.1, '155.939,96 + 441.045 / 1.580, como la cuenta corriente de Contabilium');
  assert.equal(c.count, 2);
  const anulada = c.items.find((item) => item.numero === '0006-00011660');
  assert.equal(anulada.pendiente, 0);
  assert.match(anulada.notes[0], /Anulada por NCA 0006-00000528/);
  assert.ok(!c.items.some((item) => item.numero === '0006-00000000'), 'el borrador no aparece');
  assert.equal(totals.deben.USD.clientes, 1);
  assert.equal(totals.deben.ARS.clientes, 1);
  assert.equal(totals.clientesDeben, 1);
});

test('nota de crédito vieja con saldo negativo (ya aplicada, factura en 0): no cuenta', () => {
  const rows = [
    { company: 'POLIOCHO', id: '1', cliente_id: '9', cliente: 'Cliente A', tipo: 'NCA', numero: '0003-00000050', fecha: '2024-11-21', total: -5922.95, saldo: -5922.95, moneda: USD, asociado: '2' },
  ];
  const { clients, totals } = clientBalances(rows, { today: TODAY });
  assert.equal(clients.length, 0);
  assert.equal(totals.legacy, 1);
  assert.equal(totals.favor.USD.total, 0, 'antes figuraba como saldo a favor');
});

test('nota de crédito sin factura asociada: descuenta de lo más viejo de la misma moneda; lo que sobra queda a favor', () => {
  const base = { company: 'POLIPLAST', cliente_id: '7', cliente: 'Cliente B', asociado: '0' };
  const rows = [
    { ...base, id: '1', tipo: 'COT', numero: '0006-00001500', fecha: '2026-06-01', total: 1000, saldo: 1000, moneda: USD },
    { ...base, id: '2', tipo: 'COT', numero: '0006-00001600', fecha: '2026-11-20', total: 400, saldo: 400, moneda: USD },
    { ...base, id: '3', tipo: 'NCT', numero: '0006-00000200', fecha: '2026-06-29', total: -1100, saldo: 1100, moneda: USD },
    { ...base, id: '4', tipo: 'NCA', numero: '0006-00000300', fecha: '2026-05-01', total: -50000, saldo: 50000, moneda: ARS },
  ];
  const [c] = clientBalances(rows, { today: TODAY }).clients;
  assert.equal(c.debe.USD, 300, '1.400 de ventas menos 1.100 de nota de crédito');
  assert.equal(c.days, 12, 'la deuda que queda es la de noviembre: la de junio se canceló');
  assert.equal(c.cot.USD, 300);
  assert.equal(c.favor.ARS, 50000, 'el crédito en pesos NO se descuenta de la deuda en dólares');
  assert.equal(c.debe.ARS, 0);
  assert.ok(c.owes && c.hasFavor);
});

test('pagó de más (factura con saldo negativo) y cliente que queda en cero', () => {
  const rows = [
    { company: 'POLIPLAST', id: '1', cliente_id: '5', cliente: 'Cliente C', tipo: 'FCA', numero: '0006-00000100', fecha: '2026-09-26', total: 900, saldo: -12.5, moneda: USD },
    { company: 'POLIPLAST', id: '2', cliente_id: '6', cliente: 'Cliente D', tipo: 'FCA', numero: '0006-00000101', fecha: '2026-11-01', total: 200, saldo: 200, moneda: ARS },
    { company: 'POLIPLAST', id: '3', cliente_id: '6', cliente: 'Cliente D', tipo: 'NCA', numero: '0006-00000102', fecha: '2026-11-02', total: -200, saldo: 200, moneda: ARS, asociado: '2' },
  ];
  const { clients, totals } = clientBalances(rows, { today: TODAY });
  assert.deepEqual(clients.map((c) => c.cliente), ['Cliente C'], 'el que se compensó entero no aparece');
  assert.equal(clients[0].favor.USD, 12.5);
  assert.equal(totals.clientesFavor, 1);
  assert.equal(totals.clientesDeben, 0);
});

test('mismo nombre en dos empresas = dos cuentas; saldos sin releer quedan marcados', () => {
  const rows = [
    { company: 'POLIPLAST', id: '1', cliente_id: '5', cliente: 'Cliente E', tipo: 'FCA', numero: '0006-00000001', fecha: '2026-06-10', total: 441045, saldo: 441045, moneda: ARS, tc: '1460', synced_at: '2026-10-20T10:00:00Z' },
    { company: 'POLIOCHO', id: '1', cliente_id: '8', cliente: 'Cliente E', tipo: 'FCA', numero: '0003-00000001', fecha: '2026-11-30', total: 100, saldo: 100, moneda: USD, synced_at: '2026-12-01T10:00:00Z' },
  ];
  const { clients, totals } = clientBalances(rows, { today: TODAY });
  assert.equal(clients.length, 2);
  const viejo = clients.find((c) => c.company === 'POLIPLAST');
  assert.equal(viejo.stale, 1);
  assert.equal(viejo.items[0].stale, true);
  assert.equal(viejo.days, 175);
  assert.equal(totals.stale, 1);
  const sum = sumBalances(clients);
  assert.equal(sum.deben, 2);
  assert.equal(sum.enPesos, 1);
  assert.equal(sum.enDolares, 1);
  assert.equal(Math.round(sum.usdEq * 100) / 100, Math.round((441045 / 1460 + 100) * 100) / 100);
});

test('sin tipo de cambio en un comprobante en pesos: el equivalente avisa que es parcial', () => {
  const { clients } = clientBalances([{ company: 'COMARG', id: '1', cliente_id: '5', cliente: 'Cliente F', tipo: 'FCA', numero: '0002-00000001', fecha: '2026-11-10', total: 1113, saldo: 1113, moneda: '1' }], { today: TODAY });
  assert.equal(clients[0].usdEqPartial, true);
  assert.equal(clients[0].usdEq, 0);
});

test('Gerencia usa la misma cuenta: una fila por cliente y el reporte trae el desglose', () => {
  const s = saldosResumen(MAS_TIN, TODAY);
  assert.equal(s.deudores.length, 1);
  assert.equal(s.deben.USD.total, 155939.96);
  assert.equal(s.deben.USD.b30, 155939.96);
  assert.equal(s.usdEq, 156219.1);
  const csv = reporteGeneral({ cajas: [], saldos: s, today: TODAY });
  assert.match(csv, /MAS TIN SOCIEDAD ANONIMA;POLIPLAST;441045;155939,96;156219,1;2;13/);
  assert.match(csv, /FCA 0006-00011661;2026-11-27;5;USD;155939,96/);
  assert.ok(!/0006-00011660;2026/.test(csv), 'la factura anulada no figura como adeudada');
});

test('buscar por nombre o CUIT, CUIT con guiones y plurales', () => {
  const client = { cliente: 'MAS TIN SOCIEDAD ANONIMA' };
  assert.ok(balanceMatches(client, 'mas tin'));
  assert.ok(balanceMatches(client, '30-7157', '30715764845'));
  assert.ok(!balanceMatches(client, 'otro', '30715764845'));
  assert.equal(formatCuit('30715764845'), '30-71576484-5');
  assert.equal(formatCuit('123'), '123');
  assert.equal(plural(1, 'cliente', 'clientes'), '1 cliente');
  assert.equal(plural(206, 'cliente', 'clientes'), '206 clientes');
});

// 03/12 · Lo que sobra de un crédito en una moneda compensa deudas de la otra, al dólar de cada comprobante (como la
// cuenta corriente en U$S de Contabilium). Casos reales anonimizados de la copia del 03/12.
const cli = (extra = {}) => ({ company: 'FOAMFACTORY', cliente_id: '9', cliente: 'CLIENTE X', synced_at: '2026-12-03T10:00:00Z', asociado: '0', ...extra });
test('una NCT en dólares que anuló una factura vieja en pesos ya no queda como «debe $» y «a favor U$S» a la vez', () => {
  const rows = [
    cli({ id: '1', tipo: 'FCA', numero: '0008-00000035', fecha: '2026-01-29', total: 707998.83, saldo: 707998.83, moneda: '14203', tc: '106.25' }),
    cli({ id: '2', tipo: 'NCT', numero: '0001-00000002', fecha: '2026-04-24', total: -6663.52, saldo: 6663.52, moneda: '14654', tc: '225' }),
  ];
  const { clients, totals } = clientBalances(rows, { today: '2026-12-03' });
  assert.equal(clients.length, 0, '707.998,83 / 106,25 = 6.663,52: se compensan del todo');
  assert.equal(totals.deben.ARS.total, 0);
});

test('una NCT en pesos cancela facturas en dólares; lo que no alcanza sigue debiéndose', () => {
  const rows = [
    cli({ company: 'POLIPLAST', id: '1', tipo: 'FCA', numero: '0006-00005979', fecha: '2026-02-04', total: 507.6, saldo: 507.6, moneda: '12756', tc: '1013' }),
    cli({ company: 'POLIPLAST', id: '2', tipo: 'FCA', numero: '0006-00011000', fecha: '2026-11-04', total: 300, saldo: 300, moneda: '12756', tc: '1500' }),
    cli({ company: 'POLIPLAST', id: '3', tipo: 'NCT', numero: '0006-00000167', fecha: '2026-03-01', total: -515079.07, saldo: 515079.07, moneda: '12661', tc: '1008.57' }),
  ];
  const [c] = clientBalances(rows, { today: '2026-12-03' }).clients;
  assert.equal(c.debe.ARS, 0);
  assert.deepEqual(c.favor, { ARS: 0, USD: 0 }, 'el crédito en pesos se usó entero');
  assert.ok(Math.abs(c.debe.USD - 296.89) < 0.02, `quedan 507,6 + 300 − 510,71 = ${c.debe.USD}`);
  assert.equal(c.usdEq, c.debe.USD);
  const vieja = c.items.find((item) => item.numero === '0006-00005979');
  assert.equal(vieja.pendiente, 0);
  assert.match(vieja.notes.join(' '), /otra moneda/);
});

test('sin dólar del comprobante no se compensa entre monedas (no se inventa un tipo de cambio)', () => {
  const rows = [
    cli({ id: '1', tipo: 'FCA', numero: '0008-00000001', fecha: '2026-01-01', total: 1000, saldo: 1000, moneda: '14203', tc: '1' }),
    cli({ id: '2', tipo: 'NCT', numero: '0008-00000002', fecha: '2026-02-01', total: -5, saldo: 5, moneda: '14654', tc: '1' }),
  ];
  const [c] = clientBalances(rows, { today: '2026-12-03' }).clients;
  assert.equal(c.debe.ARS, 1000);
  assert.equal(c.favor.USD, 5);
});

test('COMARG 86154 es dólares (con fechas 2026)', () => {
  const rows = [
    cli({ company: 'COMARG', id: '1', tipo: 'COT', numero: '0002-00000002', fecha: '2026-03-27', total: 20194.41, saldo: 20194.41, moneda: '86096', tc: '1091' }),
    cli({ company: 'COMARG', id: '2', tipo: 'NCA', numero: '0013-00000001', fecha: '2026-03-27', total: -18.51, saldo: 18.51, moneda: '86154', tc: '1091', asociado: '77' }),
  ];
  assert.equal(clientBalances(rows, { today: '2026-12-03' }).clients.length, 0, 'USD 18,51 × 1.091 = $ 20.194,41');
});
