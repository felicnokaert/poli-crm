// 10/12 (Diego: «CLASIFICAR, necesito hacerlo más en masa… si querés bajar archivo y lo completo»): Stock → Clasificar →
// «Bajar planilla» arma un Excel con los productos que se ven (con los filtros de arriba) y lo que ya tienen cargado;
// Diego lo completa y lo sube con «Subir planilla». Se muestra qué cambia antes de guardar. Celda vacía = no se toca.
// Lógica pura (la pantalla es StockClasificar.jsx).
import { UNIDADES, normSku } from './stock-clasificar.mjs';

const sinTilde = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// [clave, título en la planilla, tipo]. sino = Sí/No; num = número; um = unidad; txt = texto; ubic = ubicación del depósito.
export const COLUMNAS = [
  ['sku', 'SKU', 'clave'],
  ['nombre', 'Producto', 'info'],
  ['um', 'Unidad', 'um'],
  ['presentacion', 'Presentación', 'txt'],
  ['es_tambor', 'Tambor', 'sino'],
  ['es_maquina', 'Máquina', 'sino'],
  ['es_repuesto', 'Repuesto', 'sino'],
  ['conteo', 'Se cuenta', 'sino'],
  ['dosificado', 'Se dosifica', 'sino'],
  ['stock_minimo', 'Stock mínimo', 'num'],
  ['demora_dias', 'Demora (días)', 'num'],
  ['prep', 'Preparador', 'ubic'],
  ['zona', 'Zona', 'ubic'],
  ['pasillo', 'Pasillo', 'ubic'],
];

// Vista «Depósito» (Diego, 10/12): solo lo del depósito. Títulos viejos que también se aceptan al subir.
const DEPOSITO = new Set(['sku', 'nombre', 'um', 'conteo', 'dosificado', 'prep', 'zona', 'pasillo']);
const ALIAS = { conteo: 'Conteo', dosificado: 'Dosificado' };
export const columnasDe = (deposito = false) => (deposito ? COLUMNAS.filter(([k]) => DEPOSITO.has(k)) : COLUMNAS);

const siNo = (v) => (v === true ? 'Sí' : v === false ? 'No' : '');

/** Filas de la planilla (matriz de textos, con encabezado) para los productos que se ven. */
export function filasPlanilla(rows = [], config = new Map(), ubicDe = () => ({}), { deposito = false } = {}) {
  const COLS = columnasDe(deposito);
  const out = [COLS.map(([, t]) => t)];
  const vistos = new Set();
  for (const row of rows) {
    const sku = normSku(row.sku);
    if (!sku || vistos.has(sku)) continue;
    vistos.add(sku);
    const f = config.get(sku) || {};
    const u = ubicDe(sku) || {};
    out.push(COLS.map(([k, , tipo]) => {
      if (k === 'sku') return sku;
      if (k === 'nombre') return String(row.name || '');
      if (tipo === 'sino') return siNo(f[k]);
      if (tipo === 'ubic') return String(u[k] || '');
      return f[k] == null ? '' : String(f[k]);
    }));
  }
  return out;
}

/** Lee un CSV (coma, punto y coma o tabulación; respeta comillas). Devuelve una matriz de textos. */
export function leerCsv(texto = '') {
  const t = String(texto).replace(/^﻿/, '');
  const primera = t.split(/\r?\n/)[0] || '';
  const sep = [';', '\t', ','].sort((a, b) => primera.split(b).length - primera.split(a).length)[0];
  const filas = []; let fila = []; let celda = ''; let comillas = false;
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { celda += '"'; i += 1; } else if (c === '"') comillas = false; else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i += 1; fila.push(celda); filas.push(fila); fila = []; celda = ''; }
    else celda += c;
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila); }
  return filas.filter((f) => f.some((x) => String(x).trim()));
}

