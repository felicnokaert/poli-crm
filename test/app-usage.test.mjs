import test from 'node:test';
import assert from 'node:assert/strict';
import { resumenUso } from '../src/app-usage.mjs';

test('uso de la app: días por persona y módulo, y lo que nadie abrió', () => {
  const rows = [
    { email: 'Nahuel@x.com', dia: '2026-12-08', modulo: 'mastin', veces: 3 },
    { email: 'nahuel@x.com', dia: '2026-12-09', modulo: 'mastin', veces: 1 },
    { email: 'nahuel@x.com', dia: '2026-12-09', modulo: 'recibos', veces: 1 },
    { email: 'juan@x.com', dia: '2026-10-01', modulo: 'sales', veces: 1 },
  ];
  const r = resumenUso(rows, [{ id: 'mastin', label: 'MAS TIN' }, { id: 'recibos', label: 'Cobros' }, { id: 'sales', label: 'Ventas' }], { hoy: '2026-12-09', nombres: { 'nahuel@x.com': 'Nahuel' } });
  assert.equal(r.personas.length, 1);
  assert.equal(r.personas[0].nombre, 'Nahuel');
  assert.equal(r.personas[0].diasActivo, 2);
  assert.deepEqual(r.personas[0].modulos.map((m) => [m.label, m.dias]), [['MAS TIN', 2], ['Cobros', 1]]);
  assert.deepEqual(r.sinUso, ['Ventas']);
});
