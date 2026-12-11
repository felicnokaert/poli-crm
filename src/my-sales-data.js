// Ventas → Mis ventas (5/12): lo que se lee de la base además de las ventas de Gerencia (loadVendedoresBoard).
// Quién es vendedor y los objetivos están en crm_system_status (lo lee todo el equipo; escribe solo el servidor), así un
// comercial los ve sin pasar por la configuración de Gerencia (que pide el módulo Gerencia).
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.
import { readPages, remember } from "./read-pages.mjs";

export { loadVendedoresBoard } from "./gerencia-data.js";

/** { overrides: { IDVendedor: true|false }, meses: { 'AAAA-MM': { clave: USD } } }. Vacío si no se puede leer.
 *  11/12 (Felipe: «que no se puedan ver las de los otros comerciales»): primero la función mis_objetivos_vendedores()
 *  (a un comercial le devuelve solo SUS objetivos; a administradores, Gerencia y Jefe de ventas, todos). Sin la
 *  migración 20261211_ventas_vendedor aplicada, como antes: la fila de crm_system_status. */
export const loadSellerConfig = (supabase) => remember("mis-ventas:config", async () => {
  try {
    const { data, error } = await supabase.rpc("mis_objetivos_vendedores");
    if (!error && data && typeof data === "object" && !Array.isArray(data)) return { overrides: data.overrides || {}, meses: data.meses || {} };
  } catch { /* sin la función: sigue abajo */ }
  try {
    const { data, error } = await supabase.from("crm_system_status").select("key,detail").in("key", ["vendedores-app", "objetivos-vendedores"]);
    if (error) return { overrides: {}, meses: {} };
    const byKey = Object.fromEntries((data || []).map((row) => [row.key, row.detail || {}]));
    return { overrides: byKey["vendedores-app"]?.overrides || {}, meses: byKey["objetivos-vendedores"]?.meses || {} };
  } catch {
    return { overrides: {}, meses: {} };
  }
}, { ttlMs: 5 * 60 * 1000 });

/** 6/12: renglones (productos) de los comprobantes facturados a nombre de estos números de vendedor en el período.
 *  Solo lo facturado a su nombre: la parte de POLIOCHO 0003 repartida por la ficha del cliente no tiene renglones
 *  por comercial y no entra acá (la pantalla lo avisa). Sin borradores ni Mercado Libre. Lee de a 150 comprobantes. */
export const loadSellerItems = (supabase, { from, to }, ids = []) => {
  const list = [...ids].map(String).filter(Boolean).sort();
  return remember(`mis-ventas:items:${from}:${to}:${list.join(",")}`, async () => {
    if (!supabase || !list.length) return [];
    const comps = await readPages(() => supabase.from("contabilium_comprobantes").select("company,id,numero,origen").in("vendedor", list).gte("fecha", from).lte("fecha", to).order("company").order("id"));
    const byCompany = new Map();
    for (const comp of comps) {
      if (String(comp.numero || "").endsWith("-00000000") || /mercado\s*(libre|pago)/i.test(String(comp.origen || ""))) continue;
      const set = byCompany.get(comp.company) || [];
      set.push(String(comp.id));
      byCompany.set(comp.company, set);
    }
    const chunks = [];
    for (const [company, compIds] of byCompany) for (let i = 0; i < compIds.length; i += 150) chunks.push([company, compIds.slice(i, i + 150)]);
    const out = [];
    for (let i = 0; i < chunks.length; i += 4) {
      const parts = await Promise.all(chunks.slice(i, i + 4).map(([company, part]) => readPages(() => supabase.from("contabilium_items").select("codigo,nombre,cantidad,neto_usd,signo,tipo,canal,comprobante_id,linea").eq("company", company).in("comprobante_id", part).order("comprobante_id").order("linea"))));
      for (const rows of parts) out.push(...rows);
    }
    return out;
  }, { ttlMs: 10 * 60 * 1000 });
};
