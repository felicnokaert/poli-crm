import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanConfig, planTareas, sumarHabiles } from '../lib/tareas-evento.mjs';

test('2 días hábiles saltean el fin de semana', () => {
  assert.equal(sumarHabiles('2026-12-11', 2), '2026-12-15');
  assert.equal(sumarHabiles('2026-12-09', 2), '2026-12-11');
});

test('viene apagado y con los tres eventos', () => {
  const c = cleanConfig({});
  assert.equal(c.enabled, false);
  assert.deepEqual(c.eventos, { presupuesto: true, compra: true, mastin: true });
  assert.equal(cleanConfig({ mastinPara: 'x@gmail.com' }).mastinPara, '');
});

test('arma las tareas de cada evento y cierra las que ya pasaron', () => {
  const config = cleanConfig({ enabled: true, abiertas: { 'evento-presupuesto-viejo': 'u1', 'evento-compra-o1': 'u2' } });
  const { abrir, cerrar } = planTareas({
    config, today: '2026-12-11',
    quotes: [{ id: 'q1', quote_number: 12, owner_id: 'u1', client_name: 'ACME', status: 'enviada', issued_at: '2026-12-11' }, { id: 'q2', owner_id: 'u1', status: 'aceptada' }],
    orders: [{ id: 'o1', supplier: 'Prov', status: 'en_camino', eta: '2026-12-20', created_by: 'u2', invoice_ref: '' }, { id: 'o2', status: 'pedida', eta: '2026-12-20', created_by: 'u2', is_test: true }],
    mastin: [{ id: 'm1', numero: 5, estado: 'facturado', created_by: 'u3' }, { id: 'm2', numero: 6, estado: 'facturado', created_by: 'u3' }],
    remitos: [{ pedido_id: 'm2' }],
  });
  assert.deepEqual(abrir.map((t) => t.externalId).sort(), ['evento-compra-o1', 'evento-mastin-m1', 'evento-presupuesto-q1']);
  assert.equal(abrir.find((t) => t.externalId === 'evento-presupuesto-q1').dueDate, '2026-12-15');
  assert.equal(abrir.find((t) => t.externalId === 'evento-compra-o1').dueDate, '2026-12-20');
  assert.deepEqual(cerrar, [{ externalId: 'evento-presupuesto-viejo', userId: 'u1' }]);
});

test('la casilla configurada recibe los remitos de MAS TIN', () => {
  const { abrir } = planTareas({ config: cleanConfig({ enabled: true }), today: '2026-12-11', mastin: [{ id: 'm1', numero: 5, estado: 'facturado', created_by: 'u3' }], mastinUserId: 'jm' });
  assert.equal(abrir[0].userId, 'jm');
});
