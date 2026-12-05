import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { antiguedad, contarDias, corresponden, hastaPara, inicioValido, obligatorios, revisarPedido, saldo, superposiciones, diasPorEpoca } from '../src/rrhh-vacaciones.mjs';
import { arbol, creaCirculo, grupos, layout, organigramaSvg, roles } from '../src/rrhh-org.mjs';
import { withRrhh } from '../src/rrhh-nav.mjs';
import { FALLBACK } from '../lib/feriados.mjs';

const feriados2026 = obligatorios(FALLBACK[2026]);

test('RRHH: antigüedad al 31/12 por fecha, sin YEARFRAC', () => {
  assert.deepEqual(antiguedad('2015-01-01', 2023).anios, 9); // del 1/1/2015 al 31/12/2023 inclusive
  assert.equal(antiguedad('2023-12-31', 2023).dias, 1);
  assert.equal(antiguedad('2024-07-01', 2024).meses, 6);
  assert.equal(antiguedad('2027-01-10', 2026).antesDeIngresar, true);
  assert.equal(antiguedad('', 2026), null);
});

test('RRHH: días que corresponden (LCT + CCT 797/22)', () => {
  assert.equal(corresponden({ ingreso: '2026-01-05', periodo: 2026 }).dias, 14); // 11 meses
  assert.equal(corresponden({ ingreso: '2024-12-31', periodo: 2026 }).dias, 17); // 2 años justos: mínimo del convenio
  assert.equal(corresponden({ ingreso: '2024-12-31', periodo: 2026, convenio: 'fuera de convenio' }).dias, 14);
  assert.equal(corresponden({ ingreso: '2025-01-02', periodo: 2026 }).dias, 14); // le falta un día para 2 años
  assert.equal(corresponden({ ingreso: '2022-01-01', periodo: 2026 }).dias, 17); // 5 años justos: todavía no «más de 5»
  assert.equal(corresponden({ ingreso: '2021-12-31', periodo: 2026 }).dias, 21); // 5 años y 1 día
  const diez = corresponden({ ingreso: '2015-01-01', periodo: 2026 });
  assert.equal(diez.dias, 28);
  assert.equal(diez.tipo, 'corridos');
  assert.equal(corresponden({ ingreso: '2000-01-01', periodo: 2026 }).dias, 35);
  // Menos de 6 meses: 1 día cada 20 trabajados (lunes a viernes sin feriados).
  const prop = corresponden({ ingreso: '2026-10-01', periodo: 2026, feriados: feriados2026 });
  assert.equal(prop.proporcional, true);
  assert.ok(prop.dias >= 3 && prop.dias <= 3, `proporcional ${prop.dias}`);
  assert.equal(corresponden({ ingreso: '2026-07-01', periodo: 2026 }).dias, 14); // 6 meses justos al 31/12
  assert.equal(corresponden({ ingreso: '2026-07-02', periodo: 2026 }).proporcional, true);
});

test('RRHH: hábiles sin domingos ni feriados obligatorios; los puentes cuentan', () => {
  assert.ok(!feriados2026.has('2026-12-07')); // puente turístico: hábil para el convenio
  assert.ok(feriados2026.has('2026-12-08'));
  // Lunes 7/12 a sábado 12/12/2026: 6 días, menos el 8 (feriado) = 5.
  assert.equal(contarDias('2026-12-07', '2026-12-12', 'habiles', feriados2026), 5);
  assert.equal(contarDias('2026-12-07', '2026-12-13', 'corridos'), 7);
  assert.equal(hastaPara('2026-12-07', 5, 'habiles', feriados2026), '2026-12-12');
  assert.equal(hastaPara('2026-12-07', 6, 'habiles', feriados2026), '2026-12-14'); // salta el domingo 13
});

