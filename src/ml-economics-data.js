import { currentListPrices } from "./assistant-prices.mjs";
import { readPaged } from "./ml-improve-data.js";
import { retailPrice } from "./ml-economics-view.mjs";
import { costForItem, normSku as skuKey, skusOfItem } from "./sku-cost.mjs";

// 23/10: lo que necesita "Stock y ganancia" (y el asistente): ventas/comisión/envío por publicación, el SKU de
// cada publicación y el precio de lista vigente de ese SKU en el catálogo del cotizador.
const normSku = (value) => String(value || "").trim().toUpperCase().replace(/\s+/g, "");
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

// allStatuses (02/12, Gerencia → Ganancia ML): también las pausadas/cerradas, para mostrar TODAS las publicaciones.
export async function loadEconomics(supabase, { allStatuses = false } = {}) {
  const [economics, skuRows] = await Promise.all([
    readPaged(() => supabase.from("ml_item_economics").select("*").order("id")),
    readPaged(() => { const query = supabase.from("ml_items").select("id,sku,variation_skus,title"); return (allStatuses ? query : query.eq("status", "active")).order("id"); }),
  ]);
  // 1/12: el SKU puede estar solo en las variaciones (colores, talles): se usa el primero que haya.
  const skus = Object.fromEntries(skuRows.map((row) => [row.id, skusOfItem(row)[0] || ""]).filter(([, sku]) => sku));
  const listPrices = {};
  try {
    const wanted = [...new Set(Object.values(skus))];
    const variants = [];
    for (let index = 0; index < wanted.length; index += 150) {
      const { data } = await supabase.from("catalog_variants").select("id,sku,name,product_id,active").eq("active", true).in("sku", wanted.slice(index, index + 150));
      variants.push(...(data || []));
    }
    if (variants.length) {
      const prices = [];
      for (let index = 0; index < variants.length; index += 150) {
        const { data } = await supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").in("variant_id", variants.slice(index, index + 150).map((variant) => variant.id));
        prices.push(...(data || []));
      }
      const { data: lists } = await supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status");
      for (const entry of currentListPrices({ variants, prices, lists: lists || [], today: today() })) {
        const row = retailPrice(entry);
        if (row) listPrices[normSku(entry.variant.sku)] = row;
      }
    }
  } catch {
    // Sin catálogo se muestra igual, sin la comparación con la lista.
  }
  // 29/11: costos del SKU (última compra o Contabilium), para cuando la publicación no tiene costo cargado a mano.
  // 1/12: se lee toda la tabla y se busca por SKU, SKU de variación y pack armado (src/sku-cost.mjs); cada publicación
  // queda con su costo o con el motivo («Sin SKU» / «SKU no está en Contabilium»).
  const productCosts = {};
  const costStatus = {};
  // 02/12 (seguridad): los costos solo los devuelve la base a administradores, Gerencia y Jefe de depósito (o permiso «costos»).
  // Sin ese permiso llegan 0 filas: no se marca «SKU no está en Contabilium» (sería mentira) y la pantalla lo aclara.
  let costsHidden = false;
  try {
    // 1/12 (contrato docs/CONTRATO_COSTO_Y_PRECIO.md): un solo costo, el de v_costo_sku. Si la vista no responde, product_costs.
    let rows;
    try {
      rows = (await readPaged(() => supabase.from("v_costo_sku").select("sku,costo,moneda,fuente").order("sku"))).map((row) => ({ sku: row.sku, cost: row.costo, currency: row.moneda, source: row.fuente }));
    } catch {
      rows = await readPaged(() => supabase.from("product_costs").select("sku,cost,currency,source").order("sku"));
    }
    if (!rows.length) costsHidden = true;
    const costs = new Map(rows.map((row) => [skuKey(row.sku), row]));
    if (!costsHidden) for (const item of skuRows) {
      const found = costForItem(item, costs);
      costStatus[item.id] = found.status;
      if (found.cost) productCosts[`item:${item.id}`] = found.cost;
    }
  } catch {
    // Sin la tabla de costos sigue con lo cargado a mano.
  }
  // 03/12 (seguridad): el costo cargado a mano por publicación vive en ml_item_costs (solo lo devuelve la base a quien ve
  // costos). Antes de la migración 20261203 sigue en ml_item_economics.unit_cost: si esta cuenta no ve costos, se
  // descarta igual en pantalla. Comisión, envío y ventas siguen para todos.
  let manualCosts = null;
  try {
    const rows = await readPaged(() => supabase.from("ml_item_costs").select("id,unit_cost,cost_note").order("id"));
    manualCosts = new Map(rows.map((row) => [row.id, row]));
  } catch {
    manualCosts = null; // sin la tabla todavía: se usa la columna vieja
  }
  const economicsShown = economics.map((row) => {
    if (costsHidden) return { ...row, unit_cost: null, cost_note: "" };
    if (!manualCosts) return row;
    const manual = manualCosts.get(row.id);
    return { ...row, unit_cost: manual?.unit_cost ?? null, cost_note: manual?.cost_note || "" };
  });
  if (!costsHidden && manualCosts) {
    const known = new Set(economics.map((row) => row.id));
    for (const [id, manual] of manualCosts) if (!known.has(id)) economicsShown.push({ id, unit_cost: manual.unit_cost, cost_note: manual.cost_note || "" });
  }
  return { economics: economicsShown, skus, listPrices, productCosts, costStatus, costsHidden };
}
