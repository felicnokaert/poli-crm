import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientHealth, healthIndex, matchesHealth, riskList, riskSection, toneOf, debtOf, healthCounts } from '../src/client-health.mjs';
import { buildCustomerBase, usdAmount } from '../src/customer-base.mjs';

const TODAY = '2026-12-05';
const USD = '12756';
const fc = (cliente, fecha, total, extra = {}) => ({ company: 'POLIPLAST', tipo: 'FCA', fecha, cliente, cliente_id: '1', total, moneda: USD, ...extra });

test('el semáforo: verde 70+, amarillo 40 a 69, rojo menos de 40', () => {
  assert.equal(toneOf(100), 'verde');
  assert.equal(toneOf(70), 'verde');
  assert.equal(toneOf(69), 'amarillo');
  assert.equal(toneOf(40), 'amarillo');
  assert.equal(toneOf(39), 'rojo');
});

test('sin compras ni deuda no se opina (sin datos)', () => {
  assert.equal(clientHealth({}), null);
  assert.equal(clientHealth({ info: { purchaseCount: 0 } }), null);
});

test('un cliente que compra a su ritmo y crece queda verde y se le ofrece algo de su línea', () => {
  const h = clientHealth({ info: { purchaseCount: 10, daysSince: 20, frequencyDays: 30, status: 'activo', usd12: 12000, usdPrev12: 9000, count12: 8, countPrev12: 6, ticket12: 1500, ticketPrev12: 1500 }, line: 'resinplast' });
  assert.equal(h.tone, 'verde');
  assert.equal(h.score, 100);
  assert.ok(h.reasons.some((r) => /a su ritmo/.test(r.text)));
  assert.equal(h.actions[0].kind, 'ofrecer');
  assert.match(h.actions[0].text, /Resinplast/);
  assert.equal(h.risk, false);
});

test('un grande que se pasó de su frecuencia y compra la mitad queda en riesgo y hay que llamarlo', () => {
  const h = clientHealth({ info: { purchaseCount: 12, daysSince: 120, frequencyDays: 30, status: 'dormido', big: true, recurrent: true, usd12: 4000, usdPrev12: 10000, count12: 4, countPrev12: 8, ticket12: 1000, ticketPrev12: 1250 } });
  assert.equal(h.tone, 'amarillo'); // 100 - 30 - 25 = 45
  assert.equal(h.score, 45);
  assert.equal(h.risk, true);
  assert.ok(h.actions.some((a) => a.kind === 'llamar' && /grandes/.test(a.text)));
  assert.equal(h.metrics.tendencia, -60);
});

test('deuda vencida, días de pago, BCRA y cobranza restan y piden cobrar (no ofrecer)', () => {
  const h = clientHealth({
    info: { purchaseCount: 5, daysSince: 10, frequencyDays: 30, status: 'activo' },
    debt: { debeUsd: 5000, vencidaUsd: 3000, oldestDays: 95 },
    pago: { dias: 70, n: 6 },
    bcra: { situacion_max: 3, cheques_sin_pagar: 1 },
    cobranza: { nivel: 4, frenada: true },
  });
  assert.equal(h.score, 0);
  assert.equal(h.tone, 'rojo');
  assert.equal(h.actions[0].kind, 'cobrar');
  assert.ok(!h.actions.some((a) => a.kind === 'ofrecer'));
  assert.equal(h.reasons[0].points, -30); // peor primero
});

test('sin compras pero con deuda se opina igual (solo por la deuda)', () => {
  const h = clientHealth({ debt: { debeUsd: 800, vencidaUsd: 800, oldestDays: 40 } });
  assert.equal(h.score, 90);
  assert.equal(h.actions[0].kind, 'cobrar');
});

test('los filtros de Empresas', () => {
  const h = { tone: 'rojo', risk: true };
  assert.ok(matchesHealth(h, ''));
  assert.ok(matchesHealth(h, 'rojo'));
  assert.ok(!matchesHealth(h, 'verde'));
  assert.ok(matchesHealth(h, 'riesgo'));
  assert.ok(matchesHealth(null, 'sin'));
  assert.ok(!matchesHealth(h, 'sin'));
});

