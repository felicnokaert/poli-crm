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
