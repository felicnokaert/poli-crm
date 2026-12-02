// 02/12 (seguridad, OK de Felipe): product_costs (costos) solo lo leen administradores y quien tiene permiso de costos
// (Gerencia y Jefe de depósito, o el permiso «costos»). El PRECIO de venta de Contabilium vive en esa misma tabla (columna detail) y lo
// usan pantallas de quien no ve costos (Productos de los comerciales, Stock de quien edita precios). Para ellos la base
// tiene contabilium_precios_sku(): solo sku + precio + precio final, sin costo ni rentabilidad.
// Lógica pura (test/contabilium-precios.test.mjs).

/** Filas de contabilium_precios_sku() → la misma forma que product_costs (sin costo). */
export function priceRowsFromRpc(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.sku)
    .map((row) => ({ sku: row.sku, source: 'contabilium', cost: null, currency: null, detail: { precio: row.precio ?? null, precioFinal: row.precio_final ?? null } }));
}

/**
 * Si las filas de product_costs ya traen precios de Contabilium (la persona ve costos), quedan igual. Si no (la base no
 * se las deja leer), se suman los precios de contabilium_precios_sku(). Si eso también falla, sigue sin ellos: la
 * pantalla muestra «—» en Contabilium, no se rompe.
 */
export async function withContabiliumPrices(costRows, loadRpc) {
  const rows = Array.isArray(costRows) ? costRows : [];
  if (rows.some((row) => row?.source === 'contabilium')) return rows;
  let extra = [];
  try { extra = priceRowsFromRpc(await loadRpc()); } catch { extra = []; }
  return extra.length ? [...rows, ...extra] : rows;
}
