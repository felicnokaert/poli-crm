import { sellerStats } from "./seller-stats.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { readPages } from "./read-pages.mjs";

// Lectura para sellerStats (Ventas y Gerencia): comprobantes del período con el vendedor (columna vendedor, sin traer
// el raw entero; 02/12: también raw.Origen, para saber si vino de Shopify), sus renglones y los nombres (crm_system_status contabilium-vendedores). Solo lee.
const readPaged = (query) => readPages(query);

export async function loadSellerStats(supabase, { from, to, company = "" } = {}) {
  const comps = await readPaged(() => {
    let query = withoutDrafts(supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente_id,cliente,total,vendedor,origen:raw->>Origen").gte("fecha", from).lte("fecha", to)).order("id");
    if (company) query = query.eq("company", company);
    return query;
  });
  const items = await readPaged(() => {
    let query = supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,signo,cantidad,neto,neto_usd,moneda,tc,canal").gte("fecha", from).lte("fecha", to).order("comprobante_id");
    if (company) query = query.eq("company", company);
    return query;
  }).catch(() => []);
  let names = {};
  let emails = {};
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
    names = data?.detail?.names || {};
    emails = data?.detail?.emails || {};
  } catch { /* sin nombres: «Vendedor 34829» */ }
  // 02/12 (Gerencia v2): también devuelve los comprobantes y renglones (Comparación y canales) y los mails de cada número.
  return { rows: sellerStats({ comprobantes: comps, items, names, from, to }), names, emails, comprobantes: comps, items };
}
