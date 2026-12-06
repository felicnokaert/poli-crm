// 5/12 (testeo de Felipe): Mis ventas de Contabilium, presupuesto → Mostrador, Deudores con la regla del aviso quincenal
// y «Presupuestos que terminan en venta».
import test from 'node:test';
import assert from 'node:assert/strict';
import { sellerDirectory } from '../src/gerencia-model.mjs';
import { assignmentsMap } from '../src/gerencia-vendedores.mjs';
import { goalLines, myIds, salesOf, sellerOptions } from '../src/my-sales.mjs';
import { condicionFromPayment, lineaFromLines, mostradorFromQuote, quoteMarker } from '../src/quote-to-mostrador.mjs';
import { ownersOf, sellerDebtors, sellerSummary, withOwners } from '../src/seller-balances.mjs';
import { MIN_DECIDED, presupuestoConversion, quotesFromClients, quotesFromStore } from '../src/quote-conversion.mjs';
import { SALES_TABS } from '../src/screen-tabs.mjs';

const names = { 19719: 'Felipe', 20594: 'Juan', 18003: 'Francisco', 25011: 'Brenda' };
const emails = { 19719: 'felipe@grupopoliplast.com.ar', 20594: 'juan@grupopoliplast.com.ar', 25011: 'brenda@grupopoliplast.com.ar' };
const directory = sellerDirectory({ names, emails });

test('Ventas: «Mis ventas» es la primera pestaña; lo cargado a mano sigue con la misma clave de permiso', () => {
  assert.equal(SALES_TABS[0].id, 'mias');
  const manual = SALES_TABS.find((tab) => tab.id === 'ventas');
  assert.equal(manual.label, 'Cargadas a mano');
  assert.equal(manual.que, 'Cargadas a mano', '06/12: mismo nombre que la pantalla');
  assert.equal(manual.key, 'ventas', 'sales.ventas no cambia');
});

test('Mis ventas: solo lo del comercial, y POLIOCHO 0003 (Francisco) repartido por la ficha del cliente', () => {
  const rows = [
    { company: 'POLIPLAST', vendedor: '19719', cliente_key: 'cuit:30712345679', cliente: 'Aislar SRL', unidad: 'Resinplast', familia: 'Resinas', comprobantes: 2, usd: 1000 },
    { company: 'POLIPLAST', vendedor: '20594', cliente_key: 'cuit:30700000001', cliente: 'Otro de Juan', unidad: '', familia: '', comprobantes: 1, usd: 500 },
    // Francisco no es vendedor (DEFAULT_SELLER_OVERRIDES): lo de este cliente va mitad Felipe y mitad Juan.
    { company: 'POLIOCHO', vendedor: '18003', cliente_key: 'cuit:30799999999', cliente: 'Aplicador', unidad: 'Poliuretano', familia: 'Sistemas', comprobantes: 1, usd: 200 },
  ];
  const assignments = assignmentsMap([{ cliente_key: 'cuit:30799999999', vendedor: '19719', pct: 50 }, { cliente_key: 'cuit:30799999999', vendedor: '20594', pct: 50 }]);
  const ids = myIds('felipe@grupopoliplast.com.ar', { names, emails });
  assert.deepEqual([...ids], ['19719']);
  const mine = salesOf(rows, { ids, directory, assignments });
  assert.equal(mine.usd, 1100);
  assert.equal(mine.atribuido, 100);
  assert.deepEqual(mine.byCompany, { POLIPLAST: 1000, POLIOCHO: 100 });
  assert.equal(mine.clients.length, 2);
  assert.ok(!mine.clients.some((client) => client.cliente === 'Otro de Juan'), 'no ve los clientes de otro');
  assert.equal(mine.clients.find((client) => client.cliente === 'Aplicador').atribuido, true);
  const lines = goalLines(mine, { '2026-12': { 'felipe@grupopoliplast.com.ar': 2200 } }, 'felipe@grupopoliplast.com.ar', { from: '2026-12-01', to: '2026-12-05' });
  assert.equal(lines[0].pct, 50);
});

