// 09/12 (Felipe): ajuste por TC opcional, cliente (no librador) en cheques, tarjeta de cobranza con U$S y tipo de cheque,
// apertura de caja contra el cierre anterior y dólares de caja «U$S».
import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustePorDefecto, aperturaDeCaja, armarBorrador, AVISO_DIFERENCIA_APERTURA, resumenCobro, textoContabilium, ultimosCierres } from '../src/cobros-logic.mjs';
import { quienDelCheque } from '../src/cheque-format.mjs';
import { montoLabel } from '../src/mostrador.mjs';

const facturaUsd = { id: 'f1', tipo: 'FCA', numero: '0006-00000001', saldo: 1000, moneda: 'USD', tipo_cambio: 1000, fecha: '2026-11-01' };
const base = { empresa: 'POLIPLAST', cliente: { razonSocial: 'Cliente SA' }, pagos: [{ id: 'p1', tipo: 'transferencia', fecha_operacion: '2026-12-09', importe: 1100000, moneda: 'ARS' }], facturas: [facturaUsd], tipoCambio: 1100, hoy: '2026-12-09' };

test('ajuste por TC: por defecto se aplica si corresponde; destildado queda «acordado con el cliente»', () => {
  const con = armarBorrador(base);
  assert.equal(con.ajuste.corresponde, true);
  assert.equal(con.ajuste.aplicar, true);
  assert.match(textoContabilium(con), /Ajuste por tipo de cambio: NOTA DE DÉBITO/);
  const sin = armarBorrador({ ...base, aplicarAjuste: false });
  assert.equal(sin.ajuste.aplicar, false);
  assert.match(textoContabilium(sin), /Sin ajuste por tipo de cambio \(acordado con el cliente\)/);
  assert.doesNotMatch(textoContabilium(sin), /NOTA DE DÉBITO/);
  // Menos del 3 %: nunca se aplica aunque lo pidan.
  const chico = armarBorrador({ ...base, tipoCambio: 1010, pagos: [{ ...base.pagos[0], importe: 1010000 }], aplicarAjuste: true });
  assert.equal(chico.ajuste.corresponde, false);
  assert.equal(chico.ajuste.aplicar, false);
  assert.doesNotMatch(textoContabilium(chico), /tipo de cambio:/);
});

test('ajustePorDefecto respeta el arreglo del cliente (criterio «no se ajusta»)', () => {
  assert.equal(ajustePorDefecto({ corresponde: true }, ''), true);
  assert.equal(ajustePorDefecto({ corresponde: true }, 'pago'), false);
  assert.equal(ajustePorDefecto({ corresponde: false }, ''), false);
  assert.equal(ajustePorDefecto(null, ''), false);
});

test('cheques: se muestra el cliente del recibo y el librador como dato chico', () => {
  const q = quienDelCheque({ cliente: { razon_social: 'DARIO MANUEL LEGUIZAMON' }, cliente_texto: 'Afric Mare Ocean SRL' }, 'Afric Mare Ocean SRL');
  assert.equal(q.texto, 'DARIO MANUEL LEGUIZAMON');
  assert.equal(q.librador, 'Afric Mare Ocean SRL');
  assert.equal(quienDelCheque({ cliente: [{ razon_social: 'Afric Mare Ocean S.R.L.' }] }, 'AFRIC MARE OCEAN SRL').librador, '');
  const sin = quienDelCheque({ cliente_texto: 'Afric Mare Ocean SRL' }, 'Afric Mare Ocean SRL');
  assert.equal(sin.sinCliente, true);
  assert.equal(sin.texto, 'Sin cliente asignado');
  assert.equal(sin.librador, 'Afric Mare Ocean SRL');
});

test('tarjeta de cobranza: U$S para dólares, cheque físico o e-cheq con la fecha de cobro', () => {
  const r = resumenCobro({ pagos: [{ id: 'a', tipo: 'cheque', moneda: 'ARS', importe: 3000000, fecha_operacion: '2026-12-09', cheques: [{ nro: '86647393', es_electronico: false, fecha_pago: '2027-01-15', librador_nombre: 'Afric Mare Ocean SRL' }] }] });
  assert.equal(r.importe, '$ 3.000.000,00');
  assert.equal(r.medios[0].texto, 'Cheque físico N° 86647393');
  assert.equal(r.medios[0].cobro, 'cobro 15/01/2027');
  assert.equal(r.medios[0].librador, 'Afric Mare Ocean SRL');
  const e = resumenCobro({ pagos: [{ id: 'b', tipo: 'echeq', moneda: 'ARS', importe: 10, cheques: [{ nro: 'E123', fecha_pago: null }] }] });
  assert.equal(e.medios[0].texto, 'E-cheq N° 123');
  assert.equal(e.medios[0].sinFecha, true);
  const u = resumenCobro({ pagos: [{ id: 'c', tipo: 'transferencia', moneda: 'USD', importe: 1500, importe_ars: 2175000 }] });
  assert.equal(u.importe, 'U$S 1.500,00');
  assert.equal(u.equivalente, '= $ 2.175.000,00');
  assert.doesNotMatch(u.importe, /^\$/);
  assert.equal(resumenCobro({ pagos: [{ id: 'd', tipo: 'efectivo', moneda: 'USD', importe: 10 }] }).equivalente, 'falta el tipo de cambio');
});

test('apertura de caja: abre con lo contado en el cierre anterior y avisa si no coincide', () => {
  const ok = aperturaDeCaja({ cierreAnterior: { fecha: '2026-12-08', saldo_contado: 50000 }, aperturaSistema: 50000, contado: '50.000' });
  assert.equal(ok.base, 50000);
  assert.equal(ok.diferenciaConteo, 0);
  assert.equal(ok.aviso, '');
  const mal = aperturaDeCaja({ cierreAnterior: { fecha: '2026-12-08', saldo_contado: 50000 }, aperturaSistema: 50000, contado: '48000' });
  assert.equal(mal.diferenciaConteo, -2000);
  assert.equal(mal.aviso, AVISO_DIFERENCIA_APERTURA);
  const sis = aperturaDeCaja({ cierreAnterior: { fecha: '2026-12-08', saldo_contado: 50000 }, aperturaSistema: 52000 });
  assert.equal(sis.diferenciaSistema, 2000);
  assert.equal(sis.aviso, AVISO_DIFERENCIA_APERTURA);
  const nuevo = aperturaDeCaja({ cierreAnterior: null, aperturaSistema: 1000, contado: '' });
  assert.equal(nuevo.base, 1000);
  assert.equal(nuevo.diferenciaConteo, null);
  const ult = ultimosCierres([{ caja_id: 'a', fecha: '2026-12-05' }, { caja_id: 'a', fecha: '2026-12-08' }, { caja_id: 'b', fecha: '2026-12-01' }]);
  assert.equal(ult.get('a').fecha, '2026-12-08');
  assert.equal(ult.size, 2);
});

test('Mostrador: los dólares de caja se escriben U$S', () => {
  assert.equal(montoLabel(120, 'USD'), 'U$S 120,00');
  assert.match(montoLabel(1500, 'ARS'), /^\$ /);
});
