import { nombreOperario } from './operarios.mjs';
// Etiquetas → «Qué falta preparar (unidades)» (pedido de Diego, 01/12): por SKU, cuánto falta de hoy y de días
// anteriores, con PREPARADOR, ZONA y PASILLO. Las ubicaciones se guardan en la base (etq_config «ubicaciones»), no a
// mano en la planilla: escritas al lado de una fórmula, se corrían de fila cada vez que cambiaban los pendientes.
// Lógica pura (la usa la pantalla y, copiada, la función etiquetas-corte para el archivo en vivo).

export const normSku = (sku) => String(sku || '').trim().toUpperCase();
const limpio = (v) => String(v ?? '').trim();
// 01/12 (Diego): zonas A, B, C, D y P; los pasillos se numeran dentro de cada zona (A-1, A-2…).
export const ZONAS = ['A', 'B', 'C', 'D', 'E', 'P']; // 03/12: orden de fábrica; las zonas reales salen de «Zonas del depósito» (zonas-deposito.mjs)
// Los nombres cortos de la planilla de Diego son las mismas personas (JUAN MANUEL = Juan, JERE = Jeremías, FACU = Facundo).
// 02/12: un solo nombre por persona, el de la lista de operarios de Entregas (operarios.mjs).
export const PREPARADORES = ['Juan', 'Jeremías', 'Facundo', 'Neyen'];
export const nombrePrep = (v) => nombreOperario(limpio(v));
/** 10/12 (Felipe: «se duplican preparadores»): la lista para elegir = los fijos + los guardados, con UN nombre por persona
 * (JERE, JEREMÍAS → Jeremías; FACU → Facundo; JUAN MANUEL → Juan; NEYEN → Neyen). */
export function listaPreparadores(guardados = [], fijos = PREPARADORES) {
  const vistos = new Map();
  for (const v of [...fijos, ...guardados]) {
    const n = nombrePrep(v);
    if (!n) continue;
    const k = n.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
    if (!vistos.has(k)) vistos.set(k, n);
  }
  return [...vistos.values()];
}

// 03/12 (Felipe: «que cada depósito tenga sus zonas»): la ubicación es POR DEPÓSITO. En etq_config.ubicaciones lo de
// arriba ({skus, familias}) es Villa Domínico (como siempre: lo siguen leyendo el archivo en vivo y el link piloto) y
// cada otro depósito va en `depositos.<id>` ({ mdq: {skus, familias} }).
const objeto = (v) => (v && typeof v === 'object' ? v : {});
/** 'vd' | 'mdq' a partir del nombre del depósito («Mar del Plata», «MDQ»…); cualquier otro → Villa Domínico. */
export const depDe = (deposito) => (/mar\s*del\s*plata|\bmdq\b|\bmdp\b/i.test(String(deposito || '')) ? 'mdq' : 'vd');
/** Lo guardado de UN depósito: { skus, familias } (crudo). */
export function ubicDeposito(valor, dep = 'vd') {
  const v = objeto(valor);
  const sub = dep === 'vd' ? v : objeto(objeto(v.depositos)[dep]);
  return { skus: objeto(sub.skus), familias: Array.isArray(sub.familias) ? sub.familias : [] };
}
/** Vuelve a armar el valor completo con lo nuevo de un depósito (sin tocar los otros). */
export function conUbicDeposito(valor, dep = 'vd', sub = {}) {
  const v = objeto(valor);
  const limpio2 = { skus: objeto(sub.skus), familias: Array.isArray(sub.familias) ? sub.familias : [] };
  if (dep === 'vd') return { ...v, ...limpio2 };
  return { ...v, depositos: { ...objeto(v.depositos), [dep]: limpio2 } };
}

/** Config guardada → forma pareja. { skus: {SKU: {prep, zona, pasillo}}, familias: [{prefijo, prep, zona, pasillo}] } */
export function ubicacionesDe(valor) {
  const v = valor && typeof valor === 'object' ? valor : {};
  const skus = {};
  for (const [sku, u] of Object.entries(v.skus || {})) {
    const k = normSku(sku);
    if (!k || !u) continue;
    const fila = { prep: nombrePrep(u.prep), zona: limpio(u.zona).toUpperCase(), pasillo: limpio(u.pasillo) };
    if (fila.prep || fila.zona || fila.pasillo) skus[k] = fila;
  }
  const familias = (Array.isArray(v.familias) ? v.familias : [])
    .map((f) => ({ prefijo: normSku(f.prefijo), prep: nombrePrep(f.prep), zona: limpio(f.zona).toUpperCase(), pasillo: limpio(f.pasillo) }))
    .filter((f) => f.prefijo && (f.prep || f.zona || f.pasillo));
  return { skus, familias };
}

/** Preparador, zona y pasillo de un SKU: lo cargado para el SKU manda; si falta un dato, el de la familia (el prefijo más largo que coincida). */
export function ubicacionDe(sku, ubic) {
  const k = normSku(sku);
  const { skus = {}, familias = [] } = ubic || {};
  const propio = skus[k] || {};
  const fam = familias.filter((f) => k.startsWith(f.prefijo)).sort((a, b) => b.prefijo.length - a.prefijo.length)[0] || {};
  return { prep: propio.prep || fam.prep || '', zona: propio.zona || fam.zona || '', pasillo: propio.pasillo || fam.pasillo || '' };
}

