// Poliplast App (26/11): guardar cotizaciones del cotizador propio en las tablas que ya existían en la base
// (sales_quotes + sales_quote_items; cada vendedor ve solo las suyas por las reglas de la base). Una cotización
// NO es una venta. Cada renglón guarda la «foto» del precio (line_snapshot): al abrirla, los precios quedan como
// se cotizaron, salvo que se toque «Actualizar precios de hoy».
import { lineTotals, quoteTotals } from "./quote-model.mjs";

// 01/12 (Felipe): Borrador / Enviado / Aceptado / No aceptado / Facturado (los ids de la base no cambian).
export const STATUSES = [["borrador", "Borrador"], ["enviada", "Enviado"], ["aceptada", "Aceptado"], ["rechazada", "No aceptado"], ["facturada", "Facturado"]];

export function quoteNumber(now = new Date(), rand = Math.random) {
  const ar = new Date(now.getTime() - 3 * 3600000).toISOString();
  return `PA-${ar.slice(2, 4)}${ar.slice(5, 7)}${ar.slice(8, 10)}-${Math.floor(rand() * 9000 + 1000)}`;
}

const PRICE_MODE = { minorista: "consumidor_final", mayorista: "mayorista" };
const MODE_BACK = { consumidor_final: "minorista", mayorista: "mayorista", automatico: "minorista" };

// 02/12 (Felipe): unidad de negocio (empresa de Contabilium: POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO) y punto de
// venta («0006») del presupuesto. Quedan guardados para, más adelante, crear el presupuesto en Contabilium desde acá.
// Necesitan las columnas de supabase/migrations/20261202_presupuesto_empresa_pv.sql: sin ellas se guarda igual, sin esos datos.
export const UNIT_COLUMNS = ["business_unit", "point_of_sale", "client_cuit", "contabilium_company", "contabilium_numero", "contabilium_at"];

export function quoteRow({ id, number, userId, client, mode, payment, validDays, dollar, status = "borrador", unit = "", pv = "", cuit = "" }) {
  return {
    business_unit: unit || "",
    point_of_sale: pv || "",
    client_cuit: String(cuit || "").replace(/\D/g, ""),
    ...(id ? { id } : {}),
    quote_number: number,
    owner_id: userId,
    updated_by: userId,
    client_name: client || "",
    payment_method: payment?.id || "transferencia",
    price_mode: PRICE_MODE[mode] || "automatico",
    valid_days: Number(validDays) || 7,
    discount_percent: Number(payment?.discount_percent) || 0,
    surcharge_percent: Number(payment?.surcharge_percent) || 0,
    exchange_rate: Number(dollar?.rate) || 0,
    output_currency: "USD",
    status,
    updated_at: new Date().toISOString(),
  };
}

export function itemRows(quoteId, lines = []) {
  return lines.filter((line) => line.row).map((line, index) => ({
    quote_id: quoteId,
    line_key: `${index + 1}-${line.id || line.sku || "x"}`,
    variant_id: line.id || null,
    product_id: line.product_id || null,
    product_name: line.name || "Producto",
    sku: line.sku || "",
    brand: line.brand || "",
    family: line.family || "",
    unit: line.unit || "unidad",
    quantity: Number(line.quantity) || 1,
    unit_amount: line.row.gross,
    currency: line.row.currency === "ARS" ? "ARS" : "USD",
    vat_rate: Number.isFinite(line.row.vat) ? line.row.vat : 0.21,
    price_source: line.row.list || "",
    line_snapshot: { mode: line.mode, row: line.row, rows: line.rows || [], photo: line.photo || "", refs: line.refs || null, attributes: line.attributes || null },
  }));
}

// Renglones guardados → renglones del cotizador (con el precio congelado).
export function linesFromItems(items = []) {
  return items.filter((item) => item.active !== false).map((item) => ({
    key: `${item.id}`,
    id: item.variant_id,
    product_id: item.product_id,
    name: item.product_name,
    sku: item.sku,
    brand: item.brand,
    family: item.family,
    unit: item.unit,
    quantity: Number(item.quantity) || 1,
    mode: item.line_snapshot?.mode || "minorista",
    rows: item.line_snapshot?.rows || [],
    frozenRow: item.line_snapshot?.row || null,
    photo: item.line_snapshot?.photo || "",
    refs: item.line_snapshot?.refs || null,
    attributes: item.line_snapshot?.attributes || null,
    loading: false,
  }));
}

