// 03/12 (Felipe: «el ranking de productos tiene AJUSTE, costo de envío, flete, mano de obra…»). UNA sola lista de lo que
// NO es producto, usada por el ranking, la ganancia, Gerencia y Stock. Tres clases:
//  - 'ajuste'   : no es una venta (ajustes contables, «ADM»). No suma en ventas, ni en ranking, ni en ganancia.
//               OJO: el 09/2026 hay un renglón AJUSTE de USD 1.300.000 en una COT de POLIPLAST («ch rechazado»).
//  - 'impuesto' : el renglón «IMPUESTO INTERNO» de la COT (ya era así, tax-lines.mjs). No es venta.
//  - 'servicio' : sí es venta (se cobró), pero no es un producto: envíos, fletes, mano de obra, aplicación por m²/m³,
//                 viáticos, señas de trabajos. Suma en ventas; no entra en ranking, stock ni ganancia por producto.
// Además, lo que un administrador marca en Stock → Clasificar como «No es producto» (stock_sku_config.tipo =
// 'no_producto') cuenta como 'servicio'. Lógica pura, sin red.
import { isInternalTaxLine } from './tax-lines.mjs';

const clean = (value = '') => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
const plain = (value = '') => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Códigos vistos en Contabilium (03/12) → clase.
export const NON_PRODUCT_CODES = new Map([
  ['AJUSTE', 'ajuste'], ['ADM', 'ajuste'],
  ['IMPINTERNO', 'impuesto'], ['IMP.INT', 'impuesto'], ['IMP-IN-08', 'impuesto'],
  ['1001-ENVIO', 'servicio'], ['1001-12', 'servicio'], ['FLETE', 'servicio'], ['1001-TRASLADOS', 'servicio'],
  ['MO', 'servicio'], ['MO-CA', 'servicio'], ['MO-M2XMA-1', 'servicio'], ['MDO-APU', 'servicio'], ['01-1002', 'servicio'],
  ['1001-APLICACIONDEPU', 'servicio'], ['PUEXP-1M2-25MM', 'servicio'], ['APF-1M2-1MM', 'servicio'], ['POLIUREA', 'servicio'],
]);
// Prefijos de código (mano de obra «MO-…», «MDO-…», impuesto interno «IMP.INT…»).
const CODE_PATTERNS = [[/^IMP\.?INT/, 'impuesto'], [/^AJUSTE/, 'ajuste'], [/^MO-/, 'servicio'], [/^MDO-/, 'servicio']];
// Nombres (sin acentos, en minúscula).
const NAME_PATTERNS = [
  [/impuesto\s+interno/, 'impuesto'],
  [/^ajuste\b/, 'ajuste'],
  [/mano\s+de\s+obra/, 'servicio'],
  [/^servicio\b/, 'servicio'],
  [/^(costo\s+de\s+)?env[io]os?\b|^envio\b/, 'servicio'],
  [/\bflete\b/, 'servicio'],
  [/\bviaticos?\b/, 'servicio'],
  [/\bse[nñ]a\s+(de\s+)?trabajo/, 'servicio'],
  [/^aplicacion\b.*\bx\s?m[23]\b/, 'servicio'],
  [/^inyeccion\b.*\b(precio\s+)?x\s?m[23]\b/, 'servicio'],
];

export const NON_PRODUCT_LABEL = { ajuste: 'Ajuste (no es venta)', impuesto: 'Impuesto interno', servicio: 'Servicio o envío' };

/** Clase de un renglón ({ codigo, nombre }) o '' si es un producto. marked: Set de SKU marcados como «No es producto». */
export function nonProductKind(line = {}, marked = null) {
  if (isInternalTaxLine(line)) return 'impuesto';
  const code = clean(line.codigo);
  if (code) {
    if (NON_PRODUCT_CODES.has(code)) return NON_PRODUCT_CODES.get(code);
    for (const [pattern, kind] of CODE_PATTERNS) if (pattern.test(code)) return kind;
    if (marked && marked.has(code)) return 'servicio';
  }
  const name = plain(line.nombre).trim();
  if (name) for (const [pattern, kind] of NAME_PATTERNS) if (pattern.test(name)) return kind;
  return '';
}

export const isNonProduct = (line, marked = null) => nonProductKind(line, marked) !== '';
// No es una venta (no suma en totales de ventas).
export const isNotSale = (line, marked = null) => { const kind = nonProductKind(line, marked); return kind === 'ajuste' || kind === 'impuesto'; };

/** Filas de stock_sku_config → Set de SKU marcados como «No es producto». */
export const markedNonProducts = (config = []) => new Set((config || []).filter((row) => row?.tipo === 'no_producto').map((row) => clean(row.sku)));

/** Lista central (Stock → Clasificar): los códigos fijos y los marcados en stock_sku_config (Map sku → fila).
 *  [{ sku, clase, origen: 'fijo' | 'marcado' }], ordenada por código. */
export function nonProductList(config = new Map()) {
  const out = new Map();
  for (const [sku, clase] of NON_PRODUCT_CODES) out.set(sku, { sku, clase, origen: 'fijo' });
  for (const [sku, fila] of config || []) if (fila?.tipo === 'no_producto' && !out.has(clean(sku))) out.set(clean(sku), { sku: clean(sku), clase: 'servicio', origen: 'marcado' });
  return [...out.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}
