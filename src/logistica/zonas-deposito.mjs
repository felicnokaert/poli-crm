// 03/12 (Diego): «Zonas del depósito» editables. Por depósito, la lista de zonas (código, nombre, qué va ahí, color,
// orden, pasillos numerados y, si se quiere, niveles: A-3-2 = zona A, pasillo 3, nivel 2). Se guarda en la tabla
// deposito_zonas del CRM; la ubicación de cada SKU sigue en etq_config.ubicaciones (base de conteo), que guarda el
// pasillo como texto («3» o «3-2»). Si se renombra una zona, se actualizan los SKU y familias que la usan.
// Lógica pura (sin React ni base).

import { conUbicDeposito, ubicDeposito } from './preparar.mjs';

export const DEPOSITOS_ZONAS = [['vd', 'Villa Domínico'], ['mdq', 'Mar del Plata']];
export const PASILLOS_BASE = ['1', '2', '3', '4', '5'];
export const COLORES_ZONA = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#ed1c24', '#65a30d', '#ea580c', '#4f46e5', '#0d9488', '#9333ea'];

const zonaSemilla = (codigo, orden, extra = {}) => ({ codigo, nombre: `Zona ${codigo}`, descripcion: '', color: COLORES_ZONA[orden - 1], orden, activa: true, pasillos: [...PASILLOS_BASE], niveles: 0, ...extra });
/** Lo de fábrica (igual que la migración 20261203_deposito_zonas.sql): A-E y P en Villa Domínico; Mar del Plata vacío. */
export const SEMILLA_ZONAS = Object.freeze({
  vd: ['A', 'B', 'C', 'D', 'E'].map((c, i) => zonaSemilla(c, i + 1)).concat(zonaSemilla('P', 6, { nombre: 'Zona P (losa)', descripcion: 'Arriba de la losa' })),
  mdq: [],
});

export const codigoZona = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const color = (v, i) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : COLORES_ZONA[i % COLORES_ZONA.length]);
const porNumero = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });

/** Una zona prolija (lo que venga de la base o del formulario). */
export function normalizarZona(z = {}, i = 0) {
  const pasillos = [...new Set((Array.isArray(z.pasillos) ? z.pasillos : []).map((p) => texto(p, 8).replace(/-/g, '')).filter(Boolean))];
  const niveles = Math.max(0, Math.min(12, Math.round(Number(z.niveles) || 0)));
  return {
    codigo: codigoZona(z.codigo),
    nombre: texto(z.nombre, 40),
    descripcion: texto(z.descripcion, 200),
    color: color(z.color, i),
    orden: Number.isFinite(Number(z.orden)) ? Number(z.orden) : i + 1,
    activa: z.activa !== false,
    pasillos,
    niveles,
  };
}

/** Lista ordenada (por orden y código), sin zonas sin código. */
export function normalizarZonas(lista = []) {
  return (Array.isArray(lista) ? lista : []).map(normalizarZona).filter((z) => z.codigo)
    .sort((a, b) => a.orden - b.orden || porNumero(a.codigo, b.codigo));
}

/** config = { vd: [...], mdq: [...] } (filas de deposito_zonas). Sin fila para un depósito, vale la semilla. */
export function zonasDe(config, dep, { soloActivas = false } = {}) {
  const lista = config && Array.isArray(config[dep]) ? config[dep] : SEMILLA_ZONAS[dep] || [];
  const out = normalizarZonas(lista);
  return soloActivas ? out.filter((z) => z.activa) : out;
}

/** Qué está mal antes de guardar ('' = nada). */
export function validarZonas(lista = []) {
  const vistos = new Set();
  for (const z of lista) {
    const c = codigoZona(z.codigo);
    if (!c) return 'Cada zona necesita una letra o código.';
    if (vistos.has(c)) return `La zona «${c}» está dos veces.`;
    vistos.add(c);
  }
  return '';
}

/** Pasillos para elegir en una zona: «3» y, si la zona tiene niveles, también «3-1», «3-2», … */
export function pasillosDeZona(zona) {
  if (!zona) return [];
  const base = [...(zona.pasillos || [])].sort(porNumero);
  if (!zona.niveles) return base;
  return base.flatMap((p) => [p, ...Array.from({ length: zona.niveles }, (_, i) => `${p}-${i + 1}`)]);
}

/** Pasillo sin el nivel: «3-2» → «3» (el 3D agrupa por pasillo). */
export const pasilloBase = (p) => String(p ?? '').split('-')[0].trim();

/**
 * Zonas para los desplegables (la ubicación del SKU es una sola para los dos depósitos): las activas de todos los
 * depósitos sin repetir (Villa Domínico primero) + las que ya se usan y no están en la lista (marcadas «fuera de la
 * lista», así nada asignado se pierde). Cada una: { codigo, nombre, color, pasillos (para elegir), activa, fuera }.
 */
