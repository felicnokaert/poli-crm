// Lecturas de Ventas → Deudores (03/12). Reusa las de Facturación/Gerencia (una sola lectura compartida en memoria):
// comprobantes con saldo (loadSaldos), CUIT de las fichas (loadSaldoCuits) y nombres de los vendedores. Lo único nuevo es
// el último pago confirmado en Cobros (esquema recibos), que puede no estar o no poder leerse: entonces queda vacío.
import { remember } from "./read-pages.mjs";

export { loadSaldos, loadSaldoCuits } from "./balances-data.js";

export { loadSellerNames } from "./gerencia-data.js";

const digits = (text) => String(text || "").replace(/\D/g, "");

/** Último pago confirmado en Cobros por CUIT (Map CUIT → { fecha, importe, moneda }). Vacío si no se puede leer. */
export const loadLastPayments = (supabase) => remember("deudores:ultimos-pagos", async () => {
  const map = new Map();
  try {
    if (!supabase?.schema) return map;
    const { data, error } = await supabase.schema("recibos").from("pagos")
      .select("fecha_operacion,importe,moneda,cliente:clientes(cuit)")
      .eq("estado", "confirmado").order("fecha_operacion", { ascending: false }).limit(2000);
    if (error) return map;
    for (const row of data || []) {
      const cuit = digits(row.cliente?.cuit);
      if (cuit.length === 11 && !map.has(cuit)) map.set(cuit, { fecha: String(row.fecha_operacion || "").slice(0, 10), importe: Number(row.importe) || 0, moneda: row.moneda === "USD" ? "USD" : "ARS" });
    }
  } catch { /* sin acceso a Cobros: no se muestra */ }
  return map;
}, { ttlMs: 10 * 60 * 1000 });
