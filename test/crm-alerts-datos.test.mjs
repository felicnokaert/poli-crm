import test from 'node:test';
import assert from 'node:assert/strict';
import { groupAlerts, esDeDatos } from '../src/crm-alerts.mjs';
import { sobranPendientes } from '../lib/mesa-chica.mjs';

test('9/12: los avisos de datos van aparte y no cuentan como «para hacer»', () => {
  const rows = [
    { type: 'entregas-impreso', severity: 'alta', title: 'a', first_seen: '2026-12-01' },
    { type: 'precio-raro-contabilium', severity: 'alta', title: 'b', first_seen: '2026-12-01' },
    { type: 'ml-desc', severity: 'baja', title: 'c', first_seen: '2026-12-01' },
    { type: 'shopify-pedido', severity: 'baja', title: 'd', first_seen: '2026-12-01' },
  ];
  const g = groupAlerts(rows, Date.parse('2026-12-09'));
  assert.equal(g.accion, 2);
  assert.equal(g.datos.length, 2);
  assert.equal(g.alta.length, 1);
  assert.ok(esDeDatos({ type: 'tc-distinto' }) && !esDeDatos({ type: 'full-reponer' }));
});

test('9/12: tope de 10 propuestas pendientes (se quedan las de prioridad alta y las más nuevas)', () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({ id: i, prioridad: i === 12 ? 'alta' : 'media', creado: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  const sobran = sobranPendientes(rows);
  assert.equal(sobran.length, 3);
  assert.ok(!sobran.some((r) => r.id === 12));
  assert.deepEqual(sobran.map((r) => r.id).sort((a, b) => a - b), [0, 1, 2]);
});