test('RRHH: empiezan un lunes o el siguiente hábil si el lunes es feriado', () => {
  assert.equal(inicioValido('2026-12-14', feriados2026).ok, true);
  assert.equal(inicioValido('2026-12-15', feriados2026).ok, false);
  assert.equal(inicioValido('2026-12-15', feriados2026).sugerida, '2026-12-21');
  // Lunes 16/2/2026 y martes 17 son carnaval: empiezan el miércoles 18.
  assert.equal(inicioValido('2026-02-16', feriados2026).ok, false);
  assert.equal(inicioValido('2026-02-18', feriados2026).ok, true);
});

test('RRHH: recargo de mayo a septiembre y fraccionamiento', () => {
  assert.deepEqual(diasPorEpoca('2026-04-27', '2026-05-09', 'habiles', feriados2026), { mayoSep: 7, dicFeb: 0 });
  const legajo = { id: 'a', ingreso_real: '2020-01-01', convenio: 'CCT 797/22', sector: 'Ventas' };
  const items = [
    { legajo_id: 'a', periodo: 2026, desde: '2027-05-03', hasta: '2027-05-15', dias: 11, estado: 'aprobada' },
    { legajo_id: 'a', periodo: 2026, desde: '2027-03-01', hasta: '2027-03-06', dias: 6, estado: 'aprobada' },
  ];
  const s = saldo({ legajo, periodo: 2026, items, hoy: '2026-12-03' });
  assert.equal(s.total, 21);
  assert.equal(s.enProximas, 17);
  assert.equal(s.pendientes, 4);
  assert.ok(s.avisos.some((a) => /diciembre y febrero/.test(a.texto)));
  assert.ok(s.avisos.some((a) => /15 %/.test(a.texto)));
});

test('RRHH: saldo con ajuste a mano, arrastre y aviso de vencimiento', () => {
  const legajo = { id: 'b', ingreso_real: '2025-03-17', convenio: 'CCT 797/22' };
  const items = [{ legajo_id: 'b', periodo: 2025, dias: 10, estado: 'aprobada' }];
  const s = saldo({ legajo, periodo: 2025, items, ajuste: { corresponden: 12, arrastre: 2 }, hoy: '2027-01-10' });
  assert.equal(s.total, 14);
  assert.equal(s.tomadas, 10);
  assert.equal(s.pendientes, 4);
  assert.ok(s.avisos.some((a) => a.nivel === 'alta')); // 5/12: las del 2025 se toman en 2026 (año calendario)
  const enAnio = saldo({ legajo, periodo: 2025, items, ajuste: { corresponden: 12, arrastre: 2 }, hoy: '2026-05-10' });
  assert.ok(!enAnio.avisos.some((a) => a.nivel === 'alta'));
  const recibo = saldo({ legajo: { id: 'c', ingreso_real: '2015-01-01', ingreso_recibo: '2024-01-01' }, periodo: 2026, hoy: '2026-12-03', base: 'recibo' });
  assert.equal(recibo.total, 17);
});

test('RRHH: superposición en el mismo sector y revisión de pedidos', () => {
  const legajos = [{ id: 'a', nombre: 'Ana', sector: 'Ventas' }, { id: 'b', nombre: 'Beto', sector: 'Ventas' }, { id: 'c', nombre: 'Caro', sector: 'Depósito Villa Domínico' }];
  const items = [
    { id: '1', legajo_id: 'a', desde: '2027-01-04', hasta: '2027-01-15', estado: 'aprobada' },
    { id: '2', legajo_id: 'c', desde: '2027-01-04', hasta: '2027-01-15', estado: 'aprobada' },
    { id: '3', legajo_id: 'b', desde: '2027-01-11', hasta: '2027-01-20', estado: 'rechazada' },
  ];
  assert.equal(superposiciones(items, legajos).length, 0);
  const r = revisarPedido({ legajo: legajos[1], desde: '2027-01-12', hasta: '2027-01-14', items, legajos });
  assert.equal(r.dias, 3);
  assert.ok(r.avisos.some((a) => /Ana/.test(a)));
  assert.ok(r.avisos.some((a) => /lunes/.test(a)));
  assert.ok(r.avisos.some((a) => /6 días/.test(a)));
});