test('Mis ventas: un comprobante con varios renglones no se cuenta dos veces', () => {
  const rows = [
    { company: 'POLIPLAST', vendedor: '19719', cliente_key: 'cuit:30712345679', cliente: 'Aislar', unidad: 'A', familia: 'x', comprobantes: 1, usd: 10 },
    { company: 'POLIPLAST', vendedor: '19719', cliente_key: 'cuit:30712345679', cliente: 'Aislar', unidad: 'B', familia: 'y', comprobantes: 1, usd: 20 },
  ];
  const mine = salesOf(rows, { ids: new Set(['19719']), directory });
  assert.equal(mine.comprobantes, 1);
  assert.equal(mine.usd, 30);
});

test('Mis ventas: la lista para elegir comercial no trae a quien no es vendedor', () => {
  const options = sellerOptions(directory);
  assert.ok(options.some((option) => option.name === 'Felipe'));
  assert.ok(!options.some((option) => option.ids.has('18003')), 'Francisco no es vendedor');
});

test('Presupuesto → Mostrador: cliente, CUIT, teléfono, renglones con precio y condición de pago', () => {
  const lines = [
    { key: '1', id: 'v1', sku: 'RE-608-1', name: 'Resina', brand: 'RESINPLAST', family: 'Resinas', unit: 'kg', quantity: 2, row: { gross: 12.1, net: 10, vat: 0.21, currency: 'USD', list: 'Minorista' } },
    { key: '2', id: 'v2', sku: 'X', name: 'Sin precio', brand: 'RESINPLAST', quantity: 1, row: null },
  ];
  const { order, missing, withoutPrice } = mostradorFromQuote({ number: 'PA-261205-1234', client: ' Aislar SRL ', cuit: '30-71234567-9', phone: '11 5555-5555', mode: 'mayorista', payment: { id: 'efectivo-usd', name: 'Efectivo' }, lines, seller: 'Felipe' });
  assert.deepEqual(missing, []);
  assert.equal(withoutPrice, 1);
  assert.equal(order.cliente, 'Aislar SRL');
  assert.equal(order.cuit, '30712345679');
  assert.equal(order.telefono, '11 5555-5555');
  assert.equal(order.deposito, 'Mar del Plata');
  assert.equal(order.linea, 'resinplast');
  assert.equal(order.modo, 'mayorista');
  assert.equal(order.lineas[0].variant_id, 'v1');
  assert.equal(order.lineas[0].gross, 12.1);
  assert.equal(order.lineas[1].gross, null);
  assert.equal(order.cobro.efectivo, true);
  assert.equal(order.cobro.condicion_label, 'Efectivo');
  assert.ok(order.nota.includes(quoteMarker('PA-261205-1234')));
  assert.equal(condicionFromPayment(null).condicion, 'cuenta_corriente');
  assert.equal(lineaFromLines([{ brand: 'IMPERPUR' }]), 'imperpur');
  assert.equal(lineaFromLines([{ brand: 'PENOSIL' }]), 'otra');
  assert.deepEqual(mostradorFromQuote({ client: '', lines: [] }).missing, ['el cliente', 'productos']);
});

test('Deudores: misma regla que el aviso quincenal (comprobante de un comercial; si no, la ficha del cliente)', () => {
  const clients = [
    { key: 'POLIOCHO|7', company: 'POLIOCHO', clienteId: '7', cliente: 'Aplicador', items: [
      { tipo: 'FCB', numero: '0003-00000001', fecha: '2026-11-01', pendiente: 100, currency: 'USD', vendedor: '18003', days: 30 },
      { tipo: 'FCB', numero: '0003-00000002', fecha: '2026-11-02', pendiente: 50, currency: 'USD', vendedor: '', days: 29 },
    ] },
    { key: 'POLIPLAST|9', company: 'POLIPLAST', clienteId: '9', cliente: 'De Juan', items: [
      { tipo: 'FCA', numero: '0006-00000009', fecha: '2026-11-03', pendiente: 70, currency: 'USD', vendedor: '20594', days: 28 },
    ] },
    { key: 'POLIOCHO|8', company: 'POLIOCHO', clienteId: '8', cliente: 'Sin ficha', items: [
      { tipo: 'FCB', numero: '0003-00000003', fecha: '2026-11-04', pendiente: 10, currency: 'USD', vendedor: '18003', days: 27 },
    ] },
  ];
  const assignments = assignmentsMap([{ cliente_key: 'cuit:30799999999', vendedor: '25011', pct: 100 }]);
  const cuits = new Map([['POLIOCHO|7', '30-79999999-9']]);
  const owned = withOwners(clients, { directory, assignments, cuits });
  assert.deepEqual(ownersOf(owned[0].items[0]), ['25011']);
  assert.equal(owned[0].items[0].via, 'ficha');
  assert.deepEqual(ownersOf(owned[1].items[0]), ['20594']);
  assert.equal(owned[1].items[0].via, 'comprobante');
  assert.deepEqual(ownersOf(owned[2].items[0]), ['18003'], 'sin ficha queda el número del comprobante');
  const brenda = sellerDebtors(owned, new Set(['25011']));
  assert.equal(brenda.list.length, 1);
  assert.equal(brenda.totals.usdEq, 150);
  const summary = sellerSummary(owned, names);
  assert.equal(summary.find((row) => row.id === '25011').usdEq, 150);
  assert.ok(!summary.some((row) => row.id === 'sin-vendedor'), 'lo sin vendedor de un cliente con ficha ya tiene dueño');
});

