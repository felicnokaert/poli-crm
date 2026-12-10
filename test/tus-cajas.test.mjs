import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoCajaHoy } from '../src/cobros-logic.mjs';
import { HOME_BLOCKS, visibleBlockIds } from '../src/home-layout.mjs';

test('cerró ayer con 63.000 y abrió hoy con lo mismo: sin aviso', () => {
  const r = estadoCajaHoy({ saldo: { apertura: 63000, cierre: 70000 }, anterior: { fecha: '2026-12-09', saldo_contado: 63000 }, apertura: { contado: 63000 } });
  assert.equal(r.estado, 'abierta');
  assert.deepEqual(r.cerroCon, { fecha: '2026-12-09', monto: 63000 });
  assert.equal(r.abrioCon, 63000);
  assert.equal(r.saldoHoy, 70000);
  assert.equal(r.avisos.length, 0);
});

test('abrió con distinto de lo que cerró: aviso de conteo con la diferencia', () => {
  const r = estadoCajaHoy({ saldo: { apertura: 63000, cierre: 63000 }, anterior: { fecha: '2026-12-09', saldo_contado: 63000 }, apertura: { contado: 60000 } });
  assert.equal(r.avisos[0].tipo, 'conteo');
  assert.equal(r.avisos[0].monto, -3000);
});

test('sin abrir pero el sistema no arranca donde se cerró: aviso de sistema', () => {
  const r = estadoCajaHoy({ saldo: { apertura: 65000, cierre: 65000 }, anterior: { fecha: '2026-12-09', saldo_contado: 63000 } });
  assert.equal(r.estado, 'sin_abrir');
  assert.equal(r.avisos[0].tipo, 'sistema');
  assert.equal(r.avisos[0].monto, 2000);
});

test('cerrada hoy con diferencia y sin cierres anteriores', () => {
  const r = estadoCajaHoy({ saldo: { apertura: 0, cierre: 1000 }, cierreHoy: { saldo_contado: 900, diferencia: -100 } });
  assert.equal(r.estado, 'cerrada');
  assert.equal(r.cerroCon, null);
  assert.equal(r.cerroHoy, 900);
  assert.equal(r.avisos[0].tipo, 'cierre');
});

test('la tarjeta Tus cajas aparece solo a quien tiene cajas', () => {
  assert.ok(HOME_BLOCKS.some((b) => b.id === 'cajas'));
  assert.ok(visibleBlockIds(null, (m) => m === 'cajas').includes('cajas'));
  assert.ok(!visibleBlockIds(null, (m) => m !== 'cajas').includes('cajas'));
});

import { controlMoneda } from '../src/recibos-bandeja.mjs';
test('carga a mano en dólares: equivalente en pesos y aviso si parece pesos', () => {
  assert.deepEqual(controlMoneda({ importe: '1.000', moneda: 'USD', tc: { venta: 1500 } }), { pesos: 1500000, aviso: '' });
  assert.match(controlMoneda({ importe: '850.000', moneda: 'USD', tc: { venta: 1500 } }).aviso, /pesos/);
  assert.match(controlMoneda({ importe: '120', moneda: 'ARS' }).aviso, /dólares/);
  assert.equal(controlMoneda({ importe: '', moneda: 'USD' }).aviso, '');
});
