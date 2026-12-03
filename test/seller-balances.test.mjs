// 03/12 · Saldos por comercial (Ventas → Deudores): misma cuenta que Facturación → Saldos, repartida por vendedor.
// Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientBalances } from '../src/client-balances.mjs';
import { NO_SELLER, agingKey, clientShare, fichaFinder, paymentReminder, sellerDebtors, sellerIdsFor, sellerName, sellerSummary } from '../src/seller-balances.mjs';
import { SALES_TABS } from '../src/screen-tabs.mjs';

const TODAY = '2026-12-03';
const USD = '12756'; const ARS = '12661';
const BRENDA = '25011'; const JUAN = '20594';
const row = (extra) => ({ company: 'POLIPLAST', synced_at: '2026-12-03T10:00:00Z', asociado: '0', tc: '1500', moneda: ARS, ...extra });
const ROWS = [
  // ACME: dos facturas de Brenda (una vieja en dólares) y una de Juan; una nota de crédito de Juan que descuenta lo más viejo.
  row({ id: '1', cliente_id: '10', cliente: 'ACME SA', tipo: 'FCA', numero: '0006-00000001', fecha: '2026-08-01', total: 1000, saldo: 1000, moneda: USD, vendedor: BRENDA }),
  row({ id: '2', cliente_id: '10', cliente: 'ACME SA', tipo: 'FCA', numero: '0006-00000002', fecha: '2026-11-20', total: 300000, saldo: 300000, vendedor: BRENDA }),
  row({ id: '3', cliente_id: '10', cliente: 'ACME SA', tipo: 'FCA', numero: '0006-00000003', fecha: '2026-10-20', total: 150000, saldo: 150000, vendedor: JUAN }),
  row({ id: '4', cliente_id: '10', cliente: 'ACME SA', tipo: 'NCA', numero: '0006-00000004', fecha: '2026-11-25', total: -150000, saldo: 150000, vendedor: JUAN, asociado: '3' }),
  // Taller: venta sin factura sin vendedor (0) y una factura de Mercado Libre que no cuenta.
  row({ id: '5', cliente_id: '20', cliente: 'TALLER NAUTICO', tipo: 'COT', numero: '0003-00000005', fecha: '2026-11-30', total: 45000, saldo: 45000, vendedor: '0' }),
  row({ id: '6', cliente_id: '20', cliente: 'TALLER NAUTICO', tipo: 'FCB', numero: '0008-00000006', fecha: '2026-11-30', total: 9000, saldo: 9000, vendedor: BRENDA, origen: 'MercadoLibre' }),
];
const balances = () => clientBalances(ROWS, { today: TODAY }).clients;

test('cada comercial ve solo lo suyo, con la misma cuenta que Saldos (la NC anula la factura de Juan)', () => {
  const brenda = sellerDebtors(balances(), new Set([BRENDA]));
  assert.equal(brenda.list.length, 1, 'Taller no: su factura de Brenda es de Mercado Libre');
  const [acme] = brenda.list;
  assert.deepEqual(acme.debe, { ARS: 300000, USD: 1000 });
  assert.equal(acme.usdEq, 1200, '1000 + 300000 / 1500');
  assert.equal(acme.shared, false, 'la factura de Juan quedó anulada por su nota de crédito');
  const juan = sellerDebtors(balances(), new Set([JUAN]));
  assert.equal(juan.list.length, 0);
});

test('antigüedad 0-30 / 31-60 / 61-90 / +90 en dólares', () => {
  const { totals } = sellerDebtors(balances(), new Set([BRENDA]));
  assert.equal(totals.aging.d30, 200);
  assert.equal(totals.aging.mas, 1000, 'la factura de agosto tiene más de 90 días');
  assert.equal(totals.agingCount.mas, 1);
  assert.equal(totals.agingCount.d30, 1, 'un cliente cuenta en cada tramo donde debe algo');
  assert.equal(totals.agingCount.d60, 0);
  assert.deepEqual([30, 31, 60, 61, 90, 91].map(agingKey), ['d30', 'd60', 'd60', 'd90', 'd90', 'mas']);
});

