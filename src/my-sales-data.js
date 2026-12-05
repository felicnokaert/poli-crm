// Ventas → Mis ventas (5/12): lo que se lee de la base además de las ventas de Gerencia (loadVendedoresBoard).
// Quién es vendedor y los objetivos están en crm_system_status (lo lee todo el equipo; escribe solo el servidor), así un
// comercial los ve sin pasar por la configuración de Gerencia (que pide el módulo Gerencia).
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.
import { remember } from "./read-pages.mjs";

export { loadVendedoresBoard } from "./gerencia-data.js";

/** { overrides: { IDVendedor: true|false }, meses: { 'AAAA-MM': { clave: USD } } }. Vacío si no se puede leer. */
export const loadSellerConfig = (supabase) => remember("mis-ventas:config", async () => {
  try {
    const { data, error } = await supabase.from("crm_system_status").select("key,detail").in("key", ["vendedores-app", "objetivos-vendedores"]);
    if (error) return { overrides: {}, meses: {} };
    const byKey = Object.fromEntries((data || []).map((row) => [row.key, row.detail || {}]));
    return { overrides: byKey["vendedores-app"]?.overrides || {}, meses: byKey["objetivos-vendedores"]?.meses || {} };
  } catch {
    return { overrides: {}, meses: {} };
  }
}, { ttlMs: 5 * 60 * 1000 });
