// 05/12 (testeo, OK de Felipe): Fichero cruzado con vacaciones y licencias, datos que faltan en los legajos, avisos por
// mail sin perder lo no guardado, mail del Fichero en un solo lugar y Rutina para todo el equipo.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { contextoRrhh, legajoDeFichero, mailDia, reporteDia } from '../src/fichero.mjs';
import { cuilValido, datosQueFaltan } from '../src/rrhh-org.mjs';
import { setPurpose } from '../src/my-routine.mjs';
import { alertsView } from '../src/mail-alerts.mjs';
import { arToday } from '../src/ar-date.mjs';

afterEach(cleanup);

const LEGAJOS = [
  { id: 'l1', nombre: 'Juan Manuel', nombre_completo: 'URSUA JUAN MANUEL', estado: 'activo', ingreso_real: '2026-06-22' },
  { id: 'l2', nombre: 'Diego', nombre_completo: 'CNOKAERT DIEGO RAUL', estado: 'activo', ingreso_real: '2025-03-17' },
  { id: 'l3', nombre: 'Juan Diego Cnokaert', nombre_completo: 'CNOKAERT JUAN DIEGO', estado: 'baja', baja_fecha: '2026-11-30' },
  { id: 'l4', nombre: 'Jeremías', nombre_completo: 'RARIS JEREMIAS OMAR', estado: 'activo', ingreso_real: '2025-01-20' },
  { id: 'l5', nombre: 'Facundo', nombre_completo: 'LEONELLI FACUNDO', estado: 'activo', ingreso_real: '2026-12-02' },
  { id: 'l6', nombre: 'Juan', nombre_completo: null, estado: 'activo' },
];

test('Fichero ↔ legajo por nombre: todas las palabras, gana el activo y si hay duda no cruza', () => {
  assert.equal(legajoDeFichero({ id: 'U004', nombre: 'Juan Ursua' }, LEGAJOS)?.id, 'l1');
  assert.equal(legajoDeFichero({ id: 'U002', nombre: 'Diego Cnokaert' }, LEGAJOS)?.id, 'l2', 'el activo antes que el dado de baja');
  assert.equal(legajoDeFichero({ id: 'U005', nombre: 'Jeremias Raris' }, LEGAJOS)?.id, 'l4', 'sin acentos');
  assert.equal(legajoDeFichero({ id: 'U9', nombre: 'Juan' }, LEGAJOS), null, 'dos activos con «Juan»: no cruza');
  assert.equal(legajoDeFichero({ id: 'U9', nombre: 'Pedro Gómez' }, LEGAJOS), null);
  assert.equal(legajoDeFichero({ id: 'U9', nombre: 'cualquiera' }, [{ id: 'x', nombre: 'Otro', fichero_id: 'U9' }])?.id, 'x', 'columna de vínculo primero');
});

test('contextoRrhh: V y L solo aprobadas, fuera antes del ingreso y después de la baja', () => {
  const rrhh = contextoRrhh({
    legajos: LEGAJOS,
    vacaciones: [{ legajo_id: 'l1', desde: '2026-12-01', hasta: '2026-12-03', estado: 'aprobada' }, { legajo_id: 'l4', desde: '2026-12-01', hasta: '2026-12-03', estado: 'pedida' }],
    licencias: [{ legajo_id: 'l2', desde: '2026-11-28', hasta: null, estado: 'aprobada', tipo: 'enfermedad' }],
  });
  assert.equal(rrhh.dia({ id: 'U004', nombre: 'Juan Ursua' }, '2026-12-02').marca, 'V');
  assert.equal(rrhh.dia({ id: 'U004', nombre: 'Juan Ursua' }, '2026-12-04').marca, '');
  assert.equal(rrhh.dia({ id: 'U005', nombre: 'Jeremias Raris' }, '2026-12-02').marca, '', 'pedida no cuenta');
  const lic = rrhh.dia({ id: 'U002', nombre: 'Diego Cnokaert' }, '2026-12-10');
  assert.equal(lic.marca, 'L', 'licencia sin fecha de fin sigue');
  assert.match(lic.detalle, /enfermedad/);
  assert.equal(rrhh.dia({ id: 'U007', nombre: 'Facundo Leonelli' }, '2026-12-01').fuera, true, 'antes del ingreso');
  assert.equal(rrhh.dia({ id: 'U007', nombre: 'Facundo Leonelli' }, '2026-12-02').fuera, false);
  assert.equal(contextoRrhh().dia({ id: 'U1', nombre: 'Juan Ursua' }, '2026-12-02').marca, '', 'sin permiso de RRHH: vacío');
});

