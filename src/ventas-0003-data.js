// Ventas → «Ventas 0003» (11/12): lectura y asignación. Lógica pura en src/ventas-0003.mjs.
// Funciones de la base (migración supabase/migrations/20261211_ventas_vendedor.sql): ventas_0003_vendedor(desde, hasta)
// y asignar_vendedor_ventas(items, vendedor). Sin la migración aplicada devuelven { missing: true } y la pantalla avisa.
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.

const MISSING_FN = /PGRST202|42883|could not find the function|does not exist|schema cache/i;
const isMissing = (error) => MISSING_FN.test(`${error?.code || ""} ${error?.message || ""}`);

/** { rows, missing, error } de las ventas 0003 sin comercial entre `from` y `to` (AAAA-MM-DD). */
export async function loadVentas0003(supabase, { from, to }) {
  if (!supabase) return { rows: [], missing: false, error: "Sin conexión" };
  try {
    const { data, error } = await supabase.rpc("ventas_0003_vendedor", { desde: from, hasta: to });
    if (error) return { rows: [], missing: isMissing(error), error: isMissing(error) ? "" : error.message || String(error) };
    return { rows: data || [], missing: false, error: "" };
  } catch (failure) {
    return { rows: [], missing: isMissing(failure), error: isMissing(failure) ? "" : failure?.message || String(failure) };
  }
}

/** Asigna `vendedor` (número de Contabilium) a las ventas; vendedor vacío = quitar la asignación. Devuelve cuántas cambió. */
export async function assignVentas(supabase, items = [], vendedor = "") {
  if (!supabase) throw new Error("Sin conexión");
  if (!items.length) return 0;
  let total = 0;
  for (let i = 0; i < items.length; i += 500) {
    const { data, error } = await supabase.rpc("asignar_vendedor_ventas", { p_items: items.slice(i, i + 500), p_vendedor: vendedor || "" });
    if (error) throw new Error(isMissing(error) ? "Falta aplicar el cambio en la base (20261211_ventas_vendedor)." : error.message || String(error));
    total += Number(data) || 0;
  }
  return total;
}
