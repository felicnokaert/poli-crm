// Lecturas para la Salud del cliente (05/12). Solo lee y comparte la lectura entre pantallas (unos minutos en memoria).
// Reusa lo que ya leen otras pantallas: saldos (Facturación → Saldos), fichas de Contabilium (CUIT) y la caché del BCRA.
import { readPages, remember } from "./read-pages.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { loadSaldos } from "./balances-data.js";
import { arAddDays } from "./ar-date.mjs";

const TTL = 10 * 60 * 1000;

/** Comprobantes ya cobrados (saldo 0) del último año: para «cuántos días tarda en pagar» (misma regla que la proyección de caja). */
export const loadPagadas = (supabase) => remember("salud:pagadas", () => readPages(() => withoutDrafts(
  supabase.from("contabilium_comprobantes").select("company,cliente_id,cliente,tipo,numero,fecha,saldo,synced_at,origen")
    .eq("saldo", 0).gte("fecha", arAddDays(-365)).or("tipo.like.FC%,tipo.like.COT%,tipo.like.ND%"),
).order("company").order("id")), { ttlMs: TTL });

/** CUIT de las fichas de Contabilium: Map «EMPRESA|id» → CUIT. */
export const loadFichaCuits = (supabase) => remember("salud:cuits", async () => {
  const rows = await readPages(() => supabase.from("contabilium_clientes").select("company,id,cuit").order("company").order("id"));
  return new Map(rows.filter((row) => row.cuit).map((row) => [`${row.company}|${row.id}`, row.cuit]));
}, { ttlMs: TTL });

/** Caché del BCRA (solo lo ya consultado; no consulta al BCRA). */
export const loadBcraCache = (supabase) => remember("salud:bcra", () => readPages(() => supabase.from("bcra_deudores")
  .select("cuit,estado,situacion_max,cheques_sin_pagar,consultado_at,error").order("cuit")), { ttlMs: TTL });

const soft = async (load, fallback) => { try { return await load(); } catch { return fallback; } };

/** Todo junto. Si algo no se puede leer, esa parte queda vacía y el resto sigue (el semáforo no cuenta ese punto). */
export async function loadHealthInputs(supabase) {
  const [saldoRows, pagadas, cuits, bcraRows] = await Promise.all([
    soft(() => loadSaldos(supabase), []),
    soft(() => loadPagadas(supabase), []),
    soft(() => loadFichaCuits(supabase), new Map()),
    soft(() => loadBcraCache(supabase), []),
  ]);
  return { saldoRows, pagadas, cuits, bcraRows };
}