const L = [
  { id: 'david', nombre: 'David', puesto: 'CEO', sector: 'Dirección', estado: 'activo' },
  { id: 'juan', nombre: 'Juan', puesto: 'Gerente general', reporta_a: 'david', estado: 'activo' },
  { id: 'diego', nombre: 'Diego', puesto: 'Jefe de depósito', puestos_extra: [{ titulo: 'Compras', area: 'Compras' }, { titulo: 'RRHH' }], reporta_a: 'juan', estado: 'activo' },
  { id: 'op1', nombre: 'Marcos', reporta_a: 'diego', estado: 'activo' },
  { id: 'op2', nombre: 'Neyen', reporta_a: 'diego', estado: 'activo' },
  { id: 'nahuel', nombre: 'Nahuel', reporta_a: 'juan', estado: 'activo' },
  { id: 'baja', nombre: 'Gino', reporta_a: 'juan', estado: 'baja' },
  { id: 'rev', nombre: 'Tomás', estado: 'revisar' },
  { id: 'huerfano', nombre: 'Huérfano', reporta_a: 'baja', estado: 'activo' },
];

test('RRHH: organigrama desde «reporta a», sin bajas ni «a revisar», y varios roles', () => {
  const { raices, huerfanos } = arbol(L);
  assert.deepEqual(raices.map((n) => n.persona.id), ['david', 'huerfano']);
  assert.deepEqual(huerfanos.map((p) => p.id), ['huerfano']);
  const juan = raices[0].hijos[0];
  assert.deepEqual(juan.hijos.map((n) => n.persona.id).sort(), ['diego', 'nahuel']);
  assert.deepEqual(grupos(juan).map((g) => g.tipo).sort(), ['pila', 'rama']);
  assert.equal(roles(L[2]).length, 3);
  assert.equal(creaCirculo(L, 'juan', 'op1'), true);
  assert.equal(creaCirculo(L, 'op1', 'nahuel'), false);
  assert.equal(creaCirculo(L, 'juan', 'juan'), true);
});

test('RRHH: un ciclo en los datos no cuelga el árbol', () => {
  const ciclo = [{ id: 'a', nombre: 'A', reporta_a: 'b', estado: 'activo' }, { id: 'b', nombre: 'B', reporta_a: 'a', estado: 'activo' }];
  const { raices } = arbol(ciclo);
  assert.ok(raices.length >= 1);
});

