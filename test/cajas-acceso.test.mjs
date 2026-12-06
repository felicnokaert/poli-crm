// 06/12 (Felipe): acceso por caja. Misma regla que recibos.cajas_visibles()/cajas_movibles() (migración 20261207_cajas_acceso.sql).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CAJA_TABS, accesoCajas, aplicarFilas, cajaInicial, cambioAcceso, conMisCajas, grupoDe, ordenarConPredeterminada,
  pestanasCobros, resumenAccesos, soloCajas, withCajasNav,
} from '../src/cajas-acceso.mjs';
import { cajaDesde } from '../src/cobros-logic.mjs';

const CAJAS = [
  { id: 'rp', nombre: 'Caja Resinplast MdP (pesos)', tipo: 'caja', moneda: 'ARS', grupo: 'mostrador' },
  { id: 'rd', nombre: 'Caja Resinplast MdP (dólares)', tipo: 'caja', moneda: 'USD', grupo: 'mostrador' },
  { id: 'im', nombre: 'Caja Imperpur MdP', tipo: 'caja', moneda: 'ARS', grupo: 'mostrador' },
  { id: 'cp', nombre: 'Cuenta promo', tipo: 'caja', moneda: 'ARS', grupo: 'administracion' },
  { id: 'bg', nombre: 'Banco Galicia', tipo: 'banco', moneda: 'ARS', grupo: null },
  { id: 'cg', nombre: 'Caja gerencia', tipo: 'caja', moneda: 'USD', grupo: 'gerencia' },
  { id: 'ch', nombre: 'Caja chica VD', tipo: 'caja', moneda: 'ARS', grupo: 'chica' },
];
const EZE = 'ezequiel@grupopoliplast.com.ar';
const ACCESOS = [
  { email: EZE, caja_id: 'rp', puede_mover: true, predeterminada: true, activo: true },
  { email: EZE, caja_id: 'rd', puede_mover: true, predeterminada: false, activo: true },
  { email: EZE, caja_id: 'im', puede_mover: true, predeterminada: false, activo: true },
  { email: 'brenda@grupopoliplast.com.ar', caja_id: 'ch', puede_mover: false, predeterminada: false, activo: true },
  { email: 'expedicion@grupopoliplast.com.ar', caja_id: 'rp', puede_mover: true, predeterminada: true, activo: true },
];
const ver = (p) => [...accesoCajas({ cajas: CAJAS, accesos: ACCESOS, ...p }).keys()].sort();
const mueve = (p) => [...accesoCajas({ cajas: CAJAS, accesos: ACCESOS, ...p })].filter(([, a]) => a.mover).map(([id]) => id).sort();

test('grupo por defecto: banco para bancos, administración para el resto', () => {
  assert.equal(grupoDe({ tipo: 'banco' }), 'banco');
  assert.equal(grupoDe({ tipo: 'caja' }), 'administracion');
  assert.equal(grupoDe({ tipo: 'caja', grupo: 'chica' }), 'chica');
  assert.equal(grupoDe({ tipo: 'caja', grupo: 'inventado' }), 'administracion');
});

test('comercial con cajas asignadas (Ezequiel): solo las suyas, con predeterminada', () => {
  assert.deepEqual(ver({ email: EZE, role: 'comercial' }), ['im', 'rd', 'rp']);
  assert.deepEqual(mueve({ email: EZE, role: 'comercial' }), ['im', 'rd', 'rp']);
  assert.equal(accesoCajas({ email: EZE, role: 'comercial', cajas: CAJAS, accesos: ACCESOS }).get('rp').predeterminada, true);
});

test('comercial con una caja sin «puede mover»: la ve pero no la mueve', () => {
  assert.deepEqual(ver({ email: 'brenda@grupopoliplast.com.ar', role: 'comercial' }), ['ch']);
  assert.deepEqual(mueve({ email: 'brenda@grupopoliplast.com.ar', role: 'comercial' }), []);
});

test('comercial sin filas: ninguna caja', () => {
  assert.deepEqual(ver({ email: 'juan@grupopoliplast.com.ar', role: 'comercial' }), []);
});

test('administrativo: ve sus cajas, las chicas, mostrador, gerencia y bancos; mueve administración y bancos', () => {
  const p = { email: 'karen@grupopoliplast.com.ar', role: 'administrativo' };
  assert.deepEqual(ver(p), ['bg', 'cg', 'ch', 'cp', 'im', 'rd', 'rp']);
  assert.deepEqual(mueve(p), ['bg', 'cp']);
});

test('gerencia: ve todas; mueve solo las de gerencia', () => {
  const p = { email: 'david@grupopoliplast.com.ar', role: 'gerencia' };
  assert.deepEqual(ver(p), CAJAS.map((c) => c.id).sort());
  assert.deepEqual(mueve(p), ['cg']);
});

test('administrador y Cobros completo: ven y mueven todas', () => {
  assert.deepEqual(mueve({ email: 'felipe@grupopoliplast.com.ar', isAdmin: true }), CAJAS.map((c) => c.id).sort());
  assert.deepEqual(mueve({ email: 'nahuel@grupopoliplast.com.ar', completo: true }), CAJAS.map((c) => c.id).sort());
});

test('expedición nunca ve cajas, aunque tenga filas', () => {
  assert.deepEqual(ver({ email: 'expedicion@grupopoliplast.com.ar', role: 'expedicion' }), []);
  assert.deepEqual(ver({ email: 'expedicion@grupopoliplast.com.ar', isAdmin: true }), []);
  assert.ok(cambioAcceso([], 'expedicion@grupopoliplast.com.ar', 'rp', { ver: true }).error);
});

