import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPrefs, cleanPrefs, entregasNews } from '../src/notification-prefs.mjs';

const events = [
  { id: 1, tipo: 'estado', a_estado: 'despachado', created_at: '2026-11-30T12:00:00Z', user_email: 'expedicion@grupopoliplast.com.ar', operador: 'Marcos', pedido: { codigo: 28, cliente: 'URBANTEC', vendedor_email: 'brenda@grupopoliplast.com.ar' } },
  { id: 2, tipo: 'archivo', datos: { tipo: 'guia', accion: 'subio' }, created_at: '2026-11-30T12:00:00Z', user_email: 'expedicion@grupopoliplast.com.ar', pedido: { codigo: 29, cliente: 'OTRO', vendedor_email: 'juan@grupopoliplast.com.ar' } },
  { id: 3, tipo: 'comentario', created_at: '2026-11-30T12:00:00Z', user_email: 'brenda@grupopoliplast.com.ar', pedido: { codigo: 28, cliente: 'URBANTEC', vendedor_email: 'brenda@grupopoliplast.com.ar' } },
  { id: 4, tipo: 'estado', a_estado: 'incidencia', created_at: '2026-11-30T12:00:00Z', user_email: 'expedicion@grupopoliplast.com.ar', pedido: { codigo: 30, cliente: 'TERCERO', vendedor_email: 'brenda@grupopoliplast.com.ar' } },
];

test('Entregas: Brenda ve solo SUS pedidos y no lo que hizo ella misma', () => {
  const items = entregasNews(events, { email: 'brenda@grupopoliplast.com.ar', scope: 'mios' });
  assert.deepEqual(items.map((item) => item.id), ['entrega:1', 'entrega:4']);
  assert.match(items[0].title, /#28 URBANTEC: salió/);
  assert.equal(items[1].kind, 'action', 'una incidencia pide acción');
});

test('Entregas: «mío» también es el pedido que cargué yo, aunque el vendedor figure con otro mail', () => {
  const loaded = [{ id: 9, tipo: 'estado', a_estado: 'entregado', created_at: '2026-11-30T12:00:00Z', user_email: 'expedicion@grupopoliplast.com.ar', pedido: { codigo: 31, cliente: 'X', vendedor_email: 'ventas@grupopoliplast.com.ar', created_by: 'uid-brenda' } }];
  assert.equal(entregasNews(loaded, { email: 'brenda@grupopoliplast.com.ar', userId: 'uid-brenda' }).length, 1);
  assert.equal(entregasNews(loaded, { email: 'brenda@grupopoliplast.com.ar', userId: 'otro' }).length, 0);
});

test('Entregas: con «todos los pedidos» ve también los de otros', () => {
  assert.equal(entregasNews(events, { email: 'felipe@grupopoliplast.com.ar', scope: 'todos' }).length, 4);
});

test('cada uno apaga los grupos que no quiere', () => {
  const prefs = cleanPrefs({ off: ['Alertas', 'inventado'], entregas: 'raro' });
  assert.deepEqual(prefs, { off: ['Alertas'], entregas: 'mios', sounds: {} });
  const items = [{ group: 'Alertas' }, { group: 'Tareas' }];
  assert.deepEqual(applyPrefs(items, prefs), [{ group: 'Tareas' }]);
});