test('RRHH: imagen del organigrama (SVG) con las personas y sin bajas', () => {
  const { svg, width, height } = organigramaSvg(L, { fecha: '03/12/26' });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('Diego') && svg.includes('También: Compras, RRHH'));
  assert.ok(!svg.includes('Gino') && !svg.includes('Tomás'));
  assert.ok(width > 0 && height > 0);
  const lay = layout(arbol(L).raices);
  assert.equal(lay.nodos.length, 7);
  assert.ok(lay.nodos.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test('RRHH en el menú: solo si la base lo permite, al final de Administración', () => {
  const item = ['rrhh', 'RRHH', null];
  const groups = [['Inicio', [['dashboard', 'Inicio']]], ['Administración', [['recibos', 'Cobros']]], ['Configuración', [['profile', 'Perfil']]]];
  assert.deepEqual(withRrhh(groups, false, item), groups);
  assert.deepEqual(withRrhh(groups, true, item)[1][1].map(([id]) => id), ['recibos', 'rrhh']);
  const sinAdm = [['Inicio', [['dashboard', 'Inicio']]], ['Configuración', [['profile', 'Perfil']]]];
  assert.deepEqual(withRrhh(sinAdm, true, item).map(([n]) => n), ['Inicio', 'Administración', 'Configuración']);
});

test('RRHH: la migración tiene RLS solo RRHH, sin borrado y con la regla envuelta', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261203_rrhh.sql', import.meta.url), 'utf8');
  for (const t of ['rrhh_legajos', 'rrhh_vacaciones', 'rrhh_vac_saldos', 'rrhh_indumentaria', 'rrhh_horas_extras', 'rrhh_recibos']) {
    assert.ok(sql.includes(`create table if not exists public.${t}`), t);
    assert.ok(sql.includes(`alter table public.${t} enable row level security`), t);
  }
  assert.ok(sql.includes('(select public.puede_ver_rrhh())'));
  assert.ok(!/for delete/i.test(sql));
  assert.ok(/revoke delete, truncate/i.test(sql));
  assert.ok(sql.includes("p.agente = 'rrhh'"));
});

// 4/12 Organigrama movible: mover con sentido (sin círculos ni sueltos), orden entre compañeros, deshacer y orientación.
import { cambiosMover, cambiosOrden, cambiosParaVolver, foto, hermanos, inversos, jefesPosibles, modoEquipo, puedeMover, raicesDe, segmentoD } from '../src/rrhh-org.mjs';

const M = [
  { id: 'david', nombre: 'David', estado: 'activo' },
  { id: 'juan', nombre: 'Juan', reporta_a: 'david', estado: 'activo', orden: 10 },
  { id: 'diego', nombre: 'Diego', reporta_a: 'juan', estado: 'activo', orden: 10 },
  { id: 'op1', nombre: 'Marcos', reporta_a: 'diego', estado: 'activo', orden: 10 },
  { id: 'op2', nombre: 'Neyen', reporta_a: 'diego', estado: 'activo', orden: 20 },
  { id: 'op3', nombre: 'Braian', reporta_a: 'diego', estado: 'activo', orden: 30 },
  { id: 'nahuel', nombre: 'Nahuel', reporta_a: 'juan', estado: 'activo', orden: 20 },
  { id: 'baja', nombre: 'Gino', reporta_a: 'juan', estado: 'baja' },
];
const aplicarCambios = (lista, cambios) => lista.map((item) => ({ ...item, ...(cambios.find((c) => c.id === item.id) || {}) }));

test('Organigrama: no se puede armar un círculo ni reportarse a sí mismo', () => {
  assert.equal(puedeMover(M, 'juan', 'op1').ok, false);
  assert.match(puedeMover(M, 'juan', 'op1').motivo, /Marcos es parte del equipo de Juan/);
  assert.equal(puedeMover(M, 'diego', 'diego').ok, false);
  assert.equal(puedeMover(M, 'david', 'juan').ok, false);
  assert.equal(puedeMover(M, 'op1', 'nahuel').ok, true);
  assert.equal(puedeMover(M, 'op1', 'baja').ok, false, 'no se reporta a alguien de baja');
  assert.equal(puedeMover(M, 'op1', 'diego').ok, false, 'ya reporta a Diego');
  const jefes = jefesPosibles(M, 'juan').map((item) => item.id);
  assert.ok(!jefes.includes('juan') && !jefes.includes('diego') && !jefes.includes('op1') && !jefes.includes('nahuel'));
  assert.deepEqual(jefes, ['david']);
});

test('Organigrama: nadie queda suelto arriba salvo la raíz', () => {
  assert.deepEqual(raicesDe(M).map((item) => item.id), ['david']);
  assert.equal(puedeMover(M, 'op1', null).ok, false);
  assert.match(puedeMover(M, 'op1', null).motivo, /una persona \(David\)/);
  assert.equal(puedeMover(M, 'david', null).ok, false, 'David ya está arriba');
  // Un huérfano (jefe de baja) no cuenta como raíz: se le puede asignar jefe, pero no dejarlo arriba.
  const conHuerfano = [...M, { id: 'h', nombre: 'Huérfano', reporta_a: 'baja', estado: 'activo' }];
  assert.deepEqual(raicesDe(conHuerfano).map((item) => item.id), ['david']);
  assert.equal(puedeMover(conHuerfano, 'h', null).ok, false);
  assert.equal(puedeMover(conHuerfano, 'h', 'juan').ok, true);
  // Si el que estaba arriba pasa a reportar a alguien que no es de su equipo, deja lugar.
  const solo = [{ id: 'a', nombre: 'A', estado: 'activo' }];
  assert.equal(puedeMover(solo, 'a', null).ok, false);
});

test('Organigrama: mover queda último entre los nuevos compañeros y se puede deshacer', () => {
  const r = cambiosMover(M, 'op1', 'juan');
  assert.equal(r.ok, true);
  assert.deepEqual(r.cambios, [{ id: 'op1', reporta_a: 'juan', orden: 30 }]);
  const inv = inversos(M, r.cambios);
  assert.deepEqual(inv, [{ id: 'op1', reporta_a: 'diego', orden: 10 }]);
  const despues = aplicarCambios(M, r.cambios);
  assert.deepEqual(hermanos(despues, 'op1').map((item) => item.id), ['diego', 'nahuel', 'op1']);
  const vuelta = aplicarCambios(despues, inv);
  assert.deepEqual(foto(vuelta), foto(M));
  assert.equal(cambiosMover(M, 'juan', 'op1').ok, false);
});

test('Organigrama: correr antes/después entre compañeros, sin cambiar el jefe', () => {
  assert.deepEqual(hermanos(M, 'op2').map((item) => item.id), ['op1', 'op2', 'op3']);
  const r = cambiosOrden(M, 'op3', -1);
  assert.equal(r.ok, true);
  assert.ok(r.cambios.every((c) => !('reporta_a' in c)));
  const despues = aplicarCambios(M, r.cambios);
  assert.deepEqual(hermanos(despues, 'op1').map((item) => item.id), ['op1', 'op3', 'op2']);
  assert.equal(cambiosOrden(M, 'op1', -1).ok, false);
  assert.equal(cambiosOrden(M, 'op3', 1).ok, false);
  // Sin «orden» cargado (la semilla) van por nombre; al correr uno se numeran todos (10, 20, 30).
  const sinOrden = M.map(({ orden, ...item }) => item);
  assert.deepEqual(hermanos(sinOrden, 'op1').map((item) => item.id), ['op3', 'op1', 'op2']);
  const r2 = cambiosOrden(sinOrden, 'op2', -1);
  assert.equal(r2.cambios.length, 3);
  assert.deepEqual(hermanos(aplicarCambios(sinOrden, r2.cambios), 'op1').map((item) => item.id), ['op3', 'op2', 'op1']);
});

test('Organigrama: «Volver a como estaba» devuelve solo lo que cambió', () => {
  const inicio = foto(M);
  let actual = aplicarCambios(M, cambiosMover(M, 'op1', 'nahuel').cambios);
  actual = aplicarCambios(actual, cambiosOrden(actual, 'op3', -1).cambios);
  const volver = cambiosParaVolver(actual, inicio);
  assert.ok(volver.length >= 2);
  assert.deepEqual(foto(aplicarCambios(actual, volver)), inicio);
  assert.deepEqual(cambiosParaVolver(M, inicio), []);
});

test('Organigrama: vertical/horizontal y equipo en columna; la imagen respeta la orientación', () => {
  const { raices } = arbol(M);
  const v = layout(raices, { orientacion: 'v' });
  const h = layout(raices, { orientacion: 'h' });
  assert.equal(v.nodos.length, 7);
  assert.equal(h.nodos.length, 7);
  const pos = (lay, id) => lay.nodos.find((n) => n.persona.id === id);
  assert.ok(pos(v, 'juan').y > pos(v, 'david').y, 'vertical: el equipo va abajo');
  assert.ok(pos(h, 'juan').x > pos(h, 'david').x && pos(h, 'juan').y === pos(h, 'david').y, 'horizontal: el equipo va a la derecha');
  // Sin solaparse.
  for (const lay of [v, h, layout(raices, { modos: { juan: 'columna', diego: 'fila' } })]) {
    for (const a of lay.nodos) for (const b of lay.nodos) {
      if (a === b) continue;
      const pisa = Math.abs(a.x - b.x) < lay.ancho && Math.abs(a.y - b.y) < lay.alto;
      assert.ok(!pisa, `${a.persona.id} pisa a ${b.persona.id}`);
    }
  }
  // En columna el equipo de Juan va uno debajo del otro (misma x); en fila, uno al lado del otro.
  const col = layout(raices, { modos: { juan: 'columna' } });
  assert.equal(pos(col, 'diego').x, pos(col, 'nahuel').x);
  assert.ok(pos(col, 'nahuel').y > pos(col, 'diego').y);
  const fila = layout(raices, { modos: { diego: 'fila' } });
  assert.equal(pos(fila, 'op1').y, pos(fila, 'op2').y);
  assert.equal(modoEquipo({ id: 'x', org_equipo: 'columna' }, { x: 'fila' }), 'columna', 'manda lo guardado en la base');
  assert.equal(modoEquipo({ id: 'x' }, { x: 'fila' }), 'fila');
  assert.equal(modoEquipo({ id: 'x' }, { x: 'raro' }), 'auto');
  assert.match(segmentoD({ puntos: [[0, 0], [0, 10]] }, 5, 5), /^M5 5 L5 15$/);
  const sv = organigramaSvg(M, { orientacion: 'v' });
  const sh = organigramaSvg(M, { orientacion: 'h' });
  assert.equal(sh.orientacion, 'h');
  assert.ok(sv.height > sh.height, 'vertical es más alto que horizontal');
});

test('Organigrama: la migración de «equipo en columna» no está aplicada a la fuerza y tiene el check', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261204_rrhh_organigrama_equipo.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists org_equipo/);
  assert.match(sql, /'fila', 'columna'/);
  assert.doesNotMatch(sql, /\b(drop|delete|truncate)\b/i);
});

