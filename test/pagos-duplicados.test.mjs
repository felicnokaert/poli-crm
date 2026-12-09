import test from 'node:test';
import assert from 'node:assert/strict';
import { esDuplicadoReal, duplicadosReales } from '../src/pagos-duplicados.mjs';

test('tres e-cheq del mismo cliente, mismo importe y emisión, con ID distinto: no son duplicados', () => {
  const pago = { referencia: '4MR2ZQVE3Z82DEZ' };
  const filas = [
    { motivo: 'importe_fecha_cliente', otro_referencia: '0172VG57MRK2KJ3' },
    { motivo: 'importe_fecha_cliente', otro_referencia: 'RZP90R63VOY2EGJ' },
  ];
  assert.deepEqual(duplicadosReales(pago, filas), []);
});

test('mismo importe, fecha y cliente sin número de operación: sigue avisando', () => {
  assert.equal(esDuplicadoReal({ referencia: null }, { motivo: 'importe_fecha_cliente', otro_referencia: 'X1' }), true);
  assert.equal(esDuplicadoReal({ referencia: 'A' }, { motivo: 'importe_fecha_cliente', otro_referencia: null }), true);
});

test('mismo número de operación: siempre avisa', () => {
  assert.equal(esDuplicadoReal({ referencia: 'A' }, { motivo: 'referencia_e_importe', otro_referencia: 'a' }), true);
  assert.equal(esDuplicadoReal({ referencia: 'A' }, { motivo: 'referencia', otro_referencia: 'A' }), true);
});

test('mismo número escrito distinto (mayúsculas, espacios): es el mismo', () => {
  assert.equal(esDuplicadoReal({ referencia: ' abc ' }, { motivo: 'importe_fecha_cliente', otro_referencia: 'ABC' }), true);
});
