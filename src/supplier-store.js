// Compras → Proveedores: lectura y escritura (tabla supplier_profiles, migración 20261204_supplier_profiles.sql) y la
// libreta armada con src/suppliers.mjs. Sin la tabla (migración sin aplicar) todo se arma igual con las órdenes de
// compra; solo no se pueden guardar condiciones ni prospectos (saveSupplierProfile lo avisa).
import { buildSupplierBook, PROFILE_FIELDS } from "./suppliers.mjs";
import { supplierKey } from "./purchase-match.mjs";
import { listOrders } from "./purchase-store.js";

export const PROFILES = "supplier_profiles";
const DIRECTORY_CACHE = "poliplast-proveedores-contabilium-v1";
const DIRECTORY_DAYS = 7;
const missingRelation = (error) => error?.code === "42P01" || error?.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(String(error?.message || ""));

/** Fichas cargadas por Compras. ready=false si la tabla todavía no existe. */
export async function listSupplierProfiles(supabase) {
  try {
    const { data, error } = await supabase.from(PROFILES).select("*").order("updated_at", { ascending: false }).limit(2000);
    if (error) return { ready: !missingRelation(error), rows: [], error: missingRelation(error) ? "" : error.message };
    return { ready: true, rows: data || [] };
  } catch (failure) { return { ready: false, rows: [], error: String(failure?.message || failure) }; }
}

/** Primera recepción de cada orden (para el plazo real). */
async function listReceptions(supabase, orderIds = []) {
  const out = [];
  for (let index = 0; index < orderIds.length; index += 150) {
    try {
      const { data, error } = await supabase.from("purchase_order_events").select("order_id,kind,at").in("kind", ["recibida", "aceptada"]).in("order_id", orderIds.slice(index, index + 150)).limit(2000);
      if (error) break;
      out.push(...(data || []));
    } catch { break; }
  }
  return out;
}

/** Pagos a proveedores de Cobros (si la cuenta puede leerlos; si no, sin pagos). */
async function listSupplierPayments(supabase) {
  try {
    if (typeof supabase?.schema !== "function") return [];
    const { data, error } = await supabase.schema("recibos").from("pagos_proveedor").select("proveedor,fecha,moneda,importe_bruto,neto,anulada,forma,cheque_fecha_cobro,ordenes").order("fecha", { ascending: false }).limit(2000);
    return error ? [] : data || [];
  } catch { return []; }
}

/**
 * 11/12: comprobantes de compra de Contabilium (espejo contabilium_compras) con su condición de venta y vencimiento,
 * para «Cómo le pagamos». Solo dos campos del raw (no se trae todo). Sin la tabla o sin permiso de costos: vacío.
 */
async function listMirrorTerms(supabase) {
  try {
    const { data, error } = await supabase.from("contabilium_compras").select("kind,fecha,proveedor,cuit,condicion:raw->>CondicionVenta,vence:raw->>FechaVencimiento").eq("kind", "compra").order("fecha", { ascending: false }).limit(2000);
    return error ? [] : data || [];
  } catch { return []; }
}

/** Lista de proveedores de Contabilium guardada en este navegador (7 días). */
export function cachedDirectory() {
  try {
    const saved = JSON.parse(localStorage.getItem(DIRECTORY_CACHE) || "null");
    if (!saved?.rows || Date.now() - Date.parse(saved.at) > DIRECTORY_DAYS * 86400000) return null;
    return saved;
  } catch { return null; }
}

/**
 * 11/12: la lista guardada en la base (espejo contabilium_proveedores, migración 20261211). null si la tabla todavía
 * no existe o está vacía (entonces se usa la del navegador o se trae con el botón).
 */
export async function mirroredDirectory(supabase) {
  try {
    const rows = [];
    for (let from = 0; from < 6000; from += 1000) {
      const { data, error } = await supabase.from("contabilium_proveedores").select("name,fantasia,cuit,ciudad,provincia,telefono,email,companies,synced_at").range(from, from + 999);
      if (error) return null;
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    if (!rows.length) return null;
    const at = rows.reduce((max, row) => (String(row.synced_at || "") > max ? String(row.synced_at) : max), "");
    return { at, rows, errors: [], fromBase: true };
  } catch { return null; }
}

/** Trae la lista de proveedores de Contabilium (4 empresas; solo lee) por el servidor. */
export async function fetchDirectory(supabase) {
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Sin sesión.");
  const response = await fetch("/api/admin-users", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "purchase-read", op: "proveedores" }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Error ${response.status}`);
  const saved = { at: new Date().toISOString(), rows: body.rows || [], errors: body.errors || [] };
  rememberDirectory(saved);
  return saved;
}

/** Guarda la lista en este navegador (7 días). */
export function rememberDirectory(saved) {
  try { localStorage.setItem(DIRECTORY_CACHE, JSON.stringify(saved)); } catch { /* sin almacenamiento: solo esta vez */ }
}

/** Todo lo de Compras que arma la libreta: órdenes (con costos según permiso), recepciones, pagos y fichas. */
export async function loadSupplierBook(supabase, { orders: given = null, directory = null } = {}) {
  const base = given || await listOrders(supabase, 1000);
  if (!directory?.rows?.length && !cachedDirectory()) directory = await mirroredDirectory(supabase);
  const ids = (base.orders || []).filter((order) => !order.is_test).map((order) => order.id);
  const [events, payments, profiles, mirror] = await Promise.all([listReceptions(supabase, ids), listSupplierPayments(supabase), listSupplierProfiles(supabase), listMirrorTerms(supabase)]);
  const book = buildSupplierBook({ orders: base.orders || [], items: base.items || [], events, invoiceEvents: base.invoiceEvents || [], payments, profiles: profiles.rows, mirror, directory: directory?.rows || cachedDirectory()?.rows || [] });
  return { book, directoryUsed: directory?.rows?.length ? directory : cachedDirectory(), profilesReady: profiles.ready, profilesError: profiles.error || "", costsVisible: Boolean(base.costsVisible), payments: payments.length };
}

const cleanInt = (value) => (value === "" || value == null || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.min(365, Math.round(Number(value)))));

/** Guarda (crea o actualiza) la ficha de un proveedor. */
export async function saveSupplierProfile(supabase, fields = {}) {
  const key = fields.supplier_key || supplierKey(fields.name);
  if (!key) throw new Error("Falta el nombre del proveedor.");
  const row = { supplier_key: key, updated_at: new Date().toISOString() };
  for (const field of PROFILE_FIELDS) {
    if (!(field in fields)) continue;
    row[field] = field === "pago_dias" || field === "entrega_dias" ? cleanInt(fields[field]) : String(fields[field] ?? "").trim().slice(0, field === "notas" ? 4000 : 300);
  }
  const { data, error } = await supabase.from(PROFILES).upsert(row, { onConflict: "supplier_key" }).select("*").single();
  if (error) {
    if (missingRelation(error)) throw new Error("Falta aplicar la migración de proveedores (20261204_supplier_profiles.sql): por ahora no se pueden guardar fichas.");
    throw error;
  }
  return data;
}
