// 01/12 (Felipe): «Eliminar» productos que no son producto (traslado, mano de obra, envío, ajuste, tipo de cambio…).
// Desaparecen de nuestras listas (Stock / Revisar, rankings, Falta en Conteo / Dosificado) y no vuelven con la próxima
// lectura de Contabilium. No toca Contabilium. Tabla productos_eliminados (si todavía no existe, nada cambia).
export const MOTIVOS = ['Traslado', 'Mano de obra', 'Envío', 'Ajuste', 'Tipo de cambio', 'Servicio', 'Otro'];
export const normSku = (s = '') => String(s).trim().toUpperCase().replace(/\s+/g, '');

/** Lee los eliminados activos: { ok, set (SKU normalizados), filas }. Si la tabla no existe todavía: ok false y set vacío. */
export async function cargarEliminados(supabase) {
  if (!supabase?.from) return { ok: false, set: new Set(), filas: [] };
  const { data, error } = await supabase.from('productos_eliminados').select('sku,nombre,motivo,activo,eliminado_por,eliminado_at').eq('activo', true).limit(5000);
  if (error) return { ok: false, set: new Set(), filas: [] };
  const filas = data || [];
  return { ok: true, set: new Set(filas.map((f) => normSku(f.sku))), filas };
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