export function quoteSummary(quote, items = []) {
  const lines = items.filter((item) => item.active !== false).map((item) => ({ quantity: Number(item.quantity) || 0, row: item.line_snapshot?.row || { gross: Number(item.unit_amount) || 0, net: (Number(item.unit_amount) || 0) / (1 + (Number(item.vat_rate) || 0.21)) } }));
  const totals = quoteTotals(lines, { payment: { discount_percent: quote.discount_percent, surcharge_percent: quote.surcharge_percent } });
  const issued = String(quote.issued_at || quote.created_at || "").slice(0, 10);
  const expires = issued ? new Date(Date.parse(`${issued}T12:00:00Z`) + (Number(quote.valid_days) || 7) * 86400000).toISOString().slice(0, 10) : "";
  return { totals, lines: lines.length, issued, expires, mode: MODE_BACK[quote.price_mode] || "minorista", first: items[0]?.product_name || "", unit: quote.business_unit || "", pv: quote.point_of_sale || "", cuit: quote.client_cuit || "", cbCompany: quote.contabilium_company || "", cbNumber: quote.contabilium_numero || "" };
}

// Error de PostgREST cuando la columna todavía no existe en la base (migración sin aplicar).
export const missingColumn = (error) => /business_unit|point_of_sale|client_cuit|contabilium_company|contabilium_numero|contabilium_at/.test(String(error?.message || "")) && (error?.code === "PGRST204" || /column|schema cache/i.test(String(error?.message || "")));
export const withoutUnit = (quote) => Object.fromEntries(Object.entries(quote).filter(([key]) => !UNIT_COLUMNS.includes(key)));

export async function saveQuote(supabase, { quote, lines }) {
  let { data: saved, error } = await supabase.from("sales_quotes").upsert(quote).select("id,quote_number,status").single();
  let unitSaved = true;
  if (error && missingColumn(error)) {
    unitSaved = false;
    ({ data: saved, error } = await supabase.from("sales_quotes").upsert(withoutUnit(quote)).select("id,quote_number,status").single());
  }
  if (error) throw error;
  saved = { ...saved, unitSaved };
  // Renglones: se reemplazan (se apagan los viejos y se insertan los de ahora).
  await supabase.from("sales_quote_items").update({ active: false, updated_at: new Date().toISOString() }).eq("quote_id", saved.id);
  const rows = itemRows(saved.id, lines).map((row, index) => ({ ...row, line_key: `${Date.now()}-${index + 1}` }));
  if (rows.length) {
    const { error: itemsError } = await supabase.from("sales_quote_items").insert(rows);
    if (itemsError) throw itemsError;
  }
  return saved;
}

export async function listQuotes(supabase, limit = 60) {
  const { data: quotes, error } = await supabase.from("sales_quotes").select("*").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  if (!quotes?.length) return [];
  const { data: items } = await supabase.from("sales_quote_items").select("*").in("quote_id", quotes.map((quote) => quote.id)).eq("active", true);
  const byQuote = new Map();
  for (const item of items || []) byQuote.set(item.quote_id, [...(byQuote.get(item.quote_id) || []), item]);
  return quotes.map((quote) => ({ quote, items: byQuote.get(quote.id) || [], summary: quoteSummary(quote, byQuote.get(quote.id) || []) }));
}

/**
 * 5/12: presupuestos desde una fecha (con el total de sus renglones), para medir cuántos terminan en venta
 * (quote-conversion.mjs presupuestoConversion). La base decide cuáles se ven (cada vendedor, los suyos).
 * Si no se puede leer devuelve { quotes: [], items: [], error }.
 */
export async function loadQuotesSince(supabase, sinceIso) {
  try {
    const quotes = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await supabase.from("sales_quotes").select("*").gte("created_at", sinceIso).order("created_at").order("id").range(from, from + 999);
      if (error) return { quotes: [], items: [], error: error.message };
      quotes.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const items = [];
    const ids = quotes.map((quote) => quote.id);
    for (let start = 0; start < ids.length; start += 150) {
      const { data, error } = await supabase.from("sales_quote_items").select("quote_id,quantity,unit_amount,active").in("quote_id", ids.slice(start, start + 150)).eq("active", true).limit(5000);
      if (!error) items.push(...(data || []));
    }
    return { quotes, items, error: "" };
  } catch (failure) {
    return { quotes: [], items: [], error: failure?.message || String(failure) };
  }
}