test('reporte del día: quien está de vacaciones no figura como «no fichó» y el mail lo dice aparte', () => {
  const filas = [
    { fecha: '2026-12-01', hora: '08:00:00', at: '2026-12-01T11:00:00Z', usuario_id: 'U004', nombre: 'Juan Ursua', tipo: 'Entrada' },
    { fecha: '2026-12-01', hora: '08:00:00', at: '2026-12-01T11:00:00Z', usuario_id: 'U005', nombre: 'Jeremias Raris', tipo: 'Entrada' },
    { fecha: '2026-12-02', hora: '08:00:00', at: '2026-12-02T11:00:00Z', usuario_id: 'U002', nombre: 'Diego Cnokaert', tipo: 'Entrada' },
  ];
  const rrhh = contextoRrhh({ legajos: LEGAJOS, vacaciones: [{ legajo_id: 'l1', desde: '2026-12-02', hasta: '2026-12-03', estado: 'aprobada' }] });
  const sin = reporteDia(filas, '2026-12-02');
  assert.deepEqual(sin.noFicharon.map((p) => p.nombre), ['Jeremias Raris', 'Juan Ursua']);
  const con = reporteDia(filas, '2026-12-02', undefined, { rrhh });
  assert.deepEqual(con.noFicharon.map((p) => p.nombre), ['Jeremias Raris']);
  assert.deepEqual(con.ausentes.map((p) => p.nombre), ['Juan Ursua']);
  assert.match(mailDia(con).body, /De vacaciones, licencia o día libre: Juan Ursua \(vacaciones\)/);
});

test('legajos: CUIL con dígito verificador y datos que faltan', () => {
  assert.equal(cuilValido('30-71576484-5'), true);
  assert.equal(cuilValido('30715764846'), false);
  assert.equal(cuilValido('20-1234'), false);
  assert.deepEqual(datosQueFaltan({ estado: 'activo' }), ['sin CUIL', 'sin fecha de ingreso', 'sin fecha de nacimiento']);
  assert.deepEqual(datosQueFaltan({ estado: 'activo', cuil: '30715764846', ingreso_recibo: '2024-01-01', fecha_nacimiento: '1990-01-01' }), ['CUIL inválido']);
  assert.deepEqual(datosQueFaltan({ estado: 'activo', cuil: '30-71576484-5', ingreso_real: '2024-01-01', fecha_nacimiento: '1990-01-01' }), []);
  assert.deepEqual(datosQueFaltan({ estado: 'baja' }), ['dado de baja sin fecha de baja']);
  assert.deepEqual(datosQueFaltan({ estado: 'baja', baja_fecha: '2026-11-30' }), []);
});

test('Fichero: calendario con «V» en gris y sin falta antes del ingreso; el mail se cambia en Avisos por mail', async () => {
  const { Fichero } = await loadJsxModule('src/Fichero.jsx');
  const mes = arToday().slice(0, 7);
  const filas = [{ id: '1', fecha: `${mes}-01`, hora: '08:00:00', at: `${mes}-01T11:00:00Z`, usuario_id: 'U004', nombre: 'Juan Ursua', tipo: 'Entrada' }];
  const rrhh = { legajos: LEGAJOS.map((l) => (l.id === 'l1' ? { ...l, ingreso_real: '2020-01-01' } : l)), vacaciones: [{ legajo_id: 'l1', desde: `${mes}-02`, hasta: `${mes}-03`, estado: 'aprobada' }], licencias: [] };
  const navs = [];
  const { container } = render(React.createElement(Fichero, { demo: { filas, estado: null, rrhh }, esAdmin: true, onNavigate: (v) => navs.push(v) }));
  fireEvent.click(screen.getByRole('tab', { name: 'Calendario del mes' }));
  const ausentes = container.querySelectorAll('td.fl-ausente');
  assert.equal(ausentes.length, 2);
  assert.equal(ausentes[0].textContent, 'V');
  fireEvent.click(screen.getByRole('tab', { name: 'Horarios y mail' }));
  assert.equal(container.querySelector('input[type="text"]'), null, 'ya no está «A quién» acá');
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar a quién le llega' }));
  assert.deepEqual(navs, ['settings']);
});

