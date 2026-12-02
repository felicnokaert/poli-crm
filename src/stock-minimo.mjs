// 02/12 (Felipe): el STOCK MÍNIMO vale para TODOS los productos activos, no solo Tambores y Máquinas.
//  - Se carga por SKU en Stock → Clasificar (columna «Mínimo» y «Aplicar a los marcados»).
//  - En la Hoja: estado/filtro «Bajo el mínimo» (con lo contado menos lo que salió, como el resto de la Hoja).
//  - Campanita: UN solo aviso agrupado con la lista (Gerencia, administradores y Diego), no uno por producto.
//  - Gerencia: «N productos bajo el mínimo» con link a la lista.
// Lógica pura.
const norm = (sku) => String(sku || '').trim().toUpperCase();
const nf = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 });

/** Mínimo cargado de un SKU (o null). */
export function minimoDe(config = new Map(), sku = '') {
  const v = config.get(norm(sku))?.stock_minimo;
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Total de una fila de la Hoja: cada depósito con lo neto (contado − salidas) si lo hay; si no, lo contado. */
export function totalHoja(row = {}) {
  let total = 0; let hay = false;
  for (const [cell, neto] of [[row.vd, row.vdNeto], [row.mdq, row.mdqNeto]]) {
    if (!cell) continue;
    hay = true;
    total += neto != null ? Number(neto) : Number(cell.count) || 0;
  }
  return hay ? total : null;
}

/** ¿La fila de la Hoja está bajo su mínimo? Sin conteo cuenta como 0 (si tiene mínimo, falta). */
export function bajoMinimoHoja(row = {}, config = new Map()) {
  const min = minimoDe(config, row.sku);
  if (min == null || min <= 0) return false;
  return (totalHoja(row) ?? 0) < min;
}

/** Filas bajo el mínimo (lo que más falta, en proporción, primero). */
export function listaBajoMinimo(rows = [], config = new Map()) {
  return rows.filter((row) => bajoMinimoHoja(row, config))
    .map((row) => ({ ...row, minimo: minimoDe(config, row.sku), total: totalHoja(row) ?? 0 }))
    .sort((a, b) => a.total / a.minimo - b.total / b.minimo || String(a.name || '').localeCompare(String(b.name || ''), 'es'));
}

/** Desde lo último contado (campanita y Gerencia, fuera de la Hoja): [{sku, nombre, total, minimo, demora, bajo}]. */
export function filasMinimo(config = new Map(), counts = [], nombres = new Map()) {
  const totales = new Map(); const nombre = new Map();
  for (const c of counts) {
    const k = norm(c.sku);
    totales.set(k, (totales.get(k) || 0) + (Number(c.count) || 0));
    if (!nombre.has(k) && c.name) nombre.set(k, c.name);
  }
  const out = [];
  for (const [sku, f] of config) {
    const minimo = minimoDe(config, sku);
    if (minimo == null || minimo <= 0 || sku.startsWith('__')) continue;
    const total = totales.get(norm(sku)) ?? 0;
    out.push({ sku: norm(sku), nombre: nombre.get(norm(sku)) || nombres.get(norm(sku)) || '', total, minimo, demora: f.demora_dias ?? null, bajo: total < minimo });
  }
  return out.sort((a, b) => Number(b.bajo) - Number(a.bajo) || a.total / a.minimo - b.total / b.minimo || a.sku.localeCompare(b.sku));
}

/** UN aviso para la campanita con la lista (o ninguno). El id cambia si cambia la lista, para que vuelva a avisar. */
export function avisoMinimo(filas = [], hoy = new Date().toISOString().slice(0, 10)) {
  const bajos = filas.filter((f) => f && f.bajo);
  if (!bajos.length) return [];
  const nombres = bajos.map((f) => f.nombre || f.sku);
  const lista = bajos.slice(0, 4).map((f) => `${f.nombre || f.sku} (${nf(f.total)} de ${nf(f.minimo)})`).join(' · ');
  return [{
    id: `minimo:${hoy}:${bajos.map((f) => f.sku).sort().join(',').slice(0, 200)}`,
    kind: 'action', group: 'Stock mínimo', view: 'stock', stockStatus: 'minimo',
    title: bajos.length === 1 ? `1 producto bajo el mínimo: ${nombres[0]}` : `${bajos.length} productos bajo el mínimo`,
    detail: bajos.length > 4 ? `${lista} y ${bajos.length - 4} más` : lista,
    at: hoy, weight: 2,
  }];
}
