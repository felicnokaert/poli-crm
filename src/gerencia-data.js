// Gerencia v2 (02/12): lecturas de las pestañas. Solo lee. Lo que piden dos pestañas (ventas de un período, saldos, la
// lista del equipo) se lee UNA vez y se comparte unos minutos (remember de read-pages.mjs).
import { loadSellerStats } from "./seller-stats-data.js";
import { adminFetch } from "./admin-api.mjs";
import { readPages, remember } from "./read-pages.mjs";
import { looseSku } from "./product-ranking.mjs";
import { unitShares } from "./debt-filters.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { conteoDb } from "./logistica/conteo-db.js";
import { diagnosticar } from "./logistica/reclamos-causas.mjs";
import { cargarTamboresMaquinas } from "./tambores-datos.js";
import { contabiliumIndex } from "./stock-sheet.mjs";
import { pricesBySku } from "./stock-prices.mjs";
import { breakdownFromRows, salesRowsFromBreakdown, salesBreakdown, sellersFromSalesRows, monthlyFromItems, tablaStock } from "./gerencia-model.mjs";

const TTL = 5 * 60 * 1000;
// Dólar BNA (el mismo /api/dolar de Productos y Stock).
async function loadDollar() {
  try {
    const response = await fetch("/api/dolar");
    if (!response.ok) return null;
    const body = await response.json();
    return Number(body?.rate) > 0 ? { rate: Number(body.rate) } : null;
  } catch { return null; }
}
const nextDay = (day) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

/** Ventas de Contabilium de un período (vendedores, comprobantes y renglones). 02/12 v3: suma las facturas de Mercado
 *  Libre (contabilium_comprobantes_ml, canal 'ml'; sus renglones ya vienen en contabilium_items) y el origen de cada
 *  comprobante (Shopify), para partir las ventas por canal. rows (por vendedor) sigue siendo SOLO lo directo. */
export const loadPeriodSales = (supabase, { from, to }) => remember(`gerencia:ventas:${from}:${to}`, async () => {
  // 03/12: las facturas de ML se piden a la vez que el resto (antes, una atrás de la otra).
  const [base, ml] = await Promise.all([
    loadSellerStats(supabase, { from, to }),
    readPages(() => supabase.from("contabilium_comprobantes_ml").select("company,id,tipo,numero,fecha,total,moneda").gte("fecha", from).lte("fecha", to).order("id").order("company")).catch(() => []),
  ]);
  return { ...base, comprobantes: [...base.comprobantes, ...ml.map((row) => ({ ...row, canal: "ml" }))], mlCount: ml.length };
}, { ttlMs: TTL });

// ── 03/12: Resumen rápido ─────────────────────────────────────────────────────────────────────────────────────
// Ventas agrupadas en la base (función gerencia_ventas, migración 20261203_gerencia_rapida.sql): ~30 filas en vez de
// miles de renglones. Sin la migración, se calcula en el navegador con lo mismo de siempre (mismas filas, mismo criterio).
const MISSING_FN = /PGRST202|42883|could not find the function|does not exist/i;
let rpcState = { ventas: null, mensual: null, clientes: null, productos: null };
export function resetGerenciaRpc() { rpcState = { ventas: null, mensual: null, clientes: null, productos: null }; }
async function tryRpc(kind, supabase, name, args) {
  if (rpcState[kind] === false || typeof supabase?.rpc !== "function") return null;
  try {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    rpcState[kind] = true;
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (MISSING_FN.test(`${error?.code || ""} ${error?.message || error}`)) { rpcState[kind] = false; return null; }
    throw error;
  }
}

/** Ventas de un período por empresa, punto de venta, vendedor y canal: [{ company, pv, vendedor, canal, comprobantes,
 *  usd, ars, sin_detalle }]. source: 'base' (función de la base) o 'app' (calculado acá). */
export const loadVentasResumen = (supabase, { from, to }, { marked = null } = {}) => remember(`gerencia:ventas-resumen:${from}:${to}`, async () => {
  const rows = await tryRpc("ventas", supabase, "gerencia_ventas", { desde: from, hasta: to });
  if (rows) return { rows: rows.map((row) => ({ ...row, usd: Number(row.usd) || 0, ars: Number(row.ars) || 0, comprobantes: Number(row.comprobantes) || 0, sin_detalle: Number(row.sin_detalle) || 0 })), source: "base" };
  const sales = await loadPeriodSales(supabase, { from, to });
  return { rows: salesRowsFromBreakdown(salesBreakdown(sales, { marked })), source: "app" };
}, { ttlMs: TTL });

