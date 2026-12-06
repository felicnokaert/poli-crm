// 01/12 (Felipe): «Eliminar» productos que no son producto (traslado, mano de obra, envío, ajuste, tipo de cambio…).
// Desaparecen de nuestras listas (Stock / Revisar, rankings, Falta en Conteo / Dosificado) y no vuelven con la próxima
// lectura de Contabilium. No toca Contabilium. Tabla productos_eliminados (si todavía no existe, nada cambia).
export const MOTIVOS = ['Traslado', 'Mano de obra', 'Envío', 'Ajuste', 'Tipo de cambio', 'Servicio', 'Otro'];
export const normSku = (s = '') => String(s).trim().toUpperCase().replace(/\s+/g, '');

// 6/12 (Felipe): «Ocultar» (solo de Stock) es otra cosa que «Eliminar» (de toda la app). Sin la columna nueva
// stock_sku_config.oculto, un oculto se guarda acá con este motivo: no cuenta como eliminado (el ranking lo sigue viendo).
export const MOTIVO_OCULTO = 'Oculto';
export const esOculto = (fila) => String(fila?.motivo || '') === MOTIVO_OCULTO;

/** Lee los eliminados activos: { ok, set (SKU normalizados), filas, ocultos }. Si la tabla no existe todavía: ok false y
 * set vacío. Los «Oculto» van aparte (ocultos), no en set ni en filas. */
export async function cargarEliminados(supabase) {
  if (!supabase?.from) return { ok: false, set: new Set(), filas: [], ocultos: new Set() };
  const { data, error } = await supabase.from('productos_eliminados').select('sku,nombre,motivo,activo,eliminado_por,eliminado_at').eq('activo', true).limit(5000);
  if (error) return { ok: false, set: new Set(), filas: [], ocultos: new Set() };
  return separarEliminados(data || []);
}

/** Filas activas de productos_eliminados → eliminados de verdad y ocultos (solo Stock). */
export function separarEliminados(rows = []) {
  const filas = rows.filter((f) => !esOculto(f));
  return { ok: true, set: new Set(filas.map((f) => normSku(f.sku))), filas, ocultos: new Set(rows.filter(esOculto).map((f) => normSku(f.sku))) };
}

/** Saca de una lista lo eliminado (por el campo sku, o el que se indique). */
export const sinEliminados = (rows = [], set = new Set(), campo = 'sku') => (set.size ? rows.filter((row) => !set.has(normSku(row?.[campo]))) : rows);

/** Aviso antes de eliminar: si el SKU está en el catálogo activo, es un producto de verdad (avisar con su nombre). */
export function avisoSkuExistente(sku, catalogo = []) {
  const k = normSku(sku);
  const hit = catalogo.find((p) => normSku(p.sku) === k);
  return hit ? `Ojo: el SKU ${sku} ya existe en el catálogo como «${hit.name || hit.nombre || sku}».` : '';
}

export async function eliminarProducto(supabase, { sku, nombre = '', motivo = '' }) {
  const { error } = await supabase.from('productos_eliminados').upsert({ sku: normSku(sku), nombre: String(nombre || '').slice(0, 200), motivo, activo: true, eliminado_at: new Date().toISOString() }, { onConflict: 'sku' });
  if (error) throw error;
}
export async function restaurarProducto(supabase, sku) {
  const { error } = await supabase.from('productos_eliminados').update({ activo: false }).eq('sku', normSku(sku));
  if (error) throw error;
}

const faltaColumnaOculto = (error) => /oculto/i.test(String(error?.message || '')) && /column|schema cache|could not find/i.test(String(error?.message || ''));

/** Oculta SKU de Stock (6/12). Con la columna stock_sku_config.oculto guarda ahí (Diego y administradores); sin ella,
 * los administradores lo guardan como eliminado con motivo «Oculto». Devuelve { modo: 'columna' | 'eliminados' }. */
export async function ocultarSkus(supabase, skus = [], { quien = '', nombres = new Map(), puedeEliminados = false, now = new Date() } = {}) {
  const lista = [...new Set(skus.map(normSku).filter(Boolean))];
  if (!lista.length) return { modo: 'nada' };
  const at = now.toISOString();
  const { error } = await supabase.from('stock_sku_config').upsert(lista.map((sku) => ({ sku, oculto: true, updated_at: at, updated_by: String(quien || '').slice(0, 120) || null })), { onConflict: 'sku' });
  if (!error) return { modo: 'columna' };
  if (!faltaColumnaOculto(error)) throw error;
  if (!puedeEliminados) throw new Error('Para ocultar falta un cambio en la base (lo aprueba Felipe). Mientras tanto lo puede hacer un administrador.');
  const { error: e2 } = await supabase.from('productos_eliminados').upsert(lista.map((sku) => ({ sku, nombre: String(nombres.get(sku) || '').slice(0, 200), motivo: MOTIVO_OCULTO, activo: true, eliminado_at: at })), { onConflict: 'sku' });
  if (e2) throw e2;
  return { modo: 'eliminados' };
}

/** «Mostrar de nuevo»: saca la marca de oculto de los dos lugares (lo que no aplica se ignora). */
export async function mostrarSkus(supabase, skus = [], { quien = '', now = new Date() } = {}) {
  const lista = [...new Set(skus.map(normSku).filter(Boolean))];
  if (!lista.length) return;
  const { error } = await supabase.from('stock_sku_config').update({ oculto: false, updated_at: now.toISOString(), updated_by: String(quien || '').slice(0, 120) || null }).in('sku', lista);
  if (error && !faltaColumnaOculto(error)) throw error;
  await supabase.from('productos_eliminados').update({ activo: false }).in('sku', lista).eq('motivo', MOTIVO_OCULTO);
}
