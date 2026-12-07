// Acceso por caja (06/12, Felipe): «Las cajas las puede ver quien esté habilitado, simple, y seleccionamos qué cajas y cuál
// tiene predeterminada (Ezequiel → Mar del Plata, Diego → Villa Domínico). Administración tiene sus cajas y puede ver las
// cajas chicas y las de gerencia; Gerencia ve los movimientos de todas.»
// La base es la que manda (supabase/migrations/20261207_cajas_acceso.sql: recibos.caja_accesos, cajas.grupo,
// recibos.cajas_visibles()/cajas_movibles()/mis_cajas()). Este archivo repite la MISMA regla para la pantalla y las pruebas.
// Quien hoy tiene Cobros completo (recibos_puede: administradores, administrativo, gerencia, módulo «recibos») sigue viendo
// y moviendo todo, como antes.
import { isExpedicionEmail } from './expedicion-accounts.mjs';

export const GRUPOS_CAJA = [
  ['mostrador', 'Mostrador'],
  ['chica', 'Caja chica'],
  ['administracion', 'Administración'],
  ['gerencia', 'Gerencia'],
  ['banco', 'Banco'],
];
const GRUPO_IDS = new Set(GRUPOS_CAJA.map(([id]) => id));

// Pestañas de Cobros que son «la parte de cajas» (lo único que ve quien tiene cajas asignadas sin Cobros completo).
export const CAJA_TABS = ['cajas', 'salidas', 'cierre', 'planilla'];

const norm = (email = '') => String(email || '').trim().toLowerCase();

/** Grupo efectivo de una caja: el elegido o, sin elegir, «banco» para bancos y «administracion» para el resto. */
export function grupoDe(caja = {}) {
  if (caja && GRUPO_IDS.has(caja.grupo)) return caja.grupo;
  return caja?.tipo === 'banco' ? 'banco' : 'administracion';
}
export const grupoNombre = (caja) => GRUPOS_CAJA.find(([id]) => id === grupoDe(caja))?.[1] || '';

const VE_ADMINISTRATIVO = new Set(['administracion', 'banco', 'chica', 'mostrador', 'gerencia']);
const MUEVE_ADMINISTRATIVO = new Set(['administracion', 'banco']);

/**
 * Qué cajas ve y mueve una persona (misma regla que recibos.cajas_visibles / cajas_movibles).
 * @param {{ email: string, role?: string, isAdmin?: boolean, completo?: boolean, cajas: object[], accesos?: object[] }} p
 * completo = pasa recibos_puede() (Cobros completo): ve y mueve todas, como hoy.
 * @returns {Map<string, { ver: boolean, mover: boolean, predeterminada: boolean }>}
 */
export function accesoCajas({ email = '', role = '', isAdmin = false, completo = false, cajas = [], accesos = [] } = {}) {
  const yo = norm(email);
  const out = new Map();
  if (!yo || isExpedicionEmail(yo) || (!yo.endsWith('@grupopoliplast.com.ar') && !isAdmin)) return out;
  const mias = new Map((accesos || []).filter((a) => a && norm(a.email) === yo && a.activo !== false).map((a) => [a.caja_id, a]));
  for (const caja of cajas || []) {
    const g = grupoDe(caja);
    const fila = mias.get(caja.id);
    const todo = isAdmin || completo;
    const ver = todo || role === 'gerencia' || (role === 'administrativo' && VE_ADMINISTRATIVO.has(g)) || Boolean(fila);
    if (!ver) continue;
    const mover = todo || (role === 'gerencia' && g === 'gerencia') || (role === 'administrativo' && MUEVE_ADMINISTRATIVO.has(g)) || Boolean(fila?.puede_mover);
    out.set(caja.id, { ver, mover, predeterminada: Boolean(fila?.predeterminada) });
  }
  return out;
}

/**
 * Suma a cada caja lo que devolvió recibos.mis_cajas(). Sin esa respuesta (migración sin aplicar) queda como hoy:
 * todo lo que la base deja leer se puede mover y no hay predeterminada.
 */
export function conMisCajas(cajas = [], mis = null) {
  // Vacío = la función no sabe nada de esta persona: manda lo que la base dejó leer (la RLS es la que protege).
  if (!Array.isArray(mis) || mis.length === 0) return (cajas || []).map((c) => ({ ...c, puede_mover: c.puede_mover ?? true, predeterminada: c.predeterminada ?? false }));
  const por = new Map(mis.map((m) => [m.caja_id, m]));
  return (cajas || []).filter((c) => por.has(c.id)).map((c) => ({ ...c, puede_mover: Boolean(por.get(c.id).puede_mover), predeterminada: Boolean(por.get(c.id).predeterminada) }));
}

/** La predeterminada primero; el resto en el orden de siempre. */
export function ordenarConPredeterminada(cajas = []) {
  const lista = [...(cajas || [])];
  const i = lista.findIndex((c) => c?.predeterminada);
  if (i > 0) lista.unshift(lista.splice(i, 1)[0]);
  return lista;
}

