import test from 'node:test';
import assert from 'node:assert/strict';
import { contarPorTipo, esEcheq, filtrarPorTipoCheque, formatoCheque, medioDePago, numeroCheque, resumenTipos } from '../src/cheque-format.mjs';
import { armarBorrador, movimientoAcreditacion, ordenMastin, textoContabilium, whatsappRecibo } from '../src/cobros-logic.mjs';

test('cheque o e-cheq: formato único', () => {
  assert.equal(formatoCheque({ nro: '12345678', es_electronico: true }), 'E-cheq N° 12345678');
  assert.equal(formatoCheque({ nro: '0042', es_electronico: false }), 'Cheque N° 0042');
  assert.equal(formatoCheque({ nro: '', es_electronico: false }), 'Cheque sin número');
  // La E adelante del DIARIO = e-cheq, y no se repite en el número.
  assert.equal(formatoCheque({ nro: 'E12345678' }), 'E-cheq N° 12345678');
  assert.equal(formatoCheque({ nro: 'e-555' }), 'E-cheq N° 555');
  // pagos.tipo = echeq alcanza aunque el cheque no tenga la marca.
  assert.equal(formatoCheque({ nro: '9' }, 'echeq'), 'E-cheq N° 9');
  assert.equal(esEcheq({ nro: 'Esperando' }), false);
  assert.equal(numeroCheque(' E 00123 '), '00123');
});

test('cheque o e-cheq: filtros y conteos separados', () => {
  const lista = [{ nro: '1', es_electronico: true }, { nro: '2' }, { nro: '3', pago: { tipo: 'echeq' } }];
  assert.deepEqual(contarPorTipo(lista), { cheques: 1, echeqs: 2 });
  assert.equal(filtrarPorTipoCheque(lista, 'cheques').length, 1);
  assert.equal(filtrarPorTipoCheque(lista, 'echeqs').length, 2);
  assert.equal(filtrarPorTipoCheque(lista, '').length, 3);
  assert.equal(resumenTipos({ cheques: 2, echeqs: 1 }), '2 cheques y 1 e-cheq');
  assert.equal(medioDePago({ tipo: 'transferencia' }), 'Transferencia');
  assert.equal(medioDePago({ tipo: 'echeq' }), 'E-cheq');
  assert.equal(medioDePago({ tipo: 'cheque', cheques: [{ nro: '9' }, { nro: '10' }] }), 'Cheque N° 9, Cheque N° 10');
});

test('cheque o e-cheq: textos para Contabilium, caja, WhatsApp y MASTIN', () => {
  const b = armarBorrador({
    empresa: 'POLIPLAST', cliente: { razonSocial: 'X' }, hoy: '2026-12-03',
    pagos: [{ id: 'p1', tipo: 'echeq', fecha_operacion: '2026-12-01', importe: 100, moneda: 'ARS' }],
    cheques: [{ pago_id: 'p1', nro: 'E777', banco: 'Galicia', importe: 100, fecha_emision: '2026-12-01', fecha_pago: '2026-12-20' }],
  });
  assert.equal(b.formasDeCobro[0].forma, 'Cheque'); // en Contabilium el e-cheq va como Cheque
  assert.equal(b.formasDeCobro[0].cheque.electronico, true);
  assert.match(textoContabilium(b), /E-cheq N° 777 Galicia/);
  const fisico = armarBorrador({ empresa: 'P', cliente: {}, hoy: '2026-12-03', pagos: [{ tipo: 'cheque', fecha_operacion: '2026-12-01', importe: 5, moneda: 'ARS' }], cheques: [{ nro: '55', importe: 5 }] });
  assert.match(textoContabilium(fisico), /Cheque N° 55/);
  assert.ok(fisico.avisos.some((a) => a.startsWith('Cheque N° 55: falta la fecha de cobro')));
  const mov = movimientoAcreditacion({ cheque: { id: 'c', nro: '8', importe: 10, es_electronico: true }, caja: { id: 'k', moneda: 'ARS' }, fecha: '2026-12-03' });
  assert.equal(mov.mov.descripcion, 'E-cheq N° 8 acreditado');
  assert.match(whatsappRecibo({ nro: 'R1', importe: 10, cheques: [{ nro: '8', es_electronico: true }] }), /con E-cheq N° 8\./);
  const orden = ordenMastin([{ id: 'a', fecha_operacion: '2026-12-01', importe: 10, moneda: 'ARS', tipo: 'cheque', cheques: [{ nro: '4' }] }]);
  assert.equal(orden.items[0].medio, 'Cheque N° 4');
});
