import test from 'node:test';
import assert from 'node:assert/strict';
import { conDiaManual, cumpleDelAnio, cumplesDelMes, diaLibreCumple, esDiaLibreCumple, textoDiaLibre } from '../src/rrhh-cumple.mjs';
import { filasAusencias } from '../src/rrhh-calendario.mjs';
import { contextoRrhh, reporteDia } from '../src/fichero.mjs';

// 2026: 08/03 domingo, 10/03 martes, 14/03 sábado, 24/03 feriado (martes).
const FERIADOS = [{ fecha: '2026-03-24', tipo: 'inamovible', nombre: 'Memoria' }, { fecha: '2026-03-23', tipo: 'puente', nombre: 'Puente' }];

test('cumpleaños en día hábil: ese día queda libre solo', () => {
  const info = diaLibreCumple({ fecha_nacimiento: '1990-03-10' }, 2026, FERIADOS);
  assert.equal(info.dia, '2026-03-10');
  assert.equal(info.habil, true);
  assert.equal(info.manual, false);
  assert.equal(textoDiaLibre(info), 'Martes 10/03');
});

test('Felipe 9/12: el sábado NO es día libre (no se trabaja); el puente que se trabaja queda; si se cierra pasa al siguiente', () => {
  const sab = diaLibreCumple({ fecha_nacimiento: '1990-03-14' }, 2026, FERIADOS);
  assert.equal(sab.dia, '');
  assert.match(sab.motivo, /sábado/);
  assert.equal(diaLibreCumple({ fecha_nacimiento: '1990-03-23' }, 2026, FERIADOS).dia, '2026-03-23');
  const cerrado = diaLibreCumple({ fecha_nacimiento: '1990-03-23' }, 2026, FERIADOS, { cerrados: new Set(['2026-03-23']) });
  assert.equal(cerrado.dia, '2026-03-25'); // 24/3 es feriado, el 25 se trabaja
  assert.match(cerrado.motivo, /no se trabaja/);
});

test('de vacaciones el día del cumpleaños: se le suma, pasa al primer día que se trabaja después', () => {
  const info = diaLibreCumple({ fecha_nacimiento: '1990-03-10' }, 2026, FERIADOS, { vacaciones: [{ desde: '2026-03-09', hasta: '2026-03-13' }] });
  assert.equal(info.dia, '2026-03-16');
  assert.match(info.motivo, /vacaciones/);
});

test('cumpleaños en domingo: ese año no hay día libre', () => {
  const info = diaLibreCumple({ fecha_nacimiento: '1985-03-08' }, 2026, FERIADOS);
  assert.equal(info.dia, '');
  assert.match(info.motivo, /domingo/);
});

test('cumpleaños en feriado: ese año no hay día libre', () => {
  const info = diaLibreCumple({ fecha_nacimiento: '1985-03-24' }, 2026, FERIADOS);
  assert.equal(info.dia, '');
  assert.match(info.motivo, /feriado/);
});

test('cambiado a mano por RRHH: manda el día elegido, solo ese año', () => {
  const talles = conDiaManual({ remera: 'L' }, 2026, '2026-03-13');
  assert.deepEqual(talles, { remera: 'L', cumpleLibre: { 2026: '2026-03-13' } });
  const legajo = { fecha_nacimiento: '1990-03-10', talles };
  const info = diaLibreCumple(legajo, 2026, FERIADOS);
  assert.equal(info.dia, '2026-03-13');
  assert.equal(info.manual, true);
  assert.match(textoDiaLibre(info), /cambiado por RRHH/);
  assert.equal(esDiaLibreCumple(legajo, '2026-03-10', FERIADOS), false);
  assert.equal(esDiaLibreCumple(legajo, '2026-03-13', FERIADOS), true);
  assert.equal(diaLibreCumple(legajo, 2027, []).dia, '2027-03-10'); // el otro año sigue automático
  // También se puede dar un día aunque el cumpleaños cayó domingo.
  assert.equal(diaLibreCumple({ fecha_nacimiento: '1985-03-08', talles: { cumpleLibre: { 2026: '2026-03-09' } } }, 2026, FERIADOS).dia, '2026-03-09');
  // Volver al automático borra la marca.
  assert.deepEqual(conDiaManual(talles, 2026, ''), { remera: 'L' });
});

test('año 1900 = año desconocido: se usan solo día y mes', () => {
  assert.equal(cumpleDelAnio('1900-03-10', 2026), '2026-03-10');
  assert.equal(diaLibreCumple({ fecha_nacimiento: '1900-03-10' }, 2026, FERIADOS).dia, '2026-03-10');
  assert.equal(cumpleDelAnio('2000-02-29', 2026), '2026-02-28');
  assert.equal(cumpleDelAnio('', 2026), '');
});

test('cumplesDelMes: solo activos y solo los del mes', () => {
  const legajos = [
    { id: 'a', fecha_nacimiento: '1990-03-10', estado: 'activo' },
    { id: 'b', fecha_nacimiento: '1990-03-10', estado: 'baja' },
    { id: 'c', fecha_nacimiento: '1990-04-10', estado: 'activo' },
    { id: 'd', fecha_nacimiento: '1985-03-08', estado: 'activo' },
  ];
  const m = cumplesDelMes(legajos, '2026-03', FERIADOS);
  assert.deepEqual([...m.keys()], ['a']);
});

test('calendario de vacaciones: marca el día de cumpleaños sin pisar vacaciones', () => {
  const legajos = [{ id: 'a', nombre: 'Ana', sector: 'Ventas', fecha_nacimiento: '1990-03-10' }, { id: 'b', nombre: 'Beto', sector: 'Ventas', fecha_nacimiento: '1990-03-11' }];
  const vacaciones = [{ legajo_id: 'b', desde: '2026-03-09', hasta: '2026-03-14', estado: 'aprobada' }];
  const filas = filasAusencias({ mes: '2026-03', legajos, vacaciones, feriados: FERIADOS });
  const ana = filas.find((f) => f.persona.id === 'a');
  assert.equal(ana.celdas[9].tipo, 'cumple');
  assert.equal(ana.dias, 1);
  assert.equal(filas.find((f) => f.persona.id === 'b').celdas[10].tipo, 'vac');
  // Sin feriados (como antes) no se marca.
  assert.equal(filasAusencias({ mes: '2026-03', legajos }).find((f) => f.persona.id === 'a').celdas[9], null);
});

test('Fichero: el día de cumpleaños no cuenta como «no fichó»', () => {
  const legajos = [{ id: 'L1', nombre: 'Ana', estado: 'activo', fecha_nacimiento: '1990-03-10', ingreso_real: '2020-01-01' }];
  const rrhh = contextoRrhh({ legajos, feriados: FERIADOS });
  assert.deepEqual(rrhh.dia({ id: 'U1', nombre: 'Ana' }, '2026-03-10'), { marca: 'C', detalle: 'día de cumpleaños', fuera: false });
  assert.equal(rrhh.dia({ id: 'U1', nombre: 'Ana' }, '2026-03-11').marca, '');
  const filas = [{ fecha: '2026-03-09', hora: '08:00', at: '2026-03-09T11:00:00Z', usuario_id: 'U1', nombre: 'Ana', tipo: 'Entrada' }];
  const rep = reporteDia(filas, '2026-03-10', undefined, { rrhh });
  assert.equal(rep.noFicharon.length, 0);
  assert.equal(rep.ausentes[0].detalle, 'día de cumpleaños');
});
