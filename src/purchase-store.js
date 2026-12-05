// Compras → Órdenes de compra: lectura y escritura (tablas purchase_orders, purchase_order_items, purchase_order_events
// en la base de la app) y la suma al conteo (base de la app de conteo, kv_store, mismo formato de log que la app de conteo).
import { conteoDb } from "./logistica/conteo-db.js";
import { latestCounts } from "./stock-model.mjs";
import { COUNT_DEPOTS, countEntries, countLogKey, statusAfterReception } from "./purchase-orders.mjs";
import { purchaseCostRow } from "./product-costs.mjs";

const ORDER_FIELDS = ["is_test", "supplier", "company", "depot", "status", "paid", "paid_at", "payment_ref", "invoice_ref", "ordered_at", "eta", "origin", "carrier", "tracking", "currency", "notes"];

// 03/12 (seguridad, Felipe): el costo de cada renglón vive en purchase_order_item_costs (solo administradores, Gerencia,
// Jefe de depósito o permiso «costos»; migración 20261203_costos_ordenes_y_ml.sql). purchase_order_items.unit_cost queda
// siempre vacío: lo que se escribe ahí la base lo desvía a la tabla de costos. Mientras la migración no esté aplicada
// (la tabla no existe) se usa la columna vieja como antes, así la app anda antes y después.
export const ITEM_COSTS = "purchase_order_item_costs";
const missingRelation = (error) => error?.code === "42P01" || error?.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(String(error?.message || ""));

/** ¿Esta cuenta puede ver costos? Lo decide la base (is_poliplast_costos); ante cualquier duda, NO. */
export async function canSeeCosts(supabase) {
  try {
    if (typeof supabase?.rpc !== "function") return false;
    const { data, error } = await supabase.rpc("is_poliplast_costos");
    return !error && data === true;
  } catch { return false; }
}

/** Costos de los renglones (item_id → costo). ready=false si la tabla todavía no existe (antes de la migración). */
export async function readItemCosts(supabase, ids = []) {
  const map = new Map();
  for (let index = 0; index < ids.length; index += 150) {
    let response;
    try { response = await supabase.from(ITEM_COSTS).select("item_id,unit_cost").in("item_id", ids.slice(index, index + 150)); }
    catch (failure) { response = { error: failure }; }
    if (response?.error) return { ready: !missingRelation(response.error), map };
    for (const row of response?.data || []) map.set(row.item_id, row.unit_cost == null ? null : Number(row.unit_cost));
  }
  return { ready: true, map };
}

/** Deja en cada renglón el costo que corresponde a quien mira: el de la tabla de costos, o ninguno si no tiene permiso. */
export function withCosts(items = [], { visible = false, ready = false, map = new Map() } = {}) {
  return items.map((item) => {
    if (!visible) return { ...item, unit_cost: null };
    if (ready && map.has(item.id)) return { ...item, unit_cost: map.get(item.id) };
    return item;
  });
}

