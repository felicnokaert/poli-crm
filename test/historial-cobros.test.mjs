import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarHistorial, coincide, importeBuscado, puntajePago, unirConApp, clientesQueCoinciden } from '../src/historial-cobros.mjs';

const filas = [
  { fila: 10, fecha: '2026-10-05', cliente: 'SALTAPOR SRL', ref: '00012345', importe: 874672.5, tipo: 'TRANSFERENCIA', cuenta: 'Galicia', recibo: 'RC 0001-00000100', fuente: 'prueba' },
  { fila: 5700, fecha: '2026-10-05', cliente: 'SALTAPOR SRL', ref: '12345', importe: 874672.5, tipo: 'TRANSFERENCIA', cuenta: 'Galicia', fuente: 'real' },
  { fila: 11, fecha: '2026-11-20', cliente: 'Melquis', ref: '3410', importe: 4228125, tipo: 'ECHEQ', cuenta: 'SERCOB', fuente: 'prueba' },
  { fila: 12, fecha: '2026-12-01', cliente: 'Saltapor S.R.L.', ref: '999', importe: 100000, tipo: 'CHEQUE', cuenta: 'Nación', fuente: 'prueba' },
];

test('importe escrito de muchas formas', () => {
  assert.equal(importeBuscado('874.672,50'), 874672.5);
  assert.equal(importeBuscado('$ 1.000.000'), 1000000);
  assert.equal(importeBuscado('1000000,5'), 1000000.5);
  assert.equal(importeBuscado('Saltapor'), null);
});

test('busca por cliente, importe o número, sin repetir lo que está en los dos diarios', () => {
  const r = buscarHistorial(filas, { q: 'saltapor' });
  assert.equal(r.cantidad, 2); // la fila del DIARIO real repetida no cuenta dos veces
  assert.equal(r.filas[0].fecha, '2026-12-01'); // lo más nuevo primero
  assert.equal(buscarHistorial(filas, { q: '874.672,50' }).cantidad, 1);
  assert.equal(buscarHistorial(filas, { q: '3410' }).filas[0].cliente, 'Melquis');
  assert.equal(buscarHistorial(filas, { desde: '2026-11-01' }).cantidad, 2);
  assert.equal(buscarHistorial(filas, { cuenta: 'sercob' }).cantidad, 1);
  assert.ok(coincide(filas[0], 'saltapor galicia'));
  assert.ok(!coincide(filas[0], 'saltapor nacion'));
});

test('lo cargado en la app que el diario ya tiene no se repite; lo que falta se marca', () => {
  const out = unirConApp([filas[0]], [
    { id: 'a', fecha: '2026-10-06', referencia: '12345', importe: 874672.5, cliente: 'SALTAPOR' },
    { id: 'b', fecha: '2026-12-09', referencia: '777', importe: 50000, cliente: 'SALTAPOR' },
  ]);
  assert.equal(out.length, 2);
  assert.ok(out.find((f) => f.origen === 'diario').enApp);
  assert.equal(out.find((f) => f.origen === 'app').id, 'b');
});

test('Saltapor: le facturamos hace 34 días y no pagó → rojo', () => {
  const p = puntajePago({ deudas: [{ tipo: 'FCA', numero: '0006-00011500', fecha: '2026-11-06', left: 500000 }], today: '2026-12-10' });
  assert.equal(p.color, 'rojo');
  assert.equal(p.estado, 'Atrasado');
  assert.match(p.motivos[0], /hace 34 días/);
});

test('puntaje: al día es verde, la mitad del plazo amarillo, suele pagar tarde rojo, sin datos gris', () => {
  assert.equal(puntajePago({ deudas: [{ fecha: '2026-12-05', left: 1 }], habito: { dias: 12, n: 6 }, today: '2026-12-10' }).color, 'verde');
  assert.equal(puntajePago({ deudas: [{ fecha: '2026-11-20', left: 1 }], today: '2026-12-10' }).color, 'amarillo');
  assert.equal(puntajePago({ deudas: [], habito: { dias: 60, n: 4 }, today: '2026-12-10' }).color, 'rojo');
  assert.equal(puntajePago({ deudas: [], habito: null, today: '2026-12-10' }).color, 'gris');
  // lo anterior al corte, Mercado Libre y lo ya pagado no cuentan
  assert.equal(puntajePago({ deudas: [{ fecha: '2025-10-01', left: 9, old: true }, { fecha: '2026-10-01', left: 9, ml: true }, { fecha: '2026-10-01', left: 0 }], today: '2026-12-10' }).color, 'gris');
});

test('clientes que coinciden con lo buscado', () => {
  const lista = [{ cliente: 'SALTAPOR SRL' }, { cliente: 'Melquis' }];
  assert.equal(clientesQueCoinciden(lista, 'saltapor').length, 1);
  assert.equal(clientesQueCoinciden(lista, '874672').length, 0);
});