export async function setQuoteStatus(supabase, id, status, userId) {
  const { error } = await supabase.from("sales_quotes").update({ status, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

/**
 * Datos listos para crear el presupuesto en Contabilium más adelante (02/12). NO se manda a ningún lado: el formato
 * exacto del pedido a Contabilium se confirma cuando se haga esa parte. Precios en USD, neto sin IVA, por unidad.
 */
export function contabiliumDraft({ unit = "", pv = "", client = "", cuit = "", validDays = 7, lines = [] }) {
  const missing = [];
  if (!unit) missing.push("unidad de negocio");
  if (!pv) missing.push("punto de venta");
  if (!client) missing.push("cliente");
  const items = lines.filter((line) => line.row).map((line) => ({ codigo: line.sku || "", descripcion: line.name || "", cantidad: Number(line.quantity) || 1, precioUnitarioNetoUsd: Math.round(line.row.net * 10000) / 10000, iva: Number.isFinite(line.row.vat) ? line.row.vat : 0.21 }));
  if (!items.length) missing.push("productos");
  if (items.some((item) => !item.codigo)) missing.push("SKU en todos los productos");
  return { ready: missing.length === 0, missing, empresa: unit, puntoDeVenta: pv, cliente: client, cuit: String(cuit || "").replace(/\D/g, ""), moneda: "USD", validezDias: Number(validDays) || 7, items };
}

// 02/12 (Felipe): número de Contabilium del presupuesto. Hoy se carga a mano (la API de Contabilium no da los
// presupuestos y la copia solo trae facturas, notas y COT). Formato de la copia: «0006-00011425».
export function contabiliumNumber(raw = "", pv = "") {
  const text = String(raw || "").trim();
  const match = text.match(/^(\d{1,5})\s*-\s*(\d{1,8})$/);
  if (match) return `${match[1].padStart(4, "0").slice(-4)}-${match[2].padStart(8, "0")}`;
  const digits = text.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length >= 12) return `${digits.slice(0, 4)}-${digits.slice(4).padStart(8, "0").slice(-8)}`;
  const point = String(pv || "").replace(/\D/g, "");
  return point && digits.length <= 8 ? `${point.padStart(4, "0").slice(-4)}-${digits.padStart(8, "0")}` : "";
}

/** Se puede borrar si no tiene número de Contabilium, o si ese número ya no figura en la copia de Contabilium. */
export function deleteCheck(quote = {}, foundInContabilium = false) {
  const number = String(quote.contabilium_numero || "");
  if (number && foundInContabilium) return { ok: false, reason: `No se puede borrar: ya está en Contabilium (N.º ${number}).` };
  return { ok: true, reason: number ? `El N.º ${number} no aparece en Contabilium: se puede borrar.` : "" };
}

export async function existsInContabilium(supabase, company = "", numero = "") {
  if (!company || !numero) return false;
  const { data, error } = await supabase.from("contabilium_comprobantes").select("id,tipo").eq("company", company).eq("numero", numero).limit(1);
  if (error) throw error;
  return Boolean(data?.length);
}

export async function saveContabiliumNumber(supabase, id, { company = "", numero = "" }, userId) {
  const { error } = await supabase.from("sales_quotes").update({ contabilium_company: company, contabilium_numero: numero, contabilium_at: numero ? new Date().toISOString() : null, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

// Borra el presupuesto y sus renglones (la base solo deja borrar los propios). Antes se fija en Contabilium.
export async function deleteQuote(supabase, quote) {
  const found = quote.contabilium_numero ? await existsInContabilium(supabase, quote.contabilium_company || quote.business_unit, quote.contabilium_numero) : false;
  const check = deleteCheck(quote, found);
  if (!check.ok) return check;
  const items = await supabase.from("sales_quote_items").delete().eq("quote_id", quote.id);
  if (items.error) throw items.error;
  const { error } = await supabase.from("sales_quotes").delete().eq("id", quote.id);
  if (error) throw error;
  return check;
}

export { lineTotals };