// Nombres y mails de los IDVendedor (crm_system_status 'contabilium-vendedores'). Una lectura cada 10 minutos.
export const loadSellerNames = (supabase) => remember("gerencia:vendedores-nombres", async () => {
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
    return { names: data?.detail?.names || {}, emails: data?.detail?.emails || {} };
  } catch { return { names: {}, emails: {} }; }
}, { ttlMs: 10 * 60 * 1000 });

/** 03/12 (velocidad): «Ventas → Por vendedor» con la función de la base (las mismas ~30 filas que el Resumen, y la
 *  comparte si ya se leyó) en vez de comprobantes y renglones. null si la base todavía no tiene las funciones. */
export const loadSellersFast = (supabase, { from, to }) => remember(`gerencia:vendedores-rapido:${from}:${to}`, async () => {
  // Las tres cosas a la vez (si la base no tiene las funciones, la primera devuelve null y se calcula como antes).
  const [rows, clientes, { names, emails }] = await Promise.all([
    tryRpc("ventas", supabase, "gerencia_ventas", { desde: from, hasta: to }),
    tryRpc("clientes", supabase, "gerencia_vendedores_clientes", { desde: from, hasta: to }).catch(() => null),
    loadSellerNames(supabase),
  ]);
  if (!rows) return null;
  const built = sellersFromSalesRows(rows, clientes || [], names);
  // El Resumen puede usar estas mismas filas (mismo período): no se vuelven a pedir.
  remember(`gerencia:ventas-resumen:${from}:${to}`, () => ({ rows: rows.map((row) => ({ ...row, usd: Number(row.usd) || 0, ars: Number(row.ars) || 0, comprobantes: Number(row.comprobantes) || 0, sin_detalle: Number(row.sin_detalle) || 0 })), source: "base" }), { ttlMs: TTL });
  return { ...built, names, emails, fast: true };
}, { ttlMs: TTL });

/** 03/12 (velocidad): «Ventas → Comparación» con las funciones de la base (ventas agrupadas + productos). null si la base
 *  todavía no tiene alguna (se calcula como antes). */
export const loadComparacionFast = (supabase, { from, to }) => remember(`gerencia:comparacion-rapido:${from}:${to}`, async () => {
  const [quick, products] = await Promise.all([
    loadSellersFast(supabase, { from, to }),
    tryRpc("productos", supabase, "gerencia_ventas_productos", { desde: from, hasta: to }).catch(() => null),
  ]);
  if (!quick || !products) return null;
  const rows = (await loadVentasResumen(supabase, { from, to })).rows;
  return { ...quick, breakdown: breakdownFromRows(rows, products, [], quick.names) };
}, { ttlMs: TTL });

/** Ventas en dólares por mes y canal (mini gráficos): [{ mes: 'AAAA-MM', canal, usd }]. Sin la función de la base se
 *  calcula con los renglones del período (más lento: se pide después de mostrar los números). */
export const loadVentasMensual = (supabase, { from, to, fallbackFrom = "" }) => remember(`gerencia:ventas-mes:${from}:${to}`, async () => {
  const rows = await tryRpc("mensual", supabase, "gerencia_ventas_mensual", { desde: from, hasta: to });
  if (rows) return rows.map((row) => ({ mes: String(row.mes), canal: row.canal, usd: Number(row.usd) || 0 }));
  // Sin la función: menos meses (fallbackFrom), para no bajar un año entero de renglones.
  if (fallbackFrom && fallbackFrom > from) from = fallbackFrom;
  // Sin la función: solo los renglones con lo justo (sin comprobantes ni el JSON de cada uno). Para las barras alcanza:
  // la factura de Mercado Libre trae canal 'ml' en el renglón; lo de Shopify queda como Directa hasta la migración.
  const items = await readPages(() => supabase.from("contabilium_items").select("fecha,codigo,nombre,signo,neto_usd").gte("fecha", from).lte("fecha", to).order("fecha").order("company").order("comprobante_id").order("linea"), { parallel: 8 });
  const out = monthlyFromItems({ comprobantes: [], items });
  out.partial = Boolean(fallbackFrom) && from === fallbackFrom; // menos meses que los pedidos
  return out;
}, { ttlMs: 30 * 60 * 1000 });

