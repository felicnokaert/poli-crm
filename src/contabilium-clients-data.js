// Lectura de clientes_compras (3/12): la comparten la sincronización automática de la cartera y el panel de
// Empresas → Directorio e importar. Solo lee. Si la tabla todavía no existe (migración sin aplicar), devuelve error.
import { forget, readPages, remember } from "./read-pages.mjs";

export const CLIENTES_COMPRAS_COLUMNS = "company,cliente_id,razon_social,cuit,condicion_iva,domicilio,ciudad,provincia,cp,telefono,email,tiene_ficha,primera_compra,ultima_compra,compras_6m,compras_12m,compras_total,updated_at";

export const loadClientesCompras = (supabase, { fresh = false } = {}) => {
  if (fresh) forget("clientes-compras");
  return remember("clientes-compras", () => readPages(() => supabase.from("clientes_compras").select(CLIENTES_COMPRAS_COLUMNS).order("company").order("cliente_id")), { ttlMs: 10 * 60 * 1000 });
};

// Última vez que cambió algo en la tabla (para no releer todo si no hubo novedades).
export async function clientesComprasStamp(supabase) {
  const { data, error } = await supabase.from("clientes_compras").select("updated_at").order("updated_at", { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0]?.updated_at || "";
}