function leerSiNo(v) {
  const s = sinTilde(v);
  if (!s) return undefined;
  if (['si', 's', 'x', '1', 'true', 'verdadero'].includes(s)) return true;
  if (['no', 'n', '0', 'false', 'falso'].includes(s)) return false;
  return null; // no se entiende
}
function leerNum(v) {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  const n = Number(s.replace(/\./g, (m, i, all) => (all.includes(',') ? '' : m)).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Compara la planilla subida con lo guardado. matriz: filas de textos con encabezado.
 * Devuelve { cambios: [{ sku, nombre, cambio, ubic, detalle }], errores: [{ fila, sku, motivo }], sinCambios, noEstan: [sku] }.
 * Celda vacía = no se toca. Solo se cambian los productos que están en la lista (rows).
 */
export function compararPlanilla(matriz = [], rows = [], config = new Map(), ubicDe = () => ({})) {
  const res = { cambios: [], errores: [], sinCambios: 0, noEstan: [] };
  if (!matriz.length) { res.errores.push({ fila: 0, sku: '', motivo: 'La planilla está vacía.' }); return res; }
  const titulos = matriz[0].map(sinTilde);
  const col = {};
  for (const [k, t] of COLUMNAS) { let i = titulos.indexOf(sinTilde(t)); if (i < 0 && ALIAS[k]) i = titulos.indexOf(sinTilde(ALIAS[k])); if (i >= 0) col[k] = i; }
  if (col.sku == null) { res.errores.push({ fila: 1, sku: '', motivo: 'Falta la columna «SKU» (usá la planilla que baja la app).' }); return res; }
  const porSku = new Map(rows.map((r) => [normSku(r.sku), r]));
  const unidades = new Map(UNIDADES.map((u) => [sinTilde(u), u]));
  const vistos = new Set();
  matriz.slice(1).forEach((celdas, i) => {
    const n = i + 2;
    const sku = normSku(celdas[col.sku]);
    if (!sku) return;
    if (vistos.has(sku)) { res.errores.push({ fila: n, sku, motivo: 'El SKU está repetido en la planilla: vale la primera fila.' }); return; }
    vistos.add(sku);
    const row = porSku.get(sku);
    if (!row) { res.noEstan.push(sku); return; }
    const f = config.get(sku) || {};
    const u = ubicDe(sku) || {};
    const cambio = {}; const ubic = {}; const detalle = [];
    for (const [k, titulo, tipo] of COLUMNAS) {
      if (col[k] == null || tipo === 'clave' || tipo === 'info') continue;
      const crudo = String(celdas[col[k]] ?? '').trim();
      if (!crudo) continue;
      let v;
      if (tipo === 'sino') { v = leerSiNo(crudo); if (v === null) { res.errores.push({ fila: n, sku, motivo: `«${titulo}»: poné Sí o No (dice «${crudo}»).` }); continue; } }
      else if (tipo === 'num') { v = leerNum(crudo); if (v === null) { res.errores.push({ fila: n, sku, motivo: `«${titulo}»: tiene que ser un número (dice «${crudo}»).` }); continue; } }
      else if (tipo === 'um') { v = unidades.get(sinTilde(crudo)); if (!v) { res.errores.push({ fila: n, sku, motivo: `«Unidad»: «${crudo}» no está en la lista (${UNIDADES.join(', ')}).` }); continue; } }
      else v = crudo;
      const antes = tipo === 'ubic' ? (u[k] || '') : f[k];
      const igual = tipo === 'num' ? Number(antes) === v && antes !== null && antes !== '' && antes !== undefined : tipo === 'sino' ? antes === v : String(antes ?? '') === String(v);
      if (igual) continue;
      if (tipo === 'ubic') ubic[k] = v; else cambio[k] = v;
      const ver = (x) => (tipo === 'sino' ? siNo(x) || '—' : x === '' || x == null ? '—' : String(x));
      detalle.push(`${titulo}: ${ver(antes)} → ${ver(v)}`);
    }
    if (!detalle.length) { res.sinCambios += 1; return; }
    res.cambios.push({ sku, nombre: String(row.name || ''), cambio, ubic, detalle });
  });
  return res;
}

/** Agrupa los cambios de ubicación iguales (para guardarlos de una vez). [{ skus, cambio }] */
export function gruposUbicacion(cambios = []) {
  const m = new Map();
  for (const c of cambios) {
    if (!Object.keys(c.ubic || {}).length) continue;
    const k = JSON.stringify(Object.entries(c.ubic).sort());
    if (!m.has(k)) m.set(k, { skus: [], cambio: c.ubic });
    m.get(k).skus.push(c.sku);
  }
  return [...m.values()];
}

/** Excel de la planilla (con listas desplegables en Unidad y Sí/No). ExcelJS se pasa desde afuera (import dinámico). */
export async function excelPlanilla(matriz, ExcelJS, { deposito = false } = {}) {
  const COLS = columnasDe(deposito);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Clasificar');
  matriz.forEach((f) => ws.addRow(f));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }];
  COLS.forEach(([k, t], i) => { ws.getColumn(i + 1).width = k === 'nombre' ? 46 : k === 'sku' ? 20 : Math.max(10, t.length + 3); });
  const ultima = Math.max(2, matriz.length);
  COLS.forEach(([, , tipo], i) => {
    const lista = tipo === 'sino' ? '"Sí,No"' : tipo === 'um' ? `"${UNIDADES.join(',')}"` : '';
    if (!lista) return;
    for (let r = 2; r <= ultima; r += 1) ws.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [lista] };
  });
  const ayuda = wb.addWorksheet('Cómo completar');
  [
    ['Cómo completar la planilla'],
    ['1. Cambiá solo lo que quieras. Una celda vacía NO borra nada: queda como está en la app.'],
    ['2. No cambies la columna SKU. «Producto» es solo para guiarte (no se guarda).'],
    [deposito ? '3. Se cuenta y Se dosifica: Sí o No.' : '3. Tambor, Máquina, Repuesto, Se cuenta y Se dosifica: Sí o No.'],
    [`4. Unidad: ${UNIDADES.join(', ')}.`],
    ['5. Preparador, Zona y Pasillo son los de este depósito (el que estaba elegido al bajar la planilla).'],
    ['6. Guardala como Excel y subila en Stock → Clasificar → «Subir planilla». Antes de guardar, la app muestra qué cambia.'],
  ].forEach((f) => ayuda.addRow(f));
  ayuda.getRow(1).font = { bold: true };
  ayuda.getColumn(1).width = 110;
  return wb.xlsx.writeBuffer();
}

/** Lee un .xlsx con ExcelJS: primera hoja como matriz de textos. */
export async function leerExcel(buffer, ExcelJS) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  const out = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const f = [];
    for (let c = 1; c <= Math.max(row.cellCount, COLUMNAS.length); c += 1) {
      const v = row.getCell(c).value;
      f.push(v == null ? '' : typeof v === 'object' ? String(v.text ?? v.result ?? (Array.isArray(v.richText) ? v.richText.map((x) => x.text).join('') : '')) : String(v));
    }
    out.push(f);
  });
  return out;
}