/** Id de la caja con la que arranca una pantalla: la predeterminada (si se puede mover) o vacío. */
export function cajaInicial(cajas = []) {
  return (cajas || []).find((c) => c?.predeterminada && c.puede_mover !== false && c.activa !== false)?.id || '';
}

/** ¿Tiene cajas asignadas sin Cobros completo? Entonces ve solo la parte de cajas. */
export function soloCajas(mis = null) {
  if (!Array.isArray(mis) || mis.length === 0) return false;
  return !mis.some((m) => m.completo);
}

/** Pestañas de Cobros que ve: con Cobros completo, las de siempre; con solo cajas, las de cajas. */
export function pestanasCobros(tabs = [], { soloCajas: solo = false } = {}) {
  return solo ? (tabs || []).filter(([id]) => CAJA_TABS.includes(id)) : tabs || [];
}

/**
 * Cambio en el editor de Equipo y cuentas (una persona, una caja). Devuelve las filas a escribir en recibos.caja_accesos
 * (sin borrar nada: sacar el tilde = activo false). Marcar una predeterminada desmarca la anterior.
 * @param {object[]} filas filas actuales de esa persona
 * @param {string} cajaId
 * @param {{ ver?: boolean, mover?: boolean, predeterminada?: boolean }} cambio
 */
export function cambioAcceso(filas = [], email, cajaId, cambio = {}, por = '') {
  const yo = norm(email);
  if (!yo || isExpedicionEmail(yo)) return { error: 'A esta cuenta no se le asignan cajas.' };
  const ahora = new Date().toISOString();
  const actual = (filas || []).find((f) => f.caja_id === cajaId) || { email: yo, caja_id: cajaId, puede_mover: false, predeterminada: false, activo: false };
  const next = { ...actual, email: yo, caja_id: cajaId, actualizado_por: por || null, updated_at: ahora };
  if ('ver' in cambio) next.activo = Boolean(cambio.ver);
  if ('mover' in cambio) { next.puede_mover = Boolean(cambio.mover); if (cambio.mover) next.activo = true; }
  if ('predeterminada' in cambio) { next.predeterminada = Boolean(cambio.predeterminada); if (cambio.predeterminada) next.activo = true; }
  if (!next.activo) { next.predeterminada = false; next.puede_mover = false; }
  const filasOut = [];
  if (next.predeterminada) {
    for (const f of filas || []) if (f.caja_id !== cajaId && f.predeterminada) filasOut.push({ ...f, predeterminada: false, actualizado_por: por || null, updated_at: ahora });
  }
  filasOut.push({ email: next.email, caja_id: next.caja_id, puede_mover: next.puede_mover, predeterminada: next.predeterminada, activo: next.activo, actualizado_por: next.actualizado_por, updated_at: next.updated_at });
  return { filas: filasOut };
}

/** Aplica filas escritas sobre la lista local (para el tilde instantáneo). */
export function aplicarFilas(filas = [], cambios = []) {
  const por = new Map((filas || []).map((f) => [f.caja_id, f]));
  for (const c of cambios || []) por.set(c.caja_id, { ...(por.get(c.caja_id) || {}), ...c });
  return [...por.values()];
}

/** Resumen corto para el botón: «3 cajas · predeterminada Caja Resinplast MdP (pesos)». */
export function resumenAccesos(filas = [], cajas = []) {
  const activas = (filas || []).filter((f) => f.activo !== false);
  if (!activas.length) return 'sin cajas asignadas';
  const pred = activas.find((f) => f.predeterminada);
  const nombre = pred ? (cajas || []).find((c) => c.id === pred.caja_id)?.nombre : '';
  return `${activas.length} caja${activas.length === 1 ? '' : 's'}${nombre ? ` · predeterminada ${nombre}` : ''}`;
}

/**
 * Menú: quien tiene cajas asignadas sin Cobros completo ve una entrada «Cajas» (misma pantalla de Cobros, solo la parte
 * de cajas) en Administración. Si ya ve Cobros, no cambia nada.
 */
export const CAJAS_NAV_GROUP = 'Administración';
export function withCajasNav(groups = [], canSee = false, item = null) {
  if (!canSee || !item) return groups;
  if (groups.some(([, items]) => items.some(([id]) => id === item[0]))) return groups;
  const index = groups.findIndex(([name]) => name === CAJAS_NAV_GROUP);
  if (index >= 0) return groups.map(([name, items], i) => (i === index ? [name, [item, ...items]] : [name, items]));
  const before = groups.findIndex(([name]) => name === 'Aprender' || name === 'Configuración');
  const at = before >= 0 ? before : groups.length;
  return [...groups.slice(0, at), [CAJAS_NAV_GROUP, [item]], ...groups.slice(at)];
}