test('Avisos por mail: guardar otro aviso no borra lo que se estaba cambiando en este', async () => {
  const { AlertRow } = await loadJsxModule('src/MailAlerts.jsx');
  const alert = alertsView({}).find((item) => item.id === 'fichero');
  const props = { team: [], busy: false, onSave() {}, onReset() {} };
  const { rerender } = render(React.createElement(AlertRow, { ...props, alert }));
  const box = screen.getByRole('checkbox');
  const before = box.checked;
  fireEvent.click(box);
  assert.equal(box.checked, !before);
  rerender(React.createElement(AlertRow, { ...props, alert: { ...alert, para: [...alert.para] } }));
  assert.equal(screen.getByRole('checkbox').checked, !before, 'mismo contenido del servidor: no se pisa');
  rerender(React.createElement(AlertRow, { ...props, alert: { ...alert, activo: !before } }));
  rerender(React.createElement(AlertRow, { ...props, alert: { ...alert, activo: before } }));
  assert.equal(screen.getByRole('checkbox').checked, before, 'si cambió este aviso en el servidor, se toma lo nuevo');
});

test('Rutina para todo el equipo: propósito propio y 3 piedras grandes, sin las lecturas de Felipe', async () => {
  const { Tasks } = await loadJsxModule('src/Tasks.jsx');
  let routine = {};
  const items = [{ id: 't1', title: 'Llamar a Thorne', done: false, priority: 'Alta' }];
  const { rerender } = render(React.createElement(Tasks, { items, onToggle() {}, onOpen() {}, onNew() {}, planChecks: {}, onTogglePlan() {}, personal: false, myRoutine: routine, onMyRoutineChange: (next) => { routine = next; } }));
  fireEvent.click(screen.getByRole('tab', { name: 'Rutina' }));
  assert.ok(screen.getByText('Las 3 piedras grandes de hoy'));
  assert.equal(screen.queryByText(/síntesis de 6 libros/), null);
  assert.equal(screen.queryByText(/Importar plan de Trello/), null);
  fireEvent.click(screen.getByRole('button', { name: 'Sumar el mío' }));
  assert.equal(screen.queryByLabelText(/Propósito de Poliplast/), null, 'el de la empresa no se edita');
  fireEvent.change(screen.getByLabelText(/Mi propósito/), { target: { value: 'Que cada cliente vuelva' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(routine.purpose, 'Que cada cliente vuelva');
  rerender(React.createElement(Tasks, { items, onToggle() {}, onOpen() {}, onNew() {}, planChecks: {}, onTogglePlan() {}, personal: false, myRoutine: routine, onMyRoutineChange: (next) => { routine = next; } }));
  assert.ok(screen.getByText(/Mío: Que cada cliente vuelva/));
  assert.equal(setPurpose({ blocks: [] }, '  hola   mundo ', 't').purpose, 'hola mundo');
});

test('duplicadosFichero: la misma persona con dos usuarios (aunque cambie el orden o los acentos)', async () => {
  const { duplicadosFichero } = await import('../src/fichero.mjs');
  const filas = [
    { usuario_id: 'U003', nombre: 'Marcos Giaimo', at: '2026-12-01T11:00:00Z' },
    { usuario_id: 'U009', nombre: 'giaimo marcos', at: '2026-12-07T11:00:00Z' },
    { usuario_id: 'U005', nombre: 'Jeremías Raris', at: '2026-12-07T11:00:00Z' },
    { usuario_id: 'U005', nombre: 'Jeremias Raris', at: '2026-12-06T11:00:00Z' },
  ];
  const d = duplicadosFichero(filas);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].ids, ['U003', 'U009']);
  assert.equal(d[0].ultima, '2026-12-07T11:00:00Z');
  assert.deepEqual(duplicadosFichero([]), []);
});

test('usuariosCompartidos: un mismo usuario con nombres de personas distintas (caso U005 de agosto)', async () => {
  const { usuariosCompartidos } = await import('../src/fichero.mjs');
  const filas = [
    { usuario_id: 'U005', nombre: 'Jeremías Raris' },
    { usuario_id: 'U005', nombre: 'Jeremias Raris' },
    { usuario_id: 'U005', nombre: 'Marcos Giaimo' },
    { usuario_id: 'U003', nombre: 'Neyen Lanata' },
  ];
  assert.deepEqual(usuariosCompartidos(filas), [{ id: 'U005', nombres: ['Jeremías Raris', 'Marcos Giaimo'] }]);
  assert.deepEqual(usuariosCompartidos([]), []);
});