/** Avance del relleno histórico de renglones (crm_system_status 'contabilium-historico'). */
export const loadHistorico = (supabase) => remember("gerencia:historico", async () => {
  try {
    const { data } = await supabase.from("crm_system_status").select("detail,updated_at").eq("key", "contabilium-historico").maybeSingle();
    return data?.detail ? { ...data.detail, updatedAt: data.updated_at } : null;
  } catch { return null; }
}, { ttlMs: 10 * 60 * 1000 });

export { loadNonProductMarks } from "./non-product-data.js";

/** Desde cuándo hay datos de cada empresa (primera fecha de comprobantes, renglones y facturas de Mercado Libre).
 *  { POLIPLAST: { comprobantes, renglones, ml } }. Los dólares salen de los renglones. */
export const COMPANIES = ["POLIPLAST", "FOAMFACTORY", "COMARG", "POLIOCHO"];
export const loadCoverage = (supabase) => remember("gerencia:cobertura", async () => {
  const first = async (table, company) => {
    try {
      const { data } = await supabase.from(table).select("fecha").eq("company", company).order("fecha", { ascending: true }).limit(1);
      return data?.[0]?.fecha ? String(data[0].fecha).slice(0, 10) : "";
    } catch { return ""; }
  };
  const out = {};
  await Promise.all(COMPANIES.map(async (company) => {
    const [comprobantes, renglones, ml] = await Promise.all([first("contabilium_comprobantes", company), first("contabilium_items", company), first("contabilium_comprobantes_ml", company)]);
    if (comprobantes || renglones || ml) out[company] = { comprobantes, renglones, ml };
  }));
  return out;
}, { ttlMs: 30 * 60 * 1000 });

