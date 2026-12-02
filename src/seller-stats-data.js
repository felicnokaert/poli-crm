import { sellerStats } from "./seller-stats.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";

// Lectura para sellerStats (Ventas y Gerencia): comprobantes del período con el vendedor (raw->>IDVendedor, sin traer
// el raw entero), sus renglones y los nombres (crm_system_status contabilium-vendedores). Solo lee.
async function readPaged(query) {
  const rows = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export async function loadSellerStats(supabase, { from, to, company = "" } = {}) {
  const comps = await readPaged(() => {
    let query = withoutDrafts(supabase.from("contabilium_comprobantes").select("company,id,tipo,fecha,cliente_id,cliente,total,vendedor:raw->>IDVendedor").gte("fecha", from).lte("fecha", to)).order("id");
    if (company) query = query.eq("company", company);
    return query;
  });
  const items = await readPaged(() => {
    let query = supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,signo,cantidad,neto,neto_usd,moneda,tc").gte("fecha", from).lte("fecha", to).order("comprobante_id");
    if (company) query = query.eq("company", company);
    return query;
  }).catch(() => []);
  let names = {};
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
    names = data?.detail?.names || {};
  } catch { /* sin nombres: «Vendedor 34829» */ }
  return { rows: sellerStats({ comprobantes: comps, items, names, from, to }), names };
}
