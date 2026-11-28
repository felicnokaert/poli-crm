// Qué productos del catálogo maestro están cargados en la app de conteo y en Dosificado (28/11, Felipe: «tienen que estar
// todos los productos en catálogo, conteo, dosificado y stock»). Lógica pura: la usan Stock (marca «Falta en Conteo /
// Dosificado») y Dosificado (qué cuenta como químico). Se prueba en test/catalogo-apps.test.mjs.
import { normCode } from '../stock-sheet.mjs';

// Dosificado = solo químicos (regla de Felipe): los kits y productos que se dosifican, por prefijo de SKU.
export const FAMILIAS_QUIMICAS = [/^KT-(420|560|618|619|628|710|740)-/, /^KT-GC\d/, /^KT-R29-/, /^KT-REPOXI-/, /^KT-KRYPTON-/, /^KT-PM778-/, /^KIT-4KG-FV/, /^RE-608-/, /^RD-130-/, /^SL-/, /^DP-/, /^MEK-/, /^MH1001/, /^MONOMERO/, /^ADHEPLAST-/, /^DM-010530/, /^KR-IMPERMAX/, /^KR-IMPRIMACION/, /^PG-F/, /^PG-SET/];
export const esQuimico = (sku = '') => FAMILIAS_QUIMICAS.some((re) => re.test(String(sku).trim().toUpperCase()));

const skuDe = (item) => (item && typeof item === 'object' ? item.sku : item);

/** SKU de la app de conteo: catálogo base (principal y producción) + agregados − eliminados. */
export function conteoSkus(base, extra) {
  const out = new Set();
  const b = base && typeof base === 'object' ? base : {};
  const e = extra && typeof extra === 'object' ? extra : {};
  const fuera = new Set((Array.isArray(e.eliminados) ? e.eliminados : []).map((x) => normCode(skuDe(x))));
  [...(b.ITEMS || []), ...(b.ITEMS_PROD || []), ...(Array.isArray(e.agregados) ? e.agregados : [])].forEach((item) => {
    const key = normCode(skuDe(item));
    if (key && !fuera.has(key)) out.add(key);
  });
  return out;
}

/** SKU activos de Dosificado (dosif_catalogo). */
export const dosifSkus = (rows = []) => new Set((rows || []).filter((r) => r && r.activo !== false).map((r) => normCode(r.sku)).filter(Boolean));

/** Lista para Diego: lo del catálogo activo que falta en Conteo o (si es químico) en Dosificado; lo que más se vende primero. */
export function faltantes(sheet = []) {
  return sheet
    .filter((row) => row.inCatalog && (row.inConteo === false || row.inDosif === false))
    .map((row) => ({ sku: row.sku, name: row.name, family: row.family, subfamily: row.subfamily, falta: [row.inConteo === false ? 'Conteo' : '', row.inDosif === false ? 'Dosificado' : ''].filter(Boolean).join(' y '), sales12: row.sales12 }))
    .sort((a, b) => (b.sales12 ?? -1) - (a.sales12 ?? -1) || a.name.localeCompare(b.name, 'es'));
}

const celda = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function faltantesCsv(rows = []) {
  const cab = ['SKU', 'Producto', 'Familia', 'Subfamilia', 'Falta en', 'Ventas 12 meses'];
  return '﻿' + [cab, ...rows.map((r) => [r.sku, r.name, r.family, r.subfamily, r.falta, r.sales12 ?? ''])].map((l) => l.map(celda).join(';')).join('\n');
}
