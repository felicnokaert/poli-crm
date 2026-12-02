// 02/12 (Felipe pasó el PDF de Zipnova; el orquestador lo dejó en docs/zipnova-medidas-2026-12-02.csv): medidas del
// PAQUETE 1 de cada SKU (el envío de 1 unidad o del pack). Respaldo del Depósito 3D cuando el SKU no tiene medidas de caja
// (se dibuja la unidad con esas medidas) y botón «Completar medidas del paquete (Zipnova)» en Stock → Clasificar.
// 02/12 (Felipe): son las medidas del PAQUETE de envío (paquete_*), no las de la caja de N (caja_*).
const norm = (s) => String(s || '').trim().toUpperCase();

/** CSV → Map SKU → { nombre, alto_cm, ancho_cm, largo_cm, peso_kg } (solo filas con las tres medidas). */
export function parseZipnova(texto = '') {
  const out = new Map();
  const lineas = String(texto).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const cab = (lineas.shift() || '').split(',').map((c) => c.trim().toLowerCase());
  const i = (k) => cab.indexOf(k);
  for (const l of lineas) {
    // el nombre puede traer comas entre comillas
    const celdas = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()) || [];
    const sku = norm(celdas[i('sku')]);
    const n = (k) => { const v = Number(String(celdas[i(k)] || '').replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null; };
    const fila = { nombre: celdas[i('nombre')] || '', alto_cm: n('alto_cm'), ancho_cm: n('ancho_cm'), largo_cm: n('largo_cm'), peso_kg: n('peso_kg') };
    if (sku && fila.alto_cm && fila.ancho_cm && fila.largo_cm) out.set(sku, fila);
  }
  return out;
}

let cache = null;
/** Se baja recién cuando hace falta (no pesa en el arranque). */
export function cargarZipnova() {
  // copia servida de docs/zipnova-medidas-2026-12-02.csv (public/zipnova-medidas.csv)
  if (!cache) cache = fetch('/zipnova-medidas.csv').then((r) => (r.ok ? r.text() : '')).then(parseZipnova).catch(() => new Map());
  return cache;
}

/** SKU de 1 unidad (termina en -1): el paquete de Zipnova es la unidad. */
export const esDeUnaUnidad = (sku) => /-1$/.test(norm(sku));

/** Config con respaldo para el 3D: si el SKU no tiene medidas de caja, se dibuja con las del PAQUETE (1 por bulto):
 *  las guardadas en Stock → Clasificar («Medidas del paquete») y, si no hay, las del CSV de Zipnova. No se guarda nada. */
export function conRespaldoZipnova(cfg = {}, zip = null) {
  if (cfg.caja_alto_cm && cfg.caja_ancho_cm && cfg.caja_largo_cm) return cfg;
  if (cfg.paquete_alto_cm && cfg.paquete_ancho_cm && cfg.paquete_largo_cm) return { ...cfg, caja_alto_cm: cfg.paquete_alto_cm, caja_ancho_cm: cfg.paquete_ancho_cm, caja_largo_cm: cfg.paquete_largo_cm, unidades_por_caja: 1, desdePaquete: true };
  if (!zip) return cfg;
  return { ...cfg, caja_alto_cm: zip.alto_cm, caja_ancho_cm: zip.ancho_cm, caja_largo_cm: zip.largo_cm, unidades_por_caja: 1, desdeZipnova: true };
}
