// Compras → Órdenes de compra: lectura y escritura (tablas purchase_orders, purchase_order_items, purchase_order_events
// en la base de la app) y la suma al conteo (base de la app de conteo, kv_store, mismo formato de log que la app de conteo).
import { conteoDb } from "./logistica/conteo-db.js";
import { latestCounts } from "./stock-model.mjs";
import { COUNT_DEPOTS, countEntries, countLogKey, statusAfterReception } from "./purchase-orders.mjs";
import { purchaseCostRow } from "./product-costs.mjs";

const ORDER_FIELDS = ["is_test", "supplier", "company", "depot", "status", "paid", "paid_at", "payment_ref", "invoice_ref", "ordered_at", "eta", "origin", "carrier", "tracking", "currency", "notes"];

export async function listOrders(supabase, limit = 200) {
  const { data: orders, error } = await supabase.from("purchase_orders").select("*").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  if (!orders?.length) return { orders: [], items: [] };
  const { data: items, error: itemsError } = await supabase.from("purchase_order_items").select("*").in("order_id", orders.map((order) => order.id)).order("created_at");
  if (itemsError) throw itemsError;
  return { orders, items: items || [] };
}

export async function listEvents(supabase, orderId) {
  const { data } = await supabase.from("purchase_order_events").select("*").eq("order_id", orderId).order("at", { ascending: false }).limit(50);
  return data || [];
}

const event = (supabase, orderId, kind, detail = {}) => supabase.from("purchase_order_events").insert({ order_id: orderId, kind, detail });

export async function createOrder(supabase, fields = {}) {
  const row = Object.fromEntries(ORDER_FIELDS.filter((key) => key in fields).map((key) => [key, fields[key]]));
  const { data, error } = await supabase.from("purchase_orders").insert(row).select("*").single();
  if (error) throw error;
  await event(supabase, data.id, "creada", {});
  return data;
}

export async function updateOrder(supabase, id, changes = {}, before = {}) {
  const row = Object.fromEntries(ORDER_FIELDS.filter((key) => key in changes).map((key) => [key, changes[key] === "" && /_at$|^eta$/.test(key) ? null : changes[key]]));
  row.updated_at = new Date().toISOString();
  const { data, error } = await supabase.from("purchase_orders").update(row).eq("id", id).select("*").single();
  if (error) throw error;
  const changed = Object.keys(row).filter((key) => key !== "updated_at" && String(before[key] ?? "") !== String(row[key] ?? ""));
  if (changed.length) await event(supabase, id, "editada", { campos: changed, estado: row.status !== before.status ? row.status : undefined, pagada: row.paid !== before.paid ? row.paid : undefined });
  return data;
}

export async function addItem(supabase, orderId, item) {
  const { data, error } = await supabase.from("purchase_order_items").insert({ order_id: orderId, sku: item.sku || "", name: item.name || "", unit: item.unit || "", quantity: Number(item.quantity) || 1, unit_cost: item.unit_cost == null || item.unit_cost === "" ? null : Number(item.unit_cost) }).select("*").single();
  if (error) throw error;
  return data;
}

export async function updateItem(supabase, id, changes) {
  const row = {};
  if ("quantity" in changes) row.quantity = Math.max(0, Number(changes.quantity) || 0);
  if ("unit_cost" in changes) row.unit_cost = changes.unit_cost === "" || changes.unit_cost == null ? null : Number(changes.unit_cost);
  if ("unit" in changes) row.unit = String(changes.unit || "");
  const { data, error } = await supabase.from("purchase_order_items").update(row).eq("id", id).select("*").single();
  if (error) throw error;
  return data;
}

export async function removeItem(supabase, id) {
  const { error } = await supabase.from("purchase_order_items").delete().eq("id", id);
  if (error) throw error;
}

/** Último conteo de cada SKU por depósito (logs de la app de conteo). */
export async function loadLatestCounts(depot) {
  const target = COUNT_DEPOTS[depot];
  if (!target) return [];
  const { data, error } = await conteoDb().from("kv_store").select("key,value").like("key", `log:${target.id}:%`);
  if (error) throw error;
  return latestCounts(data || []);
}

async function appendCountLog(key, rows) {
  const db = conteoDb();
  const { data } = await db.from("kv_store").select("value").eq("key", key).maybeSingle();
  const day = Array.isArray(data?.value) ? data.value : [];
  const { error } = await db.from("kv_store").upsert({ key, value: [...day, ...rows], updated_at: new Date().toISOString() });
  if (error) throw error;
}

/**
 * Recibir mercadería: receptions = [{ item, qty }] (cantidad que llegó ahora, en la unidad de la orden);
 * toCount = [{ sku, name, qty, unit }] (lo que se suma al conteo, en la unidad del conteo) o [] si no se suma.
 */