/** Vendedores marcados, objetivos y perfiles del equipo (servidor: action 'gerencia-config', lib/gerencia-config.mjs). */
export async function loadGerenciaConfig() {
  const response = await adminFetch({ action: "gerencia-config", op: "read" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
export async function saveGerenciaConfig(body) {
  const response = await adminFetch({ action: "gerencia-config", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

/** Usuarios de la app (para saber qué vendedor es del equipo). complete = la lista es de TODOS (si no, se usan los mails
 *  cargados en Datos → Contabilium → Vendedores). Con la función poliplast_equipo_nombres (migración 20261202_gerencia_v2)
 *  la ve también Gerencia; sin ella, solo un administrador. */
export const loadTeamUsers = (supabase) => remember("gerencia:equipo", async () => {
  try {
    const { data, error } = await supabase.rpc("poliplast_equipo_nombres");
    if (!error && Array.isArray(data) && data.length) return { users: data, complete: true, withIds: data.some((row) => row.user_id) };
  } catch { /* sin la función */ }
  try {
    const { data, error } = await supabase.from("app_user_roles").select("email,full_name");
    if (!error && Array.isArray(data) && data.length > 1) return { users: data, complete: true, withIds: false };
  } catch { /* sin permiso */ }
  return { users: [], complete: false, withIds: false };
}, { ttlMs: TTL });

// Saldos de clientes: la lectura vive en balances-data.js (la comparte Facturación → Saldos).
export { loadSaldos, loadSaldoCuits } from "./balances-data.js";

/** Reclamos de Mercado Libre desde una fecha (con quién preparó y de quién fue, según Logística). */
export const loadReclamos = (supabase, from, to = "") => remember(`gerencia:reclamos:${from}:${to}`, async () => {
  const rows = await readPages(() => {
    let query = supabase.from("ml_reclamos").select("*").gte("fecha", from);
    if (to) query = query.lt("fecha", nextDay(to));
    return query.order("claim_id");
  });
  return rows.map((row) => ({ ...row, responsable: diagnosticar(row).responsable }));
}, { ttlMs: TTL });

/** Ventas de POLIOCHO sin factura (COT) desde una fecha: base de la «cuenta promo» (a definir con Felipe). */
export const loadPoliochoCot = (supabase, from) => remember(`gerencia:promo:${from}`, async () => {
  const rows = await readPages(() => withoutDrafts(supabase.from("contabilium_comprobantes").select("id,total,saldo,fecha").eq("company", "POLIOCHO").like("tipo", "COT%").gte("fecha", from)).order("id"));
  return { cantidad: rows.length, total: rows.reduce((sum, row) => sum + (Number(row.total) || 0), 0), saldo: rows.reduce((sum, row) => sum + Math.max(0, Number(row.saldo) || 0), 0) };
}, { ttlMs: TTL });

// ── Equipo ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Escaneos de etiquetas del período (base de conteo, la misma que lee Etiquetas → Cortes). */
export const loadScans = (from, to) => remember(`gerencia:escaneos:${from}:${to}`, () => {
  const db = conteoDb();
  return readPages(() => db.from("etq_escaneos").select("envio,por,creado,estado,lineas").gte("creado", `${from}T03:00:00Z`).lt("creado", `${nextDay(to)}T03:00:00Z`).order("creado"), { max: 40000 });
}, { ttlMs: TTL });

/** Cambios de estado de Entregas del período (impreso, despachado, entregado), con el operario. */
export const loadDespachos = (supabase, from, to) => remember(`gerencia:despachos:${from}:${to}`, () => readPages(() => supabase.from("entregas_eventos")
  .select("id,tipo,a_estado,operador,user_email,created_at").eq("tipo", "estado").in("a_estado", ["impreso", "despachado", "entregado"])
  .gte("created_at", `${from}T03:00:00Z`).lt("created_at", `${nextDay(to)}T03:00:00Z`).order("id")), { ttlMs: TTL });

/** Cobros de PoliRecibos del período (quién los cargó y quién los confirmó). Si el esquema recibos no está a la vista,
 *  devuelve null (la tarjeta lo dice). */
export const loadRecibosEquipo = (supabase, from, to) => remember(`gerencia:recibos:${from}:${to}`, async () => {
  if (typeof supabase?.schema !== "function") return null;
  try {
    const db = supabase.schema("recibos");
    const pagos = await readPages(() => db.from("pagos").select("id,subido_por,confirmado_por,created_at").gte("created_at", `${from}T03:00:00Z`).lt("created_at", `${nextDay(to)}T03:00:00Z`).order("id"));
    const { data: perfiles } = await db.from("perfiles").select("user_id,nombre");
    return { pagos, perfiles: perfiles || [] };
  } catch { return null; }
}, { ttlMs: TTL });

/** Presupuestos del cotizador por persona (sales_quotes). Hoy cada uno ve solo los suyos (permiso de la base). */
export const loadQuotes = (supabase, from, to) => remember(`gerencia:presupuestos:${from}:${to}`, async () => {
  try {
    return await readPages(() => supabase.from("sales_quotes").select("id,owner_id,status,created_at").gte("created_at", `${from}T03:00:00Z`).lt("created_at", `${nextDay(to)}T03:00:00Z`).order("id"));
  } catch { return []; }
}, { ttlMs: TTL });

// ── Tambores y máquinas como tabla ─────────────────────────────────────────────────────────────────────────────
/** Lo mismo que la tarjeta «Tambores / Máquinas y repuestos» (cargarTamboresMaquinas) + stock de Contabilium, precio de
 *  lista, precio de Contabilium y costo (las mismas fuentes que Stock: pricesBySku y v_costo_sku). Solo de esos SKU. */
export async function loadTablaStock(supabase, { sinPlata = false } = {}) {
  const grupos = await cargarTamboresMaquinas(supabase);
  // 6/12 (Felipe): Expedición y depósito ven la misma tabla SIN costo, precio ni mínimo: ni siquiera se leen.
  if (sinPlata) {
    const limpio = (lista) => lista.map((f) => ({ ...f, minimo: null, bajo: false, demora: null }));
    return { filas: tablaStock({ tambores: limpio(grupos.tambores), maquinas: limpio(grupos.maquinas) }), porDefecto: grupos.porDefecto, config: [], rate: 0 };
  }
  const skus = [...new Set([...grupos.tambores, ...grupos.maquinas].map((row) => row.sku))];
  const chunks = (list, size = 150) => { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; };
  const safe = (promise, fallback) => Promise.resolve(promise).then((value) => value, () => fallback);
  const [cbRow, variants, costs, unique, lists, dollar] = await Promise.all([
    safe(supabase.from("crm_system_status").select("detail").eq("key", "contabilium-stock").maybeSingle().then(({ data }) => data), null),
    safe(Promise.all(chunks(skus).map((part) => supabase.from("catalog_variants").select("id,sku,name").in("sku", part).then(({ data }) => data || []))).then((parts) => parts.flat()), []),
    safe(Promise.all(chunks(skus).map((part) => supabase.from("product_costs").select("sku,cost,currency,source,detail,updated_at,updated_by").in("sku", part).then(({ data }) => data || []))).then((parts) => parts.flat()), []),
    safe(Promise.all(chunks(skus).map((part) => supabase.from("v_costo_sku").select("sku,costo,moneda,fuente").in("sku", part).then(({ data, error }) => { if (error) throw error; return data || []; }))).then((parts) => parts.flat()), null),
    safe(supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status").then(({ data }) => data || []), []),
    safe(loadDollar(), null),
  ]);
  const prices = variants.length
    ? await safe(Promise.all(chunks(variants.map((v) => v.id)).map((part) => supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").in("variant_id", part).then(({ data }) => data || []))).then((parts) => parts.flat()), [])
    : [];
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const priceMap = pricesBySku({ variants, prices, lists, costs, unique, rate: dollar?.rate || 0, today });
  const filas = tablaStock(grupos, { cb: contabiliumIndex(cbRow?.detail || {}), prices: priceMap });
  const { data: config } = await safe(supabase.from("stock_sku_config").select("*").in("sku", skus.length ? skus : ["-"]), { data: [] });
  return { filas, porDefecto: grupos.porDefecto, config: config || [], rate: dollar?.rate || 0 };
}

// ── 04/12: Ventas → Por vendedor (dólares netos, por razón social, unidad y familia, con el reparto por cliente) ──────
/** Vendedor/es de cada cliente (tabla cliente_vendedores, ficha del cliente). Sin la tabla (migración sin aplicar) o sin
 *  permiso: lista vacía y `missing` (todo sigue como antes). */
export const loadClientSellers = (supabase) => remember("gerencia:cliente-vendedores", async () => {
  try {
    const rows = await readPages(() => supabase.from("cliente_vendedores").select("cliente_key,vendedor,pct,cliente").order("cliente_key").order("vendedor"));
    return { rows, missing: false };
  } catch (error) {
    return { rows: [], missing: true, error: error?.message || String(error) };
  }
}, { ttlMs: TTL });

/** Ventas del período por vendedor, cliente, unidad y familia ({ company, vendedor, cliente_key, cliente, unidad,
 *  familia, comprobantes, usd }) + lo de Mercado Libre aparte. Con la función de la base (gerencia_ventas_clientes) o,
 *  sin ella, calculado acá con comprobantes y renglones (sin unidad ni familia). */
export const loadVendedoresBoard = (supabase, { from, to }) => remember(`gerencia:vendedores-tabla:${from}:${to}`, async () => {
  const [{ names, emails }, assignments, resumen] = await Promise.all([
    loadSellerNames(supabase),
    loadClientSellers(supabase),
    loadVentasResumen(supabase, { from, to }).catch(() => ({ rows: [] })),
  ]);
  let rows = null; let source = "base";
  if (rpcState.clientes2 !== false && typeof supabase?.rpc === "function") {
    try {
      // Por páginas (una función que devuelve filas también respeta el tope de 1000 por pedido).
      rows = await readPages(() => {
        const query = supabase.rpc("gerencia_ventas_clientes", { desde: from, hasta: to });
        if (typeof query?.order !== "function") return { range: () => Promise.resolve(query).then((result) => result) };
        return query.order("company").order("vendedor").order("cliente_key").order("unidad").order("familia");
      });
      rpcState.clientes2 = true;
    } catch (error) {
      if (!MISSING_FN.test(`${error?.code || ""} ${error?.message || error}`)) throw error;
      rpcState.clientes2 = false;
    }
  }
  if (!rows) {
    const { clientRowsFromSales } = await import("./gerencia-vendedores.mjs");
    const sales = await loadPeriodSales(supabase, { from, to });
    rows = clientRowsFromSales(sales);
    source = "app";
  }
  const mlUsd = (resumen.rows || []).filter((row) => row.canal === "ml").reduce((sum, row) => sum + (Number(row.usd) || 0), 0);
  return { rows: rows.map((row) => ({ ...row, usd: Number(row.usd) || 0, comprobantes: Number(row.comprobantes) || 0 })), names, emails, assignments, mlUsd: Math.round(mlUsd * 100) / 100, canalRows: (resumen.rows || []).map((row) => ({ company: row.company, canal: row.canal, usd: Number(row.usd) || 0 })), source };
}, { ttlMs: TTL });
/** Dólar BNA de hoy (o 0 si no se pudo leer). */
export const loadDollarRate = () => remember("gerencia:dolar", async () => (await loadDollar())?.rate || 0, { ttlMs: 15 * 60 * 1000 });

// ── 7/12: «Nos deben» con filtro por unidad ───────────────────────────────────────────────────────────────────────
/** Unidad (marca del catálogo) de cada comprobante con saldo: Map «EMPRESA|id» → { unidad: parte } (src/debt-filters.mjs).
 *  Lee solo los renglones de los comprobantes pendientes, de a 150 por empresa. Sin catálogo o sin renglones: vacío. */
export const loadDebtUnits = (supabase, clients = []) => {
  const byCompany = new Map();
  for (const client of clients) {
    for (const item of client.items || []) {
      if (item.credit || !(item.pendiente > 0) || !item.id) continue;
      if (!byCompany.has(client.company)) byCompany.set(client.company, new Set());
      byCompany.get(client.company).add(item.id);
    }
  }
  const size = [...byCompany.values()].reduce((sum, set) => sum + set.size, 0);
  return remember(`gerencia:deuda-unidades:${size}`, async () => {
    const safe = async (read) => { try { return await read(); } catch { return []; } };
    const [variants, products] = await Promise.all([
      safe(() => readPages(() => supabase.from("catalog_variants").select("sku,product_id").order("id"))),
      safe(() => readPages(() => supabase.from("catalog_products").select("id,brand").order("id"))),
    ]);
    const brandOf = new Map(products.map((row) => [row.id, row.brand || ""]));
    const exact = new Map(); const loose = new Map();
    for (const variant of variants) {
      const brand = brandOf.get(variant.product_id);
      if (!variant.sku || !brand) continue;
      const sku = String(variant.sku).trim().toUpperCase().replace(/\s+/g, "");
      if (!exact.has(sku)) exact.set(sku, brand);
      const key = looseSku(sku); if (key && !loose.has(key)) loose.set(key, brand);
    }
    const unitOf = (sku) => exact.get(sku) || loose.get(looseSku(sku)) || "";
    const lines = [];
    const reads = [];
    for (const [company, ids] of byCompany) {
      const list = [...ids].sort();
      for (let from = 0; from < list.length; from += 150) {
        const chunk = list.slice(from, from + 150);
        reads.push(safe(() => readPages(() => supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,neto,neto_usd").eq("company", company).in("comprobante_id", chunk).order("comprobante_id").order("linea"))).then((rows) => { lines.push(...rows); }));
      }
    }
    await Promise.all(reads);
    return unitShares(lines, unitOf);
  }, { ttlMs: TTL });
};
/** 05/12 Tesorería: lo que acompaña a las cajas (últimos movimientos, cheques en cartera, SERCOB, MAS TIN, cierres de la
 *  semana, COT de POLIOCHO del mes y dólar BNA). Cada parte es opcional: si una falla, las demás se muestran igual y
 *  `errores` dice cuál no se pudo leer. Las cajas van aparte (useRecibos("cajas")), que ya distingue «sin permiso». */
export async function loadTesoreriaExtras(supabase, today) {
  if (typeof supabase?.schema !== "function") return null;
  const { comisionesTercero, listarCheques, pagosDeTercero } = await import("./cobros-data.mjs");
  const db = supabase.schema("recibos");
  const desde = new Date(Date.parse(`${today}T12:00:00Z`) - 120 * 86400000).toISOString().slice(0, 10);
  const semana = new Date(Date.parse(`${today}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
  const errores = [];
  const parte = async (nombre, fn) => { try { return await fn(); } catch (error) { errores.push(`${nombre}: ${error?.message || error}`); return null; } };
  const rows = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message || String(error)); return data || []; };
  const [movimientos, cheques, sercob, mastin, cierres, promo, bna, comisiones] = await Promise.all([
    parte("movimientos", () => rows(db.from("movimientos_caja").select("id,caja_id,fecha,importe,concepto,contraparte,descripcion,created_at").order("fecha", { ascending: false }).order("created_at", { ascending: false }).limit(400))),
    parte("cheques", () => listarCheques(db, "cartera")),
    // SERCOB: un año, para que lo que nos debe hace más de 90 días no desaparezca de la cuenta.
    parte("SERCOB", () => pagosDeTercero(db, "SERCOB", { desde: new Date(Date.parse(`${today}T12:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10), hasta: today })),
    parte("MAS TIN", () => pagosDeTercero(db, "MASTIN", { desde, hasta: today })),
    parte("cierres", () => rows(db.from("cierres_caja").select("caja_id,fecha,diferencia").gte("fecha", semana))),
    parte("cuenta promo", () => loadPoliochoCot(supabase, `${today.slice(0, 7)}-01`)),
    parte("dólar", () => loadDollarRate()),
    parte("comisión de SERCOB", async () => (await comisionesTercero(db, "SERCOB")).historial),
  ]);
  return { movimientos: movimientos || [], cheques: cheques || [], sercob, mastin, comisiones: comisiones || [], cierres: cierres || [], promo, bna: bna || 0, errores };
}