/**
 * envios: pendientes del CRM [{id, date_created, full, cancelled, lines:[{sku, qty, description, item_id}]}]
 * hechos: Set de envíos ya escaneados · hoy: 'AAAA-MM-DD' · lineasPor: {envio: lines con título} (opcional)
 * → filas [{sku, producto, hoy, atrasadas, total, prep, zona, pasillo}] ordenadas como la planilla (hoy, después total).
 */
/* 4/12 (Felipe: «el Drive dice 27 atrasados y muchos son del 03/12»): antes «atrasada» = creada un día anterior, y lo que
   entra después del último corte (14:00) del día hábil anterior va en el primer corte de HOY, no está atrasado.
   Regla: si Mercado Libre da fecha límite de despacho, atrasada = esa fecha ya pasó antes de hoy. Si no, atrasada = creada
   antes de las 14:00 (hora argentina) del día hábil anterior (el lunes cuenta desde el viernes 14:00). */
const DIA = 86400000;
const fechaAR = (t) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
export function arrastreDesde(hoy, corteFinal = 14) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ''))) return null;
  let t = Date.parse(hoy + 'T00:00:00-03:00') - DIA;
  for (let i = 0; i < 7 && [0, 6].includes(new Date(t + 12 * 3600000).getUTCDay()); i++) t -= DIA;
  return t + corteFinal * 3600000;
}
export function esAtrasada(s, hoy, corteFinal = 14) {
  if (!s || !hoy) return false;
  const lim = Date.parse(s.dispatch_by || '');
  if (Number.isFinite(lim)) return fechaAR(lim) < hoy;
  const creado = Date.parse(s.date_created || '');
  const desde = arrastreDesde(hoy, corteFinal);
  return Number.isFinite(creado) && desde != null && creado < desde;
}

export function queFaltaPreparar(envios = [], { hechos = new Set(), hoy = '', ubic = null, lineasPor = {} } = {}) {
  const por = new Map();
  for (const s of envios) {
    if (!s || s.full || s.cancelled || hechos.has(s.id)) continue;
    const atrasada = esAtrasada(s, hoy);
    for (const l of (lineasPor[s.id] || s.lines || [])) {
      const sku = normSku(l.sku) || `SIN SKU (${l.item_id || '?'})`;
      const fila = por.get(sku) || { sku, producto: '', hoy: 0, atrasadas: 0, total: 0 };
      const q = Number(l.qty) || 0;
      if (atrasada) fila.atrasadas += q; else fila.hoy += q;
      fila.total += q;
      // 02/12: la variación elegida va con el producto («Balde 10 L Blanco» con «Color: Rojo» → se prepara ROJO).
      if (!fila.producto && l.description) fila.producto = String(l.description).trim() + (l.variacion ? ` — ${l.variacion}` : '');
      else if (!fila.producto && l.variacion) fila.producto = l.variacion;
      por.set(sku, fila);
    }
  }
  return [...por.values()]
    .map((f) => ({ ...f, ...ubicacionDe(f.sku, ubic) }))
    .sort((a, b) => b.hoy - a.hoy || b.total - a.total || a.sku.localeCompare(b.sku));
}

const pasilloNum = (p) => { const n = parseFloat(String(p).replace(',', '.')); return Number.isFinite(n) ? n : Infinity; };

// 03/12: el orden de las zonas es el de cada depósito («Zonas del depósito»); sin lista, el de fábrica.
const zonaIdx = (z, zonas = ZONAS) => { const i = zonas.indexOf(z); return z ? (i < 0 ? zonas.length : i) : zonas.length + 1; };
const porUbicacion = (a, b, zonas = ZONAS) => zonaIdx(a.zona, zonas) - zonaIdx(b.zona, zonas) || String(a.zona).localeCompare(String(b.zona)) || pasilloNum(a.pasillo) - pasilloNum(b.pasillo) || String(a.pasillo).localeCompare(String(b.pasillo)) || b.total - a.total;
/** Orden: 'preparador' (por defecto, Diego: preparador → zona → pasillo; lo que falta al final), 'ubicacion' (zona →
 * pasillo, numérico: A-2 antes que A-10) u 'hoy' (como la planilla vieja). */
export function ordenar(filas = [], orden = 'preparador', zonas = ZONAS) {
  const porUbic = (a, b) => porUbicacion(a, b, zonas?.length ? zonas : ZONAS);
  if (orden === 'hoy') return filas;
  if (orden === 'sku') return [...filas].sort((a, b) => a.sku.localeCompare(b.sku));
  if (orden === 'total') return [...filas].sort((a, b) => b.total - a.total || a.sku.localeCompare(b.sku));
  if (orden === 'atrasadas') return [...filas].sort((a, b) => b.atrasadas - a.atrasadas || b.total - a.total || a.sku.localeCompare(b.sku));
  if (orden === 'ubicacion') return [...filas].sort(porUbic);
  return [...filas].sort((a, b) => (a.prep ? 0 : 1) - (b.prep ? 0 : 1) || String(a.prep).localeCompare(String(b.prep)) || porUbic(a, b));
}