test('4/12: organigrama vertical, los compañeros apilados cuelgan del jefe por una línea al costado (no encadenados)', () => {
  const people = [
    { id: 'j', nombre: 'Jefe', estado: 'activo' },
    { id: 'a', nombre: 'A', estado: 'activo', reporta_a: 'j' },
    { id: 'b', nombre: 'B', estado: 'activo', reporta_a: 'j' },
    { id: 'c', nombre: 'C', estado: 'activo', reporta_a: 'j' },
  ];
  const lay = layout(arbol(people).raices, { orientacion: 'v' });
  const pos = (id) => lay.nodos.find((n) => n.persona.id === id);
  const jefe = pos('j');
  // Ninguna línea va de la base de una tarjeta del equipo a la de abajo (eso parecía «le reporta»).
  for (const id of ['a', 'b']) {
    const n = pos(id);
    const bottom = n.y + lay.alto;
    assert.ok(!lay.segmentos.some((seg) => seg.puntos.some(([x, y]) => y === bottom && x > n.x && x < n.x + lay.ancho)), `${id} no tiene línea saliendo por abajo`);
  }
  // Cada compañero recibe una línea a la altura de su mitad, desde la espina que baja del jefe.
  for (const id of ['a', 'b', 'c']) {
    const n = pos(id);
    assert.ok(lay.segmentos.some((seg) => seg.puntos.some(([x, y]) => x === n.x && y === n.y + lay.alto / 2)), `${id} tiene su línea`);
  }
  assert.ok(lay.segmentos.some((seg) => seg.puntos[0][0] === jefe.x + lay.ancho / 2 && seg.puntos[0][1] === jefe.y + lay.alto), 'la espina sale del jefe');
});

test('RRHH 5/12: vacaciones por año calendario (las del 2025 se toman en 2026)', async () => {
  const { ventana, periodoParaFecha } = await import('../src/rrhh-vacaciones.mjs');
  assert.deepEqual(ventana(2025), { desde: '2026-01-01', hasta: '2026-12-31' });
  assert.equal(periodoParaFecha('2026-03-09'), 2025);
});
