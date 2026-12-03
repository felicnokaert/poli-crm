// Corte de saldos al 01/01/2026 (03/12, Felipe): lo anterior se da por compensado en toda la app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SALDOS_DESDE, SALDOS_NOTA, ajusteNota, ajusteResumen, antesDelCorte, esNotaAjuste, saldoCuenta } from '../src/saldos-corte.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { sellerDebtors } from '../src/seller-balances.mjs';
import { purchaseSummary } from '../src/assistant-extra.mjs';

const TODAY = '2026-12-03';
const ARS = '12661'; const USD = '12756';
const row = (extra) => ({ company: 'POLIPLAST', cliente_id: '7', cliente: 'Cliente Viejo', moneda: ARS, tc: '1500', vendedor: '3', ...extra });

test('constantes y textos del corte', () => {
  assert.equal(SALDOS_DESDE, '2026-01-01');
  assert.equal(SALDOS_NOTA, 'Saldos desde el 01/01/2026. Lo anterior con saldo quedó en cero por ajuste de cuenta de Felipe al 31/12/2025. Ante cualquier duda, revisarlo en Contabilium.');
  assert.match(ajusteNota(26000, 'USD'), /^Ajuste de cuenta por Felipe: tenía saldo deudor (USD|U\$S) 26\.000(,00)? → compensado al 31\/12\/2025$/);
  assert.match(ajusteNota(500, 'ARS', true), /tenía saldo a favor \$ ?500/);
  assert.match(ajusteResumen({ USD: -26000, ARS: 500 }), /^Ajuste de cuenta por Felipe al 31\/12\/2025: − (USD|U\$S) 26\.000.* \/ \+ \$ ?500/);
  assert.equal(ajusteResumen({ USD: 0, ARS: 0 }), '');
  assert.equal(antesDelCorte('2025-12-31'), true);
  assert.equal(antesDelCorte('2026-01-01'), false);
  assert.equal(antesDelCorte(''), false);
  assert.equal(saldoCuenta({ fecha: '2025-06-01', saldo: 100 }), 0);
  assert.equal(saldoCuenta({ fecha: '2026-06-01', saldo: 100 }), 100);
});

test('un cliente que solo tiene comprobantes viejos deja de figurar, pero se cuenta como compensado', () => {
  const { clients, totals } = clientBalances([
    row({ id: '1', tipo: 'FCA', numero: '0006-00000001', fecha: '2024-03-01', total: 5000, saldo: 5000 }),
    row({ id: '2', tipo: 'NCA', numero: '0006-00000002', fecha: '2025-05-01', total: -800, saldo: 800, moneda: USD }),
  ], { today: TODAY });
  assert.equal(clients.length, 0);
  assert.equal(totals.deben.ARS.total, 0);
  assert.equal(totals.favor.USD.total, 0);
  assert.deepEqual(totals.compensados, { comprobantes: 2, clientes: 1, deuda: { ARS: 5000, USD: 0 }, favor: { ARS: 0, USD: 800 } });
});

test('lo viejo se ve en el desglose marcado «Compensado» y no suma; lo de 2026 sigue debiéndose', () => {
  const { clients } = clientBalances([
    row({ id: '1', tipo: 'FCA', numero: '0006-00000001', fecha: '2025-12-31', total: 5000, saldo: 5000 }),
    row({ id: '2', tipo: 'FCA', numero: '0006-00000003', fecha: '2026-01-01', total: 1000, saldo: 1000 }),
    row({ id: '3', tipo: 'NCA', numero: '0006-00000004', fecha: '2025-11-01', total: -300, saldo: 300 }), // crédito viejo suelto: no descuenta de 2026
  ], { today: TODAY });
  const [client] = clients;
  assert.deepEqual(client.debe, { ARS: 1000, USD: 0 });
  assert.equal(client.hasFavor, false);
  const old = client.items.find((item) => item.id === '1');
  assert.equal(old.pendiente, 0);
  assert.equal(old.compensado, true);
  assert.ok(old.notes.some(esNotaAjuste));
  assert.equal(old.ajuste, -5000);
  assert.deepEqual(client.ajuste, { ARS: -4700, USD: 0 }); // −5000 de la factura vieja, +300 de la NC vieja
  assert.equal(old.saldo, 5000); // el saldo original se sigue viendo
  assert.equal(client.items.find((item) => item.id === '3').compensado, true);
  assert.equal(client.days, 336); // lo más viejo que se debe es el 01/01/2026
});

test('NC de 2025 asociada a una factura de 2026: la sigue anulando', () => {
  const { clients } = clientBalances([
    row({ id: '10', tipo: 'FCA', numero: '0006-00000010', fecha: '2026-01-05', total: 1000, saldo: 1000 }),
    row({ id: '11', tipo: 'NCA', numero: '0006-00000011', fecha: '2025-12-30', total: -1000, saldo: 1000, asociado: '10' }),
    row({ id: '12', tipo: 'FCA', numero: '0006-00000012', fecha: '2026-02-01', total: 400, saldo: 400 }),
  ], { today: TODAY });
  const [client] = clients;
  assert.deepEqual(client.debe, { ARS: 400, USD: 0 });
  assert.match(client.items.find((item) => item.id === '10').notes.join(), /Anulada por NCA/);
});

test('NC de 2026 asociada a una factura de 2025: se gasta en esa factura (no queda a favor)', () => {
  const { clients, totals } = clientBalances([
    row({ id: '20', tipo: 'FCA', numero: '0006-00000020', fecha: '2025-10-01', total: 700, saldo: 700 }),
    row({ id: '21', tipo: 'NCA', numero: '0006-00000021', fecha: '2026-01-10', total: -1000, saldo: 1000, asociado: '20' }),
    row({ id: '22', tipo: 'FCA', numero: '0006-00000022', fecha: '2026-03-01', total: 500, saldo: 500 }),
  ], { today: TODAY });
  const [client] = clients;
  // 700 anulan su factura vieja; los 300 que sobran (NC de 2026) descuentan de la factura de 2026.
  assert.deepEqual(client.debe, { ARS: 200, USD: 0 });
  assert.equal(client.hasFavor, false);
  assert.equal(totals.compensados.comprobantes, 0);
});

test('Ventas → Deudores respeta el corte (parte de clientBalances)', () => {
  const { clients } = clientBalances([
    row({ id: '1', tipo: 'FCA', numero: '0006-00000001', fecha: '2025-06-01', total: 5000, saldo: 5000 }),
    row({ id: '2', tipo: 'FCA', numero: '0006-00000002', fecha: '2026-06-01', total: 100, saldo: 100 }),
  ], { today: TODAY });
  const { list, totals } = sellerDebtors(clients, new Set(['3']));
  assert.equal(list.length, 1);
  assert.equal(list[0].count, 1);
  assert.deepEqual(totals.debe, { ARS: 100, USD: 0 });
});

test('asistente: el saldo pendiente no suma lo anterior al corte', () => {
  const [summary] = purchaseSummary([
    { company: 'POLIPLAST', tipo: 'FCA', numero: '1', fecha: '2025-08-01', cliente: 'X', total: 900, saldo: 900 },
    { company: 'POLIPLAST', tipo: 'FCA', numero: '2', fecha: '2026-08-01', cliente: 'X', total: 50, saldo: 50 },
  ], { today: TODAY });
  assert.equal(summary.balance, 50);
});
