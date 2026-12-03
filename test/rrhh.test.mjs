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
  const s = saldo({ legajo, periodo: 2025, items, ajuste: { corresponden: 12, arrastre: 2 }, hoy: '2026-05-10' });
  assert.equal(s.total, 14);
  assert.equal(s.tomadas, 10);
  assert.equal(s.pendientes, 4);
  assert.ok(s.avisos.some((a) => a.nivel === 'alta'));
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