test('importe en dólares al dólar del comprobante; sin tipo de cambio no se inventa', () => {
  assert.equal(usdAmount({ total: 100, moneda: USD }), 100);
  assert.equal(usdAmount({ total: 150000, moneda: '1', tc: 1500 }), 100);
  assert.equal(usdAmount({ total: 150000, moneda: '1' }), null);
  assert.equal(usdAmount({ total: 150000 }), null);
});

test('la base calcula 12 meses contra los 12 anteriores en dólares, la COT suma y la NC resta', () => {
  const rows = [
    fc('Acme', '2026-11-01', 1000), fc('Acme', '2026-06-01', 500, { tipo: 'COT' }), fc('Acme', '2026-03-01', 300, { tipo: 'NCA' }),
    fc('Acme', '2025-10-01', 2000), fc('Acme', '2025-05-01', 2000),
  ];
  const info = buildCustomerBase(rows, [{ id: 'a', company: 'Acme SA' }], { today: TODAY }).byClient.get('a');
  assert.equal(info.usd12, 1200);
  assert.equal(info.usdPrev12, 4000);
  assert.equal(info.count12, 2);
  assert.equal(info.ticket12, 600);
});

test('deuda: solo lo vencido (más de 30 días) y sin Mercado Libre', () => {
  const d = debtOf({ items: [
    { pendiente: 100, currency: 'USD', days: 10 },
    { pendiente: 200, currency: 'USD', days: 45 },
    { pendiente: 300000, currency: 'ARS', tc: 1500, days: 70 },
    { pendiente: 999, currency: 'USD', days: 200, ml: true },
    { pendiente: 50, currency: 'USD', days: 90, credit: true },
  ] });
  assert.equal(d.debeUsd, 500);
  assert.equal(d.vencidaUsd, 400);
  assert.equal(d.oldestDays, 70);
});

test('índice de toda la cartera: empareja ventas, saldos (por CUIT) y días de pago', () => {
  const clients = [{ id: 'a', company: 'Acme SA', cuit: '30-71234567-8', big: false }, { id: 'b', company: 'Sin nada' }];
  const rows = [];
  for (const fecha of ['2025-01-05', '2025-02-05', '2025-03-05', '2025-04-05', '2025-05-05', '2025-06-05']) rows.push(fc('ACME', fecha, 2000));
  rows.push(fc('ACME', '2026-02-01', 500));
  const saldoRows = [{ company: 'POLIPLAST', id: '9', numero: '1', cliente_id: '77', cliente: 'Otro nombre', tipo: 'FCA', fecha: '2026-09-01', total: 900, saldo: 900, moneda: USD }];
  const cuits = new Map([['POLIPLAST|77', '30712345678']]);
  const pagadas = [
    { company: 'POLIPLAST', cliente_id: '1', cliente: 'ACME', tipo: 'FCA', fecha: '2026-10-01', saldo: 0, synced_at: '2026-10-05' },
    { company: 'POLIPLAST', cliente_id: '1', cliente: 'ACME', tipo: 'FCA', fecha: '2026-10-10', saldo: 0, synced_at: '2026-10-16' },
  ];
  const index = healthIndex({ clients, rows, saldoRows, pagadas, cuits, today: TODAY });
  assert.ok(!index.has('b'));
  const h = index.get('a');
  assert.equal(h.metrics.vencidaUsd, 900);
  assert.equal(h.metrics.diasPago, 5);
  assert.ok(h.metrics.tendencia < -50);
  assert.equal(h.risk, true); // recurrente que baja
  assert.equal(riskList(index, clients)[0].client.id, 'a');
  const counts = healthCounts(index);
  assert.equal(counts.total, 1);
  assert.equal(counts.riesgo, 1);
});