test('todos: sin vendedor aparte y sin Mercado Libre', () => {
  const all = sellerDebtors(balances(), null);
  assert.equal(all.list.length, 2);
  const taller = all.list.find((item) => item.cliente === 'TALLER NAUTICO');
  assert.deepEqual(taller.debe, { ARS: 45000, USD: 0 }, 'los 9000 de Mercado Libre no cuentan');
  assert.deepEqual(taller.sellers, [NO_SELLER]);
  const summary = sellerSummary(balances(), { [BRENDA]: 'Brenda' });
  assert.deepEqual(summary.map((s) => s.id), [BRENDA, NO_SELLER], 'sin vendedor al final');
  assert.equal(sellerName(NO_SELLER), 'Sin comercial en Contabilium');
  assert.equal(sellerName('4637', {}), 'Vendedor 4637');
});

test('cliente con deuda de dos comerciales: cada uno ve su parte y se avisa', () => {
  const rows = [
    row({ id: '7', cliente_id: '30', cliente: 'OBRA', tipo: 'FCA', numero: 'A', fecha: '2026-11-01', total: 100, saldo: 100, moneda: USD, vendedor: BRENDA }),
    row({ id: '8', cliente_id: '30', cliente: 'OBRA', tipo: 'FCA', numero: 'B', fecha: '2026-11-02', total: 50, saldo: 50, moneda: USD, vendedor: JUAN }),
  ];
  const [client] = clientBalances(rows, { today: TODAY }).clients;
  const share = clientShare(client, new Set([JUAN]));
  assert.deepEqual(share.debe, { ARS: 0, USD: 50 });
  assert.equal(share.shared, true);
  assert.deepEqual(share.total, { ARS: 0, USD: 150 });
});

test('qué números de vendedor son de cada persona (mail cargado o mismo nombre)', () => {
  const names = { [BRENDA]: 'Brenda', 34829: 'Ezequiel', 19719: 'Felipe' };
  const emails = { [BRENDA]: 'brenda@grupopoliplast.com.ar', 19719: 'felipe@grupopoliplast.com.ar' };
  assert.deepEqual([...sellerIdsFor('brenda@grupopoliplast.com.ar', { names, emails })], [BRENDA]);
  assert.deepEqual([...sellerIdsFor('ezequiel@grupopoliplast.com.ar', { names, emails })], ['34829'], 'sin mail cargado, por el nombre');
  assert.equal(sellerIdsFor('yuliani@grupopoliplast.com.ar', { names, emails }).size, 0);
  assert.equal(sellerIdsFor('', { names, emails }).size, 0);
});

test('ficha del cliente: por ficha de Contabilium, CUIT o nombre', () => {
  const find = fichaFinder([
    { id: 'a', company: 'Otra', contabilium: { fichas: ['POLIPLAST:10'] } },
    { id: 'b', company: 'Taller Náutico', cuit: '30-71234567-8' },
  ]);
  assert.equal(find({ company: 'POLIPLAST', clienteId: '10', cliente: 'ACME SA' }), 'a');
  assert.equal(find({ company: 'COMARG', clienteId: '99', cliente: 'X' }, '30712345678'), 'b');
  assert.equal(find({ company: 'COMARG', clienteId: '99', cliente: 'TALLER NAUTICO' }), 'b');
  assert.equal(find({ company: 'COMARG', clienteId: '99', cliente: 'Nadie' }), '');
});

test('recordatorio amable para WhatsApp: comprobantes, total, sin precios inventados', () => {
  const [acme] = sellerDebtors(balances(), new Set([BRENDA])).list;
  const text = paymentReminder(acme, { contact: 'Carlos Pérez', sender: 'Brenda' });
  assert.match(text, /^Hola Carlos, ¿cómo estás\?/);
  assert.match(text, /soy Brenda/);
  assert.match(text, /FCA 0006-00000001 del 01\/08\/2026: USD 1\.000,00/);
  assert.match(text, /Total pendiente: USD 1\.000,00 y \$ 300\.000\./);
  assert.match(text, /Si ya lo abonaste/);
  assert.ok(!/descuento|interés|recargo/i.test(text));
  assert.match(paymentReminder(acme), /^¡Hola! ¿Cómo estás\?/);
});

test('la pestaña Deudores está registrada en Ventas', () => {
  assert.ok(SALES_TABS.some((tab) => tab.id === 'deudores' && tab.que === 'Deudores'));
});
