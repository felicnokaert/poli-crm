// Compras → Órdenes de compra: lectura y escritura (tablas purchase_orders, purchase_order_items, purchase_order_events
// en la base de la app) y la suma al conteo (base de la app de conteo, kv_store, mismo formato de log que la app de conteo).
import { conteoDb } from "./logistica/conteo-db.js";
import { latestCounts } from "./stock-model.mjs";
import { COUNT_DEPOTS, countEntries, countLogKey, statusAfterReception } from "./purchase-orders.mjs";
import { purchaseCostRow } from "./product-costs.mjs";
import { costDetail, costSummary, lineSnapshots, normalizeDocTaxes, normalizeLineTaxes } from "./cost-taxes.mjs";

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

// 07/12: columna nueva purchase_order_item_costs.taxes (migración 20261207_costos_impuestos.sql). Sin la columna, error 42703.
const missingColumn = (error) => error?.code === "42703" || /column .* does not exist|could not find the .* column/i.test(String(error?.message || ""));

/**
 * Costos de los renglones (item_id → costo) y sus impuestos (item_id → taxes). ready=false si la tabla todavía no
 * existe (antes de la migración del 03/12); taxesReady=false si falta la columna de impuestos (antes de la del 07/12).
 */
export async function readItemCosts(supabase, ids = []) {
  const map = new Map();
  const taxes = new Map();
  let taxesReady = true;
  for (let index = 0; index < ids.length; index += 150) {
    const chunk = ids.slice(index, index + 150);
    let response;
    try { response = await supabase.from(ITEM_COSTS).select(taxesReady ? "item_id,unit_cost,taxes" : "item_id,unit_cost").in("item_id", chunk); }
    catch (failure) { response = { error: failure }; }
    if (response?.error && taxesReady && missingColumn(response.error)) {
      taxesReady = false;
      try { response = await supabase.from(ITEM_COSTS).select("item_id,unit_cost").in("item_id", chunk); }
      catch (failure) { response = { error: failure }; }
    }
    if (response?.error) return { ready: !missingRelation(response.error), map, taxes, taxesReady: false };
    for (const row of response?.data || []) {
      map.set(row.item_id, row.unit_cost == null ? null : Number(row.unit_cost));
      if (row.taxes && typeof row.taxes === "object") taxes.set(row.item_id, row.taxes);
    }
  }
  return { ready: true, map, taxes, taxesReady };
}

/** Deja en cada renglón el costo que corresponde a quien mira: el de la tabla de costos, o ninguno si no tiene permiso. */
export function withCosts(items = [], { visible = false, ready = false, map = new Map(), taxes = new Map() } = {}) {
  return items.map((item) => {
    if (!visible) return { ...item, unit_cost: null };
    const withTaxes = taxes.has(item.id) ? { ...item, taxes: taxes.get(item.id) } : item;
    if (ready && map.has(item.id)) return { ...withTaxes, unit_cost: map.get(item.id) };
    return withTaxes;
  });
}

// 07/12: impuestos del comprobante (letra, percepciones, retenciones, flete, costos de importación) por orden. Viven en
// una tabla aparte con la misma regla que los costos (is_poliplast_costos): el flete o los derechos también son costos.
export const ORDER_TAXES = "purchase_order_taxes";

/** order_id → impuestos del comprobante. ready=false si la tabla todavía no existe. */
export async function readOrderTaxes(supabase, ids = []) {
  const map = new Map();
  for (let index = 0; index < ids.length; index += 150) {
    let response;
    try { response = await supabase.from(ORDER_TAXES).select("order_id,data").in("order_id", ids.slice(index, index + 150)); }
    catch (failure) { response = { error: failure }; }
    if (response?.error) return { ready: false, map };
    for (const row of response?.data || []) if (row?.data) map.set(row.order_id, row.data);
  }
  return { ready: true, map };
}

/**
 * Guarda los impuestos de la orden y de cada renglón (con la «foto» del costo real c/u, que usa la base al recibir).
 * Devuelve { saved, missing } — missing = falta aplicar la migración 20261207 (no se guardó nada, la pantalla lo avisa).
 */