export function opcionesZonas(config, enUso = [], soloDep = '') {
  const out = [];
  const vistos = new Map();
  // 03/12: con soloDep, solo las zonas de ese depósito (cada depósito tiene su ubicación por producto)
  for (const [dep] of DEPOSITOS_ZONAS.filter(([d]) => !soloDep || d === soloDep)) {
    for (const z of zonasDe(config, dep)) {
      const prev = vistos.get(z.codigo);
      if (prev) {
        // misma letra en los dos depósitos: se suman los pasillos
        prev.pasillos = [...new Set([...prev.pasillos, ...pasillosDeZona(z)])].sort(porNumero);
        prev.activa = prev.activa || z.activa;
        continue;
      }
      const o = { codigo: z.codigo, nombre: z.nombre || `Zona ${z.codigo}`, color: z.color, pasillos: pasillosDeZona(z), activa: z.activa, fuera: false };
      vistos.set(z.codigo, o);
      out.push(o);
    }
  }
  for (const c of new Set(enUso.map((v) => String(v || '').trim().toUpperCase()).filter(Boolean))) {
    if (vistos.has(c)) continue;
    const o = { codigo: c, nombre: `Zona ${c}`, color: '#8a8f98', pasillos: [], activa: false, fuera: true };
    vistos.set(c, o);
    out.push(o);
  }
  return out;
}

/** Zonas y pasillos que se usan hoy en etq_config.ubicaciones (para no perder nada al armar las listas). */
export function zonasEnUso(valor = {}, dep = 'vd') {
  const sub = ubicDeposito(valor, dep);
  const filas = [...Object.values(sub.skus), ...sub.familias];
  const zonas = [...new Set(filas.map((f) => String(f?.zona || '').trim().toUpperCase()).filter(Boolean))];
  const pasillos = {};
  for (const f of filas) { const z = String(f?.zona || '').trim().toUpperCase(); if (z && f.pasillo) (pasillos[z] ||= new Set()).add(String(f.pasillo)); }
  return { zonas, pasillos: Object.fromEntries(Object.entries(pasillos).map(([z, s]) => [z, [...s].sort(porNumero)])) };
}

/** Cuántos SKU y familias usan una zona (para avisar antes de renombrar o desactivar). */
export function usosDeZona(valor = {}, codigo = '', dep = 'vd') {
  const c = String(codigo || '').toUpperCase();
  if (!c) return { skus: 0, familias: 0 };
  const sub = ubicDeposito(valor, dep);
  return {
    skus: Object.values(sub.skus).filter((f) => String(f?.zona || '').toUpperCase() === c).length,
    familias: sub.familias.filter((f) => String(f?.zona || '').toUpperCase() === c).length,
  };
}

/** Renombra una zona en etq_config.ubicaciones (SKU y familias). No toca nada más. */
export function renombrarEnUbicaciones(valor = {}, viejo = '', nuevo = '', dep = 'vd') {
  const a = String(viejo || '').toUpperCase();
  const b = codigoZona(nuevo);
  if (!a || !b || a === b) return valor;
  const v = ubicDeposito(valor, dep); // solo el depósito de la zona
  const skus = Object.fromEntries(Object.entries(v.skus).map(([k, f]) => [k, String(f?.zona || '').toUpperCase() === a ? { ...f, zona: b } : f]));
  const familias = v.familias.map((f) => (String(f?.zona || '').toUpperCase() === a ? { ...f, zona: b } : f));
  return conUbicDeposito(valor, dep, { skus, familias });
}

/** Cambios de código entre la lista guardada y la editada (por posición estable: `_id`). [{viejo, nuevo}] */
export function renombres(antes = [], despues = []) {
  const porId = new Map(antes.filter((z) => z._id).map((z) => [z._id, codigoZona(z.codigo)]));
  return despues.filter((z) => z._id && porId.has(z._id) && porId.get(z._id) && porId.get(z._id) !== codigoZona(z.codigo))
    .map((z) => ({ viejo: porId.get(z._id), nuevo: codigoZona(z.codigo) }));
}

/** Color de cada zona de un depósito (Map código → color); las que no están, sin color. */
export function coloresZonas(config, dep) {
  return new Map(zonasDe(config, dep).map((z) => [z.codigo, z.color]));
}

/** Siguiente zona para «Agregar»: la próxima letra libre. */
export function zonaNueva(lista = []) {
  const usados = new Set(lista.map((z) => codigoZona(z.codigo)));
  const letra = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !usados.has(l)) || '';
  const orden = lista.reduce((m, z) => Math.max(m, Number(z.orden) || 0), 0) + 1;
  return { codigo: letra, nombre: letra ? `Zona ${letra}` : '', descripcion: '', color: COLORES_ZONA[(orden - 1) % COLORES_ZONA.length], orden, activa: true, pasillos: [...PASILLOS_BASE], niveles: 0 };
}