test('la Mesa chica recibe una lista corta con métricas (ventas y cobranzas)', () => {
  const fichas = [{ company: 'POLIPLAST', cliente_id: '1', razon_social: 'ACME', cuit: '30712345678' }];
  const rows = [];
  for (const fecha of ['2025-01-05', '2025-02-05', '2025-03-05', '2025-04-05']) rows.push({ ...fc('ACME', fecha, 2000), cuit: '30712345678' });
  rows.push({ ...fc('ACME', '2026-01-10', 300), cuit: '30712345678' });
  const ventas = riskSection({ fichas, rows, today: TODAY, focus: 'ventas' });
  assert.match(ventas, /grandes que bajan/);
  assert.match(ventas, /- ACME: salud/);
  const saldoRows = [{ company: 'POLIPLAST', id: '9', numero: '1', cliente_id: '1', cliente: 'ACME', tipo: 'FCA', fecha: '2026-09-01', total: 900, saldo: 900, moneda: USD }];
  const cobranzas = riskSection({ fichas, rows, saldoRows, today: TODAY, focus: 'cobranzas' });
  assert.match(cobranzas, /vencido US\$ 900/);
});

test('pantalla: la ficha muestra el semáforo con el porqué y qué hacer; sin datos lo dice', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { ClientHealthCard, HealthChip } = await loadJsxModule('src/ClientHealth.jsx');
  const health = clientHealth({ info: { purchaseCount: 12, daysSince: 120, frequencyDays: 30, status: 'dormido', big: true, recurrent: true, usd12: 4000, usdPrev12: 10000, count12: 4, countPrev12: 8, ticket12: 1000, ticketPrev12: 1250 } });
  const index = new Map([['a', health]]);
  const html = renderToStaticMarkup(createElement(ClientHealthCard, { client: { id: 'a' }, status: 'ready', index }));
  assert.match(html, /Salud del cliente · Atención/);
  assert.match(html, /Por qué/);
  assert.match(html, /Llamar/);
  assert.match(html, /tone-amarillo/);
  const none = renderToStaticMarkup(createElement(ClientHealthCard, { client: { id: 'b' }, status: 'ready', index }));
  assert.match(none, /sin datos/);
  assert.equal(renderToStaticMarkup(createElement(ClientHealthCard, { client: { id: 'a' }, status: 'off', index })), '');
  assert.match(renderToStaticMarkup(createElement(HealthChip, { health, compact: true })), />45</);
});

test('RADAR y Cola del día: el cliente que baja aparece una vez, con mensaje sin precios, y lo trabajado se enfría', async () => {
  const { directRadar } = await import('../src/radar.mjs');
  const { riskQueue, riskMessage } = await import('../src/client-health.mjs');
  const health = clientHealth({ info: { purchaseCount: 12, daysSince: 120, frequencyDays: 30, status: 'dormido', big: true, recurrent: true, usd12: 4000, usdPrev12: 10000, count12: 4, countPrev12: 8 } });
  const clients = [{ id: 'a', company: 'Acme', contact: 'marta', mainProduct: 'resina' }];
  const index = new Map([['a', health]]);
  const base = new Map([['a', { clientId: 'a', purchaseCount: 12, purchases24: 12, daysSince: 120, frequencyDays: 30, status: 'dormido', big: true, recurrent: true, total24: 1 }]]);
  const rows = directRadar({ clients, base, today: TODAY, health: index });
  assert.equal(rows.filter((r) => r.what === 'Acme' && (r.kind === 'riesgo' || r.kind === 'atrasado')).length, 1);
  assert.equal(rows.find((r) => r.kind === 'riesgo').go.queue, 'riesgo');
  const queue = riskQueue({ clients, index, today: TODAY });
  assert.equal(queue.length, 1);
  const msg = riskMessage(clients[0], health, 'Felipe');
  assert.match(msg, /Hola Marta/);
  assert.doesNotMatch(msg, /\$|US\$|descuento/);
  const worked = [{ ...clients[0], contactLog: [{ at: `${TODAY}T15:00:00Z`, queue: 'riesgo' }] }];
  assert.equal(riskQueue({ clients: worked, index, today: TODAY }).length, 0);
});