export async function saveCostTaxes(supabase, order, items = [], doc = null, who = "") {
  const at = new Date().toISOString();
  let missing = false;
  if (doc) {
    try {
      const { error } = await supabase.from(ORDER_TAXES).upsert({ order_id: order.id, data: normalizeDocTaxes(doc), updated_at: at, updated_by: who || "" }, { onConflict: "order_id" });
      if (error) { if (missingRelation(error)) missing = true; else throw error; }
    } catch (failure) { if (missingRelation(failure)) missing = true; else throw failure; }
  }
  if (missing) return { saved: 0, missing: true };
  const snaps = lineSnapshots(items, doc || order.taxes || {}, { currency: order.currency });
  let saved = 0;
  for (const item of items) {
    if (!item?.id) continue;
    const taxes = { ...normalizeLineTaxes(item.taxes || {}), costo_real_unit: undefined, neto_ref: undefined, ...(snaps.get(item.id) || {}) };
    for (const key of Object.keys(taxes)) if (taxes[key] === undefined) delete taxes[key];
    const { error } = await supabase.from(ITEM_COSTS).upsert({ item_id: item.id, taxes, updated_at: at, updated_by: who || "" }, { onConflict: "item_id" });
    if (error) { if (missingColumn(error) || missingRelation(error)) return { saved, missing: true }; throw error; }
    saved += 1;
  }
  return { saved, missing: false };
}

export async function listOrders(supabase, limit = 200) {
  const { data: orders, error } = await supabase.from("purchase_orders").select("*").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const costsVisible = await canSeeCosts(supabase);
  if (!orders?.length) return { orders: [], items: [], costsVisible };
  const { data: items, error: itemsError } = await supabase.from("purchase_order_items").select("*").in("order_id", orders.map((order) => order.id)).order("created_at");
  if (itemsError) throw itemsError;
  const costs = costsVisible ? await readItemCosts(supabase, (items || []).map((item) => item.id)) : undefined;
  // 07/12: impuestos del comprobante de cada orden (solo quien ve costos).
  const orderTaxes = costsVisible ? await readOrderTaxes(supabase, orders.map((order) => order.id)) : { ready: false, map: new Map() };
  const withTaxes = orders.map((order) => (orderTaxes.map.has(order.id) ? { ...order, taxes: orderTaxes.map.get(order.id) } : order));
  // 05/12: eventos de factura (para avisar facturas con diferencias sin resolver). Si falla, la lista sale igual.
  let invoiceEvents = [];
  try {
    const { data: rows, error: eventsError } = await supabase.from("purchase_order_events").select("order_id,kind,detail,at").in("kind", ["factura", "factura-resuelta", "aceptada"]).in("order_id", orders.map((order) => order.id)).order("at", { ascending: false }).limit(1000);
    if (!eventsError) invoiceEvents = rows || [];
  } catch { invoiceEvents = []; }
  return { orders: withTaxes, items: withCosts(items || [], { visible: costsVisible, ...costs }), costsVisible, invoiceEvents, taxesReady: Boolean(costs?.taxesReady && orderTaxes.ready) };
}

export async function listEvents(supabase, orderId) {
  const { data } = await supabase.from("purchase_order_events").select("*").eq("order_id", orderId).order("at", { ascending: false }).limit(50);
  return data || [];
}

const event = (supabase, orderId, kind, detail = {}) => supabase.from("purchase_order_events").insert({ order_id: orderId, kind, detail });

/** 11/12: el proveedor confirmó la orden (estado «Aceptado», como en Contabilium). Devuelve el evento. */
export async function acceptOrder(supabase, order, note = "") {
  const row = { order_id: order.id, kind: "aceptada", detail: note ? { nota: String(note).slice(0, 300) } : {} };
  const { data, error } = await supabase.from("purchase_order_events").insert(row).select("order_id,kind,detail,at").single();
  if (error) throw error;
  return data || { ...row, at: new Date().toISOString() };
}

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

const missingFunction = (error) => /PGRST202|42883|could not find the function|does not exist/i.test(`${error?.code || ""} ${error?.message || ""}`);

/**
 * 05/12 (testeo): suma lo que llegó al renglón SIN usar lo que había en pantalla. Antes se calculaba recibido + qty con
 * el número de la pantalla: si dos personas recibían a la vez, la segunda pisaba a la primera. Primero intenta la función
 * de la base purchase_item_receive (migración 20261205_compras_recibir_atomico.sql, suma en un solo paso); sin ella,
 * relee el renglón y guarda solo si nadie lo cambió en el medio (hasta 4 intentos).
 */