import { puntajeCliente, puntajeFidelidad, puntosFactura, tramoDe, fechasDePago, limpiarAjuste } from '../src/historial-cobros.mjs';

const HOY = '2026-12-10';
const saltaporCompras = { primera_compra: '2025-10-17', ultima_compra: '2026-11-06', compras_12m: 3 };

test('puntaje 1-100: Saltapor real (34 días sin pagar, FCA anulada por NC, una pagada sin fecha) queda en rojo y explica cada factura', () => {
  const p = puntajeCliente({
    comprobantes: [
      { id: 1, tipo: 'FCA', numero: '0003-00001158', fecha: '2026-01-07', total: 26547.4, saldo: 0, synced_at: '2026-10-21' },
      { id: 2, tipo: 'FCA', numero: '0003-00001159', fecha: '2026-01-07', total: 26547.4, saldo: 0, synced_at: '2026-10-21' },
      { id: 3, tipo: 'NCA', numero: '0003-00000135', fecha: '2026-01-21', total: -26547.4, saldo: 0, asociado: '2' },
      { id: 4, tipo: 'FCA', numero: '0003-00001792', fecha: '2026-11-06', total: 2597.27, saldo: 2597.27 },
    ],
    compras: saltaporCompras, today: HOY,
  });
  assert.ok(p.puntaje >= 1 && p.puntaje < 40, `puntaje ${p.puntaje}`);
  assert.equal(p.color, 'rojo');
  assert.ok(p.facturas.some((f) => /0003-00001792.*sin pagar hace 34 días/.test(f.texto)));
  assert.ok(p.facturas.some((f) => /0003-00001158.*no sabemos cuándo/.test(f.texto)));
  assert.ok(!p.facturas.some((f) => /00001159/.test(f.texto))); // anulada por su nota de crédito
});

test('la fecha del pago es la del cobro, no la del recibo hecho tarde', () => {
  // factura del 30/10, pagó el 31/10, el recibo se hizo el 20/11: el cliente es cumplidor
  const f = { tipo: 'FCA', numero: 'X', fecha: '2026-10-30', total: 1000, saldo: 0, synced_at: '2026-11-20' };
  const p = puntajeCliente({ comprobantes: [f], cobros: [{ fecha: '2026-10-31', importe: 1000 }], today: HOY });
  assert.equal(p.partes.pago, 100);
  assert.match(p.facturas[0].texto, /pagó a los 1 días \(cobro del 31\/10\)/);
  const m = fechasDePago([f], [{ fecha: '2026-10-20', importe: 1000 }, { fecha: '2026-11-02', importe: 999 }]);
  assert.equal(m.get(f).fecha, '2026-11-02'); // el cobro anterior a la factura no cuenta
});

test('cliente fidelizado que paga tarde (Anselmo) no cae en rojo; el ajuste por el trato suma', () => {
  const comprobantes = [
    { tipo: 'FCA', numero: '1', fecha: '2026-09-01', total: 100, saldo: 0 },
    { tipo: 'FCA', numero: '2', fecha: '2026-10-01', total: 100, saldo: 0 },
  ];
  const cobros = [{ fecha: '2026-10-21', importe: 100 }, { fecha: '2026-11-20', importe: 100 }]; // 50 días cada una
  const fiel = { primera_compra: '2018-01-01', ultima_compra: '2026-12-01', compras_12m: 14 };
  const p = puntajeCliente({ comprobantes, cobros, compras: fiel, today: HOY });
  assert.ok(p.puntaje >= 60, `puntaje ${p.puntaje}`);
  const con = puntajeCliente({ comprobantes, cobros, compras: fiel, ajuste: { puntos: 10, nota: 'recontra fidelizado' }, today: HOY });
  assert.equal(con.puntaje, Math.min(100, p.puntaje + 10));
  assert.ok(con.motivos.some((m) => /recontra fidelizado/.test(m)));
});

test('tramos, puntos por factura, fidelidad y ajuste limpio', () => {
  assert.equal(tramoDe(39).color, 'rojo'); assert.equal(tramoDe(40).estado, 'Atento'); assert.equal(tramoDe(60).estado, 'Bueno'); assert.equal(tramoDe(85).estado, 'Excelente');
  assert.equal(puntosFactura({ dias: 30, pagada: false }), 100);
  assert.equal(puntosFactura({ dias: 34, pagada: false }), 30);
  assert.equal(puntosFactura({ dias: 40, pagada: true }), 70);
  assert.equal(puntajeFidelidad(null, HOY), null);
  assert.equal(puntajeFidelidad({ primera_compra: '2015-01-01', ultima_compra: '2026-12-01', compras_12m: 20 }, HOY).puntaje, 100);
  assert.deepEqual(limpiarAjuste({ puntos: 50, nota: '  muy  bueno ' }, 'a@b', 't'), { puntos: 20, nota: 'muy bueno', por: 'a@b', at: 't' });
  assert.equal(puntajeCliente({ today: HOY }).estado, 'Sin datos');
});