/** Agrupa por preparador (los sin preparador al final), cada grupo con su total de unidades. */
export function porPreparador(filas = []) {
  const grupos = new Map();
  for (const f of filas) {
    const k = f.prep || '';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(f);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b))
    .map(([prep, filasDe]) => ({ prep, filas: filasDe, total: filasDe.reduce((s, f) => s + f.total, 0) }));
}

const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** 02/12 (Felipe: «los filtros no hacen nada»): filtros reales por preparador, zona y texto (SKU o producto).
 *  prep/zona: '' = todos, '-' = sin asignar. */
export function filtrarPreparar(filas = [], { prep = '', zona = '', q = '' } = {}) {
  const texto = sinTilde(q).trim();
  return filas.filter((f) => (!prep || (prep === '-' ? !f.prep : f.prep === prep))
    && (!zona || (zona === '-' ? !f.zona : f.zona === zona))
    && (!texto || sinTilde(f.sku + ' ' + (f.producto || '')).includes(texto)));
}

/** Valores presentes para armar los filtros (lo que de verdad hay en la lista). */
export function opcionesFiltro(filas = [], campo) {
  const vals = [...new Set(filas.map((f) => f[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es', { numeric: true }));
  return { vals, sinAsignar: filas.some((f) => !f[campo]) };
}

export const COLUMNAS = ['SKU', 'Producto', 'Hoy', 'Atrasadas', 'Total', 'PREPARADOR', 'ZONA', 'PASILLO'];

/** CSV como la planilla de Diego (separado por punto y coma, abre directo en Excel en español). */
export function csvPreparar(filas = []) {
  const celda = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [COLUMNAS, ...filas.map((f) => [f.sku, f.producto, f.hoy, f.atrasadas, f.total, f.prep, f.zona, f.pasillo])].map((r) => r.map(celda).join(';')).join('\n');
}

/** Guarda o borra la ubicación de un SKU en la config (devuelve una config nueva). */
export function conUbicacionSku(valor, sku, datos, dep = 'vd') {
  const v = ubicacionesDe(ubicDeposito(valor, dep));
  const k = normSku(sku);
  const fila = { prep: nombrePrep(datos.prep), zona: limpio(datos.zona).toUpperCase(), pasillo: limpio(datos.pasillo) };
  const skus = { ...v.skus };
  if (fila.prep || fila.zona || fila.pasillo) skus[k] = fila; else delete skus[k];
  return conUbicDeposito(valor, dep, { skus, familias: v.familias });
}

/** Reemplaza las reglas por familia (prefijo de SKU). */
export function conFamilias(valor, familias, dep = 'vd') {
  return conUbicDeposito(valor, dep, { skus: ubicacionesDe(ubicDeposito(valor, dep)).skus, familias: ubicacionesDe({ familias }).familias });
}

/** 02/12 (Felipe: «que me dejes buscar por producto»): Etiquetas → Pendientes. Busca en el título de la publicación,
 *  el SKU, el número de envío y la cuenta (sin tildes ni mayúsculas; varias palabras = todas tienen que estar). */
export function buscarPendientes(envios = [], q = '', lineasPor = {}) {
  const palabras = sinTilde(q).split(/\s+/).filter(Boolean);
  if (!palabras.length) return envios;
  return envios.filter((s) => {
    const lineas = [...(lineasPor[s.id] || []), ...(s.lines || [])];
    const texto = sinTilde([s.id, s.account, ...lineas.flatMap((l) => [l.sku, l.description, l.variacion, l.item_id, ...(Array.isArray(l.sku_options) ? l.sku_options : [])])].filter(Boolean).join(' '));
    return palabras.every((p) => texto.includes(p));
  });
}

/** 02/12 (Felipe: «pendientes y qué falta preparar, que puedan filtrarse»): filtros comunes a la lista y a la planilla.
 *  tipo: logistic_type · cuenta: nombre de la cuenta · prep: preparador ('-' = sin preparador). */
export function filtrarEnvios(envios = [], { tipo = '', cuenta = '', prep = '' } = {}, ubic = null) {
  return envios.filter((s) => (!tipo || s.logistic_type === tipo)
    && (!cuenta || (s.account || '') === cuenta)
    && (!prep || (s.lines || []).some((l) => { const p = ubicacionDe(l.sku, ubic).prep; return prep === '-' ? !p : p === prep; })));
}

/** Preparadores presentes en los envíos (para armar el filtro). */
export function preparadoresDe(envios = [], ubic = null) {
  const set = new Set(); let sin = false;
  for (const s of envios) for (const l of s.lines || []) { const p = ubicacionDe(l.sku, ubic).prep; if (p) set.add(p); else sin = true; }
  return { vals: [...set].sort((a, b) => a.localeCompare(b, 'es')), sinAsignar: sin };
}