test('Presupuestos que terminan en venta: por CUIT y nombre, una venta cierra uno solo, rechazados y estado vacío', () => {
  const quotes = quotesFromStore([
    { id: 1, quote_number: 'PA-1', client_name: 'Aislar SRL', client_cuit: '30712345679', created_at: '2026-09-01T12:00:00Z', status: 'enviada' },
    { id: 2, quote_number: 'PA-2', client_name: 'Aislar SRL', client_cuit: '30712345679', created_at: '2026-09-02T12:00:00Z', status: 'enviada' },
    { id: 3, quote_number: 'PA-3', client_name: 'Pinturería López S.A.', client_cuit: '', created_at: '2026-09-05T12:00:00Z', status: 'enviada' },
    { id: 4, quote_number: 'PA-4', client_name: 'Nadie', client_cuit: '', created_at: '2026-09-06T12:00:00Z', status: 'rechazada' },
    { id: 5, quote_number: 'PA-5', client_name: 'Reciente', client_cuit: '', created_at: '2026-11-30T12:00:00Z', status: 'borrador' },
  ], [{ quote_id: 1, quantity: 2, unit_amount: 100 }, { quote_id: 1, quantity: 1, unit_amount: 50, active: false }]);
  assert.equal(quotes[0].amount, 200);
  const comprobantes = [
    { tipo: 'COT', fecha: '2026-09-10', cuit: '30-71234567-9', cliente: 'AISLAR S.R.L.' }, // la COT es venta
    { tipo: 'FCA', fecha: '2026-09-20', cuit: '', cliente: 'Lopez Pintureria' },
    { tipo: 'NCA', fecha: '2026-09-21', cuit: '30712345679', cliente: 'Aislar' }, // una nota de crédito no es venta
  ];
  const stats = presupuestoConversion({ quotes, comprobantes, today: '2026-12-05' });
  assert.equal(stats.quotes, 5);
  assert.equal(stats.closed, 2, 'PA-1 por CUIT (la misma COT no cierra PA-2) y PA-3 por nombre');
  assert.equal(stats.byName, 1);
  assert.equal(stats.lost, 2, 'PA-2 sin venta en 60 días y PA-4 rechazado');
  assert.equal(stats.pending, 1);
  assert.equal(stats.rate, 50);
  assert.equal(stats.enough, stats.decided >= MIN_DECIDED);
  const empty = presupuestoConversion({ quotes: [], comprobantes, today: '2026-12-05' });
  assert.equal(empty.quotes, 0);
  assert.equal(empty.enough, false);
});

test('Presupuestos: «Coticé hoy» de la ficha suma, salvo que ya haya un presupuesto guardado del cliente esos días', () => {
  const saved = quotesFromStore([{ id: 1, client_name: 'Aislar SRL', client_cuit: '30712345679', created_at: '2026-11-10T12:00:00Z', status: 'enviada' }]);
  const extra = quotesFromClients([
    { id: 'a', company: 'Aislar', cuit: '30-71234567-9', lastQuotedAt: '2026-11-11' },
    { id: 'b', company: 'Otro', cuit: '', lastQuotedAt: '2026-11-12' },
    { id: 'c', company: 'Sin cotizar' },
  ], saved);
  assert.deepEqual(extra.map((row) => row.id), ['cotice:b']);
});
