// Datos del Control de tipo de cambio (Facturación). Solo lee: comprobantes de Contabilium en dólares y LP de los
// últimos días, las facturas que citan (aunque sean más viejas) y el dólar BNA de cada día (/api/dolar?desde&hasta).
import { USD_MONEDAS } from "./billing-view.mjs";
import { arToday } from "./ar-date.mjs";

const COLUMNS = "company,id,tipo,numero,fecha,cliente,total,moneda,tc,asociado:raw->>IdComprobanteAsociado";
const PAGE = 1000;
const minusDays = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

export async function loadControlTc(supabase, days = 60, http = fetch) {
  const hasta = arToday();
  const desde = minusDays(hasta, days);
  const rows = [];
  for (let offset = 0; offset < 10000; offset += PAGE) {
    const { data, error } = await supabase.from("contabilium_comprobantes").select(COLUMNS)
      .gte("fecha", desde).or(`moneda.in.(${[...USD_MONEDAS].join(",")}),tipo.ilike.LP*`)
      .order("fecha", { ascending: false }).order("id").range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  const have = new Set(rows.map((row) => `${row.company}|${row.id}`));
  const wanted = [...new Set(rows.map((row) => String(row.asociado || "")).filter((id) => id && id !== "0" && ![...have].some((key) => key.endsWith(`|${id}`))))];
  const related = [];
  for (let i = 0; i < wanted.length; i += 200) {
    const { data, error } = await supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,tc,moneda,total").in("id", wanted.slice(i, i + 200));
    if (!error) related.push(...(data || []));
  }
  // El dólar: desde 10 días antes (día hábil anterior y fines de semana largos).
  let rates = [];
  let ratesError = "";
  try {
    const response = await http(`/api/dolar?desde=${minusDays(desde, 10)}&hasta=${hasta}`);
    const body = await response.json().catch(() => null);
    if (response.ok && Array.isArray(body?.rates)) rates = body.rates;
    else ratesError = body?.error || `HTTP ${response.status}`;
  } catch (error) { ratesError = String(error?.message || error); }
  return { rows, related, rates, ratesError, desde, hasta };
}

// 05/12 (Facturación → Controles): todos los comprobantes del período (importes y punto de venta).
const ALL_COLUMNS = "company,id,tipo,numero,fecha,cliente,total,neto,saldo,moneda";
export async function loadControlComprobantes(supabase, days = 60) {
  const hasta = arToday();
  const desde = minusDays(hasta, days);
  const rows = [];
  for (let offset = 0; offset < 15000; offset += PAGE) {
    const { data, error } = await supabase.from("contabilium_comprobantes").select(ALL_COLUMNS)
      .gte("fecha", desde).order("fecha", { ascending: false }).order("id").range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return { rows, desde, hasta };
}