test('mis_cajas: filtra, marca mover/predeterminada; sin la función queda como antes', () => {
  const lista = conMisCajas(CAJAS, [{ caja_id: 'rp', puede_mover: true, predeterminada: true }, { caja_id: 'ch', puede_mover: false, predeterminada: false }]);
  assert.deepEqual(lista.map((c) => c.id), ['rp', 'ch']);
  assert.equal(lista[1].puede_mover, false);
  assert.equal(conMisCajas(CAJAS, []).length, CAJAS.length);
  const antes = conMisCajas(CAJAS, null);
  assert.equal(antes.length, CAJAS.length);
  assert.ok(antes.every((c) => c.puede_mover === true && c.predeterminada === false));
});

test('arranca en la predeterminada y la pone primera', () => {
  const lista = conMisCajas(CAJAS, CAJAS.map((c) => ({ caja_id: c.id, puede_mover: true, predeterminada: c.id === 'im' })));
  assert.equal(cajaInicial(lista), 'im');
  assert.equal(ordenarConPredeterminada(lista)[0].id, 'im');
  assert.equal(cajaInicial(conMisCajas(CAJAS, [{ caja_id: 'rp', puede_mover: false, predeterminada: true }])), '');
});

test('solo cajas: con cajas y sin Cobros completo; pestañas de cajas nada más', () => {
  assert.equal(soloCajas(null), false);
  assert.equal(soloCajas([]), false);
  assert.equal(soloCajas([{ caja_id: 'rp', completo: false }]), true);
  assert.equal(soloCajas([{ caja_id: 'rp', completo: true }]), false);
  const tabs = [['hoy', 'Hoy'], ['bandeja', 'Por revisar'], ['cajas', 'Cajas'], ['salidas', 'Salidas'], ['cierre', 'Cierre'], ['planilla', 'Planilla'], ['clientes', 'Clientes']];
  assert.deepEqual(pestanasCobros(tabs, { soloCajas: true }).map(([id]) => id), CAJA_TABS);
  assert.equal(pestanasCobros(tabs).length, tabs.length);
});

test('menú: «Cajas» en Administración solo si corresponde y sin duplicar Cobros', () => {
  const item = ['recibos', 'Cajas', null];
  const grupos = [['Vender', [['sales', 'Ventas']]], ['Aprender', [['academy', 'Academia']]]];
  assert.deepEqual(withCajasNav(grupos, false, item), grupos);
  const con = withCajasNav(grupos, true, item);
  assert.deepEqual(con.map(([n]) => n), ['Vender', 'Administración', 'Aprender']);
  const yaVe = [['Administración', [['recibos', 'Cobros']]]];
  assert.deepEqual(withCajasNav(yaVe, true, item), yaVe);
});

test('editor: una sola predeterminada, sacar el tilde no borra (activo false)', () => {
  const filas = ACCESOS.filter((f) => f.email === EZE);
  const r = cambioAcceso(filas, EZE, 'im', { predeterminada: true }, 'felipe@grupopoliplast.com.ar');
  assert.equal(r.filas.length, 2);
  assert.equal(r.filas[0].caja_id, 'rp');
  assert.equal(r.filas[0].predeterminada, false);
  assert.equal(r.filas.at(-1).predeterminada, true);
  const despues = aplicarFilas(filas, r.filas);
  assert.equal(despues.filter((f) => f.predeterminada).length, 1);
  const saco = cambioAcceso(despues, EZE, 'im', { ver: false });
  assert.deepEqual([saco.filas[0].activo, saco.filas[0].predeterminada, saco.filas[0].puede_mover], [false, false, false]);
  const nueva = cambioAcceso([], 'Diegoraul@grupopoliplast.com.ar', 'ch', { mover: true });
  assert.deepEqual([nueva.filas[0].email, nueva.filas[0].activo, nueva.filas[0].puede_mover], ['diegoraul@grupopoliplast.com.ar', true, true]);
  assert.match(resumenAccesos(despues, CAJAS), /3 cajas · predeterminada Caja Imperpur MdP/);
  assert.equal(resumenAccesos([], CAJAS), 'sin cajas asignadas');
});

test('el formulario de caja guarda el grupo (o vacío = por tipo)', () => {
  assert.equal(cajaDesde({ nombre: 'Caja chica VD', grupo: 'chica' }).row.grupo, 'chica');
  assert.equal(cajaDesde({ nombre: 'X', grupo: '' }).row.grupo, null);
  assert.equal('grupo' in cajaDesde({ nombre: 'X' }).row, false);
});

test('la migración no saca acceso: políticas nuevas permisivas, sin borrado, sin tocar las de hoy', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261207_cajas_acceso.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /drop policy|drop table|delete from|for delete|for all/i);
  assert.match(sql, /security definer set search_path = recibos, public, pg_temp/);
  assert.match(sql, /\(select recibos\.cajas_visibles\(\)\)::uuid\[\]/);
  assert.match(sql, /expedicion@grupopoliplast\.com\.ar/);
  for (const pol of ['cajas_ver_asignadas', 'movimientos_caja_ver_asignadas', 'movimientos_caja_cargar_asignadas', 'cierres_caja_ver_asignadas', 'cierres_caja_cerrar_asignadas', 'cierres_caja_recerrar_asignadas']) {
    assert.match(sql, new RegExp(`policyname = '${pol}'`));
  }
});
