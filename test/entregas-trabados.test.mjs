import test from 'node:test';
import assert from 'node:assert/strict';
import { diasHabiles, pedidosTrabados, entregasTrabadosAlerts } from '../src/entregas-trabados.mjs';
import { buildNotifications } from '../src/notifications.mjs';
import { planItems } from '../lib/trello-plan.mjs';

// Viernes 4/12/2026 15:00 de Argentina.
const NOW = Date.parse('2026-12-04T18:00:00Z');

test('Días hábiles: sin fines de semana ni feriados (8/12)', () => {
  assert.equal(diasHabiles('2026-11-27', '2026-12-04'), 5); // vie → vie
  assert.equal(diasHabiles('2026-12-04', '2026-12-11'), 4); // el martes 8 es feriado
  assert.equal(diasHabiles('2026-12-04', '2026-12-04'), 0);
});

test('Trabados: impreso > 3 días hábiles y despachado > 5 sin entregar', () => {
  const pedidos = [
    { id: 'a', codigo: 10, cliente: 'Uno', estado: 'impreso', estado_desde: '2026-11-27T15:00:00Z' }, // 5 hábiles
    { id: 'b', codigo: 11, cliente: 'Dos', estado: 'impreso', estado_desde: '2026-12-01T15:00:00Z' }, // 3: no
    { id: 'c', codigo: 12, cliente: 'Tres', estado: 'despachado', fecha_despacho: '2026-11-25', estado_desde: '2026-12-03T15:00:00Z' }, // 7
    { id: 'd', codigo: 13, cliente: 'Cuatro', estado: 'despachado', fecha_despacho: '2026-11-30' }, // 4: no
    { id: 'e', codigo: 14, cliente: 'Cinco', estado: 'entregado', estado_desde: '2026-11-01T15:00:00Z' },
  ];
  const lista = pedidosTrabados(pedidos, NOW);
  assert.deepEqual(lista.map((p) => [p.id, p.tipo, p.dias]), [['c', 'despachado', 7], ['a', 'impreso', 5]]);
  const alerts = entregasTrabadosAlerts(pedidos, NOW);
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].type, 'entregas-despachado');
  assert.equal(alerts[0].entity_id, 'c');
  assert.deepEqual(alerts[0].link, { view: 'entregas', codigo: 12 });
  assert.match(alerts[1].title, /impreso hace 5 días hábiles/);
});

test('Campanita: los trabados solo los ve depósito/expedición/admin y abren el pedido', () => {
  const alerts = [{ type: 'entregas-impreso', entity_id: 'a', severity: 'media', title: 'Trabado', link: { view: 'entregas', codigo: 10 }, first_seen: '2026-12-04' }];
  assert.equal(buildNotifications({ today: '2026-12-04', alerts }).length, 0);
  const [item] = buildNotifications({ today: '2026-12-04', alerts, entregasTrabados: true });
  assert.equal(item.group, 'Entregas');
  assert.equal(item.kind, 'action');
  assert.equal(item.entregasHash, '#/p/10');
});

test('Plan de Trello: los trabados de Entregas no entran', () => {
  const plan = planItems([{ type: 'entregas-impreso', entity_id: 'a', severity: 'alta', title: 'x', first_seen: '2026-12-01' }], NOW);
  assert.equal(plan.items.length, 0);
});