export async function listOrders(supabase, limit = 200) {
  const { data: orders, error } = await supabase.from("purchase_orders").select("*").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const costsVisible = await canSeeCosts(supabase);
  if (!orders?.length) return { orders: [], items: [], costsVisible };
  const { data: items, error: itemsError } = await supabase.from("purchase_order_items").select("*").in("order_id", orders.map((order) => order.id)).order("created_at");
  if (itemsError) throw itemsError;
  const costs = costsVisible ? await readItemCosts(supabase, (items || []).map((item) => item.id)) : undefined;
  return { orders, items: withCosts(items || [], { visible: costsVisible, ...costs }), costsVisible };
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

const costValue = (value) => (value == null || value === "" ? null : Number(value));

// La base devuelve el renglón con unit_cost vacío (se desvió a la tabla de costos): se le vuelve a poner el que se cargó.
export async function addItem(supabase, orderId, item) {
  const unitCost = costValue(item.unit_cost);
  const { data, error } = await supabase.from("purchase_order_items").insert({ order_id: orderId, sku: item.sku || "", name: item.name || "", unit: item.unit || "", quantity: Number(item.quantity) || 1, unit_cost: unitCost }).select("*").single();
  if (error) throw error;
  return { ...data, unit_cost: data?.unit_cost ?? unitCost };
}

/**
 * Cambia un renglón. Devuelve solo lo que cambió del renglón: si no se tocó el costo, NO trae unit_cost (la base lo
 * devuelve vacío), así quien llama hace { ...renglón, ...devuelto } y no pierde el costo que estaba mostrando.
 */
export async function updateItem(supabase, id, changes) {
  const row = {};
  if ("quantity" in changes) row.quantity = Math.max(0, Number(changes.quantity) || 0);
  if ("unit_cost" in changes) row.unit_cost = costValue(changes.unit_cost);
  if ("unit" in changes) row.unit = String(changes.unit || "");
  const { data, error } = await supabase.from("purchase_order_items").update(row).eq("id", id).select("*").single();
  if (error) throw error;
  const out = { ...data };
  if ("unit_cost" in changes) {
    // Borrar el costo: la columna en NULL no alcanza (vive en la tabla de costos). Antes de la migración no existe: se ignora.
    if (row.unit_cost == null) { try { await supabase.from(ITEM_COSTS).delete().eq("item_id", id); } catch { /* sin tabla todavía */ } }
    out.unit_cost = row.unit_cost;
  } else delete out.unit_cost;
  return out;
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
    // El costo no viene de la base (está en la tabla de costos): se conserva el del renglón.
    const { unit_cost: _dropped, ...fresh } = data || {};
    updated.push({ ...item, ...fresh });
  }
  const merged = items.map((item) => updated.find((row) => row.id === item.id) || item);
  // 29/11: el costo de lo que llegó pasa a ser el costo del SKU (la última compra manda sobre Contabilium).
  const costRows = updated.map((item) => purchaseCostRow(item, order, who)).filter(Boolean);
  // 1/12: una orden de PRÁCTICA (is_test) nunca toca costos ni el conteo: solo cuenta lo que habría hecho.
  // 02/12 (seguridad, Felipe): el costo lo cargan solo administradores, Gerencia, Jefe de depósito o quien tenga el
  // permiso «costos». Si quien recibe no lo tiene (p. ej. Administrativo), la base lo rechaza y el costo queda
  // PENDIENTE en el historial de la orden (solo el SKU, sin el valor). 03/12: con la migración 20261203 la base pasa el
  // costo a product_costs sola al recibir, y a quien no tiene permiso el renglón ya le llega sin costo.
  let costsPending = [];
  if (costRows.length && !order.is_test) {
    let failed = false;
    try {
      const { error: costError } = await supabase.from("product_costs").upsert(costRows, { onConflict: "sku" });
      failed = Boolean(costError);
    } catch { failed = true; }
    // 03/12: el historial lo lee toda la oficina, así que guarda solo QUÉ SKU quedó pendiente, nunca el costo. Con la
    // migración 20261203 aplicada la base pasa el costo a product_costs sola al recibir (purchase_item_apply_cost).
    if (failed) costsPending = costRows.map((row) => ({ sku: row.sku, currency: row.currency }));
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
  // 5/12 (QA): se borra la orden (sus productos e historial se van solos, en cascada) y se comprueba que se borró: antes,
  // sin permiso, quedaba la orden vacía sin aviso.
  const { data, error } = await supabase.from("purchase_orders").delete().eq("id", order.id).eq("is_test", true).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("No se borró: borrar órdenes de práctica lo puede hacer un administrador.");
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
  // 03/12: el historial lo lee toda la oficina: sin el total de la factura (es un costo de compra).
  await event(supabase, order.id, "factura", { numero: reading?.number || "", coincide: Boolean(summary.matches), diferencias: summary.differences || [] });
  return data;
}
