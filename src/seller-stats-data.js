import { sellerStats } from "./seller-stats.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { readPages } from "./read-pages.mjs";

// Lectura para sellerStats (Ventas y Gerencia): comprobantes del período con el vendedor, sus renglones y los nombres
// (crm_system_status contabilium-vendedores). Solo lee.
// 03/12 (Felipe: «Gerencia, MUCHA DEMORA»): medido en la base, sacar `raw->>Origen` del JSON entero de cada comprobante
// era lo lento (el saldo: 1.024 ms contra 64 ms sin el JSON). La migración 20261203_gerencia_rapida.sql agrega la
// columna `origen` (y `asociado`) calculada una sola vez. Mientras no esté aplicada, se usa el JSON como antes. Y las
// cuatro lecturas (comprobantes, renglones, nombres) van a la vez, no una atrás de otra.
const readPaged = (query) => readPages(query);
const MISSING_COLUMN = /42703|does not exist|column .* not found|could not find/i;

// Recuerda si la base ya tiene las columnas rápidas (una sola prueba por pestaña). 03/12: si varias lecturas arrancan
// a la vez (Resumen pide dos períodos y los saldos), esperan la primera prueba en vez de fallar todas.
let fastColumns = null;
let probing = null;
export function resetFastColumns() { fastColumns = null; probing = null; }
const isMissingColumn = (error) => MISSING_COLUMN.test(`${error?.code || ""} ${error?.message || error}`);
/** Corre `run(fast)`: primero con las columnas nuevas; si la base todavía no las tiene, con el JSON. */
export async function withFastColumns(run) {
  if (fastColumns === null && probing) await probing;
  if (fastColumns !== null) return run(fastColumns);
  const attempt = Promise.resolve().then(() => run(true));
  probing = attempt.then(() => { fastColumns = true; }, (error) => { if (isMissingColumn(error)) fastColumns = false; }).finally(() => { probing = null; });
  try {
    return await attempt;
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
    fastColumns = false;
    return run(false);
  }
}

export async function loadSellerStats(supabase, { from, to, company = "" } = {}) {
  const comprobantes = () => withFastColumns((fast) => readPaged(() => {
    let query = withoutDrafts(supabase.from("contabilium_comprobantes").select(`company,id,tipo,numero,fecha,cliente_id,cliente,total,vendedor,${fast ? "origen,neto,moneda,tc" : "origen:raw->>Origen"}`).gte("fecha", from).lte("fecha", to)).order("id").order("company");
    if (company) query = query.eq("company", company);
    return query;
  }));
  const items = () => readPaged(() => {
    let query = supabase.from("contabilium_items").select("company,comprobante_id,fecha,codigo,nombre,signo,cantidad,neto,neto_usd,moneda,tc,canal,rubro").gte("fecha", from).lte("fecha", to).order("comprobante_id").order("company").order("linea"); // 03/12: orden único (si no, las páginas pueden repetir o saltear renglones)
    if (company) query = query.eq("company", company);
    return query;
  }).catch(() => []);
  const vendedores = async () => {
    try {
      const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
      return { names: data?.detail?.names || {}, emails: data?.detail?.emails || {} };
    } catch { return { names: {}, emails: {} }; } // sin nombres: «Vendedor 34829»
  };
  const [comps, lines, { names, emails }] = await Promise.all([comprobantes(), items(), vendedores()]);
  // 02/12 (Gerencia v2): también devuelve los comprobantes y renglones (Comparación y canales) y los mails de cada número.
  return { rows: sellerStats({ comprobantes: comps, items: lines, names, from, to }), names, emails, comprobantes: comps, items: lines };
}