export async function receive(supabase, order, items, receptions = [], toCount = [], who = "") {
  const updated = [];
  for (const { item, qty } of receptions) {
    if (!(Number(qty) > 0)) continue;
    const next = (Number(item.received_qty) || 0) + Number(qty);
    const { data, error } = await supabase.from("purchase_order_items").update({ received_qty: next, added_to_count: item.added_to_count || toCount.some((row) => row.sku === item.sku) }).eq("id", item.id).select("*").single();
    if (error) throw error;
    updated.push(data);
  }
  const merged = items.map((item) => updated.find((row) => row.id === item.id) || item);
  // 29/11: el costo de lo que llegó pasa a ser el costo del SKU (la última compra manda sobre Contabilium).
  const costRows = updated.map((item) => purchaseCostRow(item, order, who)).filter(Boolean);
  // 1/12: una orden de PRÁCTICA (is_test) nunca toca costos ni el conteo: solo cuenta lo que habría hecho.
  // 02/12 (seguridad, Felipe): el costo lo cargan solo administradores, Gerencia, Jefe de depósito o quien tenga el
  // permiso «costos». Si quien recibe no lo tiene (p. ej. Administrativo), la base lo rechaza y el costo queda
  // PENDIENTE en el historial de la orden para que lo cargue alguien habilitado (no se pierde ni se muestra en otro lado).
  let costsPending = [];
  if (costRows.length && !order.is_test) {
    let failed = false;
    try {
      const { error: costError } = await supabase.from("product_costs").upsert(costRows, { onConflict: "sku" });
      failed = Boolean(costError);
    } catch { failed = true; }
    if (failed) costsPending = costRows.map((row) => ({ sku: row.sku, cost: row.cost, currency: row.currency }));
  }
  const status = statusAfterReception(merged);
  let counted = 0;
  let wouldCount = 0;
  if (toCount.length && COUNT_DEPOTS[order.depot]) {
    const latest = await loadLatestCounts(order.depot).catch(() => []);
    const rows = countEntries(toCount, latest, { depot: order.depot, who });
    if (order.is_test) wouldCount = rows.length;
    else if (rows.length) { await appendCountLog(countLogKey(order.depot, who), rows); counted = rows.length; }
  }
  const changes = { updated_at: new Date().toISOString(), ...(status ? { status } : {}) };
  const { data: saved, error } = await supabase.from("purchase_orders").update(changes).eq("id", order.id).select("*").single();
  if (error) throw error;
  await event(supabase, order.id, "recibida", { renglones: receptions.filter((row) => Number(row.qty) > 0).map((row) => ({ sku: row.item.sku, qty: Number(row.qty) })), conteo: counted ? { deposito: order.depot, renglones: counted } : null, prueba: order.is_test ? { conteo: wouldCount, costos: costRows.length } : undefined, ...(costsPending.length ? { costos_pendientes: costsPending } : {}) });
  return { order: saved, items: merged, counted, costsPending: costsPending.length, simulated: order.is_test ? { count: wouldCount, costs: costRows.length } : null };
}

/** Borra una orden de PRÁCTICA con sus productos y su historial. Las órdenes reales no se borran desde acá. */
export async function deleteTestOrder(supabase, order) {
  if (!order?.is_test) throw new Error("Solo se pueden borrar las órdenes de práctica.");
  for (const table of ["purchase_order_events", "purchase_order_items"]) {
    const { error } = await supabase.from(table).delete().eq("order_id", order.id);
    if (error) throw error;
  }
  const { error } = await supabase.from("purchase_orders").delete().eq("id", order.id).eq("is_test", true);
  if (error) throw error;
}

// 30/11: código del proveedor ↔ nuestro SKU (tabla supplier_codes).
export async function listSupplierCodes(supabase, supplierKeyValue) {
  if (!supplierKeyValue) return [];
  const { data, error } = await supabase.from("supplier_codes").select("supplier_key,supplier_code,sku,name").eq("supplier_key", supplierKeyValue).limit(2000);
  if (error) return [];
  return data || [];
}

export async function linkSupplierCode(supabase, { supplierKey, supplier, code, sku, name }) {
  if (!supplierKey || !code || !sku) throw new Error("Falta el proveedor, el código o el SKU.");
  const { error } = await supabase.from("supplier_codes").upsert({ supplier_key: supplierKey, supplier: supplier || "", supplier_code: code, sku, name: name || "", updated_at: new Date().toISOString() }, { onConflict: "supplier_key,supplier_code" });
  if (error) throw error;
}

/** Confirma la factura del proveedor contra la orden: guarda el número y deja en el historial qué coincidió y qué no. */
export async function confirmInvoice(supabase, order, reading, summary = {}) {
  const changes = { updated_at: new Date().toISOString() };
  if (reading?.number) changes.invoice_ref = String(reading.number).slice(0, 80);
  const { data, error } = await supabase.from("purchase_orders").update(changes).eq("id", order.id).select("*").single();
  if (error) throw error;
  await event(supabase, order.id, "factura", { numero: reading?.number || "", total: reading?.total ?? null, coincide: Boolean(summary.matches), diferencias: summary.differences || [] });
  return data;
}
