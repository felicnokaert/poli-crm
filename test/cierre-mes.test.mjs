import test from 'node:test';
import assert from 'node:assert/strict';
import { autosDelMes, cierreEstado, cleanUmbral, diaDeCierre, mesAnterior, pideAprobacion } from '../src/cierre-mes.mjs';

test('mes anterior y día de cierre (primer hábil, salteando feriados)', () => {
  assert.equal(mesAnterior('2026-12-11'), '2026-11');
  assert.equal(mesAnterior('2027-01-04'), '2026-12');
  assert.equal(diaDeCierre('2026-12', ['2027-01-01']), '2027-01-04');
  assert.equal(diaDeCierre('2026-10'), '2026-11-02');
});

test('estado: automáticos por cantidad de problemas y manuales por tilde', () => {
  const e = cierreEstado({ importes: 0, 'cot-iva': 2, pv: 0 }, { tc: { by: 'a@b', at: 'x' } });
  assert.equal(e.items.find((i) => i.id === 'importes').estado, 'ok');
  assert.equal(e.items.find((i) => i.id === 'cot-iva').estado, 'falta');
  assert.equal(e.items.find((i) => i.id === 'tc').estado, 'ok');
  assert.equal(e.listos, 3);
  assert.equal(e.completo, false);
  assert.equal(cierreEstado({}, {}).items[0].estado, 'sin-dato');
});

test('autos cuenta COT con IVA aparte de los demás graves', () => {
  const amounts = [{ grave: true, checks: [{ id: 'cot-con-iva', grave: true }] }, { grave: true, checks: [{ id: 'signo', grave: true }] }, { grave: false, checks: [{ id: 'iva-raro', grave: false }] }];
  assert.deepEqual(autosDelMes(amounts, [{ likely: 'error', count: 2 }, { likely: 'nuevo', count: 9 }]), { importes: 1, 'cot-iva': 1, pv: 2 });
});

test('aprobación por monto según la moneda', () => {
  const u = cleanUmbral({ ARS: 1000, USD: 10 });
  assert.equal(pideAprobacion({ neto: 1000, moneda: 'ARS' }, u), true);
  assert.equal(pideAprobacion({ neto: 999, moneda: 'ARS' }, u), false);
  assert.equal(pideAprobacion({ neto: 10, moneda: 'USD' }, u), true);
  assert.equal(pideAprobacion({ neto: 99999, moneda: 'ARS', anulada: true }, u), false);
  assert.deepEqual(cleanUmbral({ ARS: -1 }), { ARS: 3000000, USD: 3000 });
});