export async function receiveItemQty(supabase, item, qty, added = false) {
  const rpc = typeof supabase.rpc === "function"
    ? await supabase.rpc("purchase_item_receive", { p_item: item.id, p_qty: qty, p_added: added })
    : { error: { code: "PGRST202" } };
  if (!rpc.error) {
    const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
    if (row) return row;
    throw new Error("No se encontró el renglón de la orden (¿lo borró otra persona?).");
  }
  if (!missingFunction(rpc.error)) throw rpc.error;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data: fresh, error: readError } = await supabase.from("purchase_order_items").select("id,received_qty,added_to_count").eq("id", item.id).maybeSingle();
    if (readError) throw readError;
    if (!fresh) throw new Error("No se encontró el renglón de la orden (¿lo borró otra persona?).");
    const current = Number(fresh.received_qty) || 0;
    const { data, error } = await supabase.from("purchase_order_items")
      .update({ received_qty: current + qty, added_to_count: Boolean(fresh.added_to_count || added) })
      .eq("id", item.id).eq("received_qty", fresh.received_qty).select("*");
    if (error) throw error;
    if (data?.length) return data[0];
  }
  throw new Error("Otra persona está recibiendo esta orden al mismo tiempo. Volvé a abrirla y probá de nuevo.");
}

/**
 * Recibir mercadería: receptions = [{ item, qty }] (cantidad que llegó ahora, en la unidad de la orden);
 * toCount = [{ sku, name, qty, unit }] (lo que se suma al conteo, en la unidad del conteo) o [] si no se suma.
 */
export async function receive(supabase, order, items, receptions = [], toCount = [], who = "") {
  const updated = [];
  for (const { item, qty } of receptions) {
    if (!(Number(qty) > 0)) continue;
    const data = await receiveItemQty(supabase, item, Number(qty), Boolean(item.added_to_count || toCount.some((row) => row.sku === item.sku)));
    // El costo no viene de la base (está en la tabla de costos): se conserva el del renglón.
    const { unit_cost: _dropped, ...fresh } = data || {};
    updated.push({ ...item, ...fresh });
  }
  const merged = items.map((item) => updated.find((row) => row.id === item.id) || item);
  // 29/11: el costo de lo que llegó pasa a ser el costo del SKU (la última compra manda sobre Contabilium).
  // 07/12: si la orden tiene impuestos cargados, el costo del SKU es el COSTO REAL (neto + lo que no se recupera:
  // impuesto interno, flete, costos de importación, IVA sin crédito fiscal), nunca el IVA recuperable. Sin impuestos
  // cargados, queda igual que antes (el costo c/u de la orden).
  const summary = costSummary(merged, order.taxes || {}, { currency: order.currency });
  const lineOf = new Map(summary.lines.map((line) => [line.id, line]));
  const costRows = updated.map((item) => purchaseCostRow(item, order, who, realCostFor(item, lineOf.get(item.id), summary))).filter(Boolean);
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

/** Costo real para guardar en product_costs, o null si la orden no tiene impuestos cargados (queda el de siempre). */
export function realCostFor(item, line, summary) {
  if (!line || !line.hasCost) return null;
  const own = normalizeLineTaxes(item?.taxes || {});
  const hasOwn = own.iva || own.imp_interno;
  const doc = summary?.imported || line.extraCost || line.importCost || summary?.creditoFiscal === false;
  if (!hasOwn && !doc) return null;
  return { cost: line.costoRealUnit, detail: costDetail(line, summary) };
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

/** 05/12: las diferencias de la última factura quedaron resueltas (nota de crédito, reclamo, se aceptó así…). */
export async function resolveInvoiceDifferences(supabase, order, note = "") {
  const { error } = await event(supabase, order.id, "factura-resuelta", { nota: String(note || "").trim().slice(0, 300) });
  if (error) throw error;
  return { order_id: order.id, kind: "factura-resuelta", detail: { nota: String(note || "").trim().slice(0, 300) }, at: new Date().toISOString() };
}

/**
 * 05/12: lo que ya le compramos a este proveedor (renglones con SKU de sus órdenes anteriores), para sugerir el SKU de
 * un código que todavía no está vinculado. Solo lee nombre y SKU (nunca costos).
 */
export async function supplierHistory(supabase, supplierKeyValue, keyOf) {
  if (!supplierKeyValue || typeof keyOf !== "function") return [];
  try {
    const { data: orders, error } = await supabase.from("purchase_orders").select("id,supplier").eq("is_test", false).order("updated_at", { ascending: false }).limit(1000);
    if (error) return [];
    const ids = (orders || []).filter((row) => keyOf(row.supplier) === supplierKeyValue).map((row) => row.id).slice(0, 300);
    if (!ids.length) return [];
    const { data: items, error: itemsError } = await supabase.from("purchase_order_items").select("sku,name").in("order_id", ids).neq("sku", "").limit(3000);
    if (itemsError) return [];
    return items || [];
  } catch { return []; }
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
