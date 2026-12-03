// Lecturas de los saldos de clientes (02/12). Las comparten Facturación → Saldos y Gerencia → Saldos: se lee UNA vez y
// queda unos minutos en memoria. Solo lee.
import { readPages, remember } from "./read-pages.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { withFastColumns } from "./seller-stats-data.js";

const TTL = 5 * 60 * 1000;

/** Comprobantes con saldo distinto de cero (todas las empresas), sin borradores. `asociado` = la factura que anula una
 *  nota de crédito; `tc` = dólar del comprobante; `synced_at` = cuándo se leyó ese saldo. La usan Facturación → Saldos y
 *  Gerencia → Saldos (una sola lectura compartida). */
export const SALDO_COLUMNS = "company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado:raw->>IdComprobanteAsociado,vendedor:raw->>IDVendedor,origen:raw->>Origen";
// 03/12: con la migración 20261203_gerencia_rapida.sql la columna `asociado` ya viene calculada (leerla del JSON entero
// de cada comprobante tardaba 1 s en la base; sin el JSON, 64 ms). Sin la migración, se lee como antes.
// 03/12: + vendedor y origen (Ventas → Deudores: cada comercial ve lo suyo; lo de Mercado Libre no cuenta).
export const SALDO_COLUMNS_FAST = "company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen";
export const loadSaldos = (supabase) => remember("gerencia:saldos", () => withFastColumns((fast) => readPages(() => withoutDrafts(
  supabase.from("contabilium_comprobantes").select(fast ? SALDO_COLUMNS_FAST : SALDO_COLUMNS).or("saldo.gt.0.5,saldo.lt.-0.5"),
).order("id"))), { ttlMs: TTL });

/** CUIT de los clientes con saldo (fichas de Contabilium). Devuelve Map «EMPRESA|id» → CUIT; si falla, queda vacío. */
export const loadSaldoCuits = (supabase, clients = []) => {
  const ids = [...new Set(clients.map((client) => client.clienteId).filter(Boolean))].sort();
  return remember(`gerencia:cuits:${ids.length}:${ids[0] || ""}:${ids[ids.length - 1] || ""}`, async () => {
    const map = new Map();
    const chunks = [];
    for (let from = 0; from < ids.length; from += 150) chunks.push(ids.slice(from, from + 150));
    await Promise.all(chunks.map(async (chunk) => {
      try {
        const { data, error } = await supabase.from("contabilium_clientes").select("company,id,cuit").in("id", chunk);
        if (error) return;
        for (const row of data || []) if (row.cuit) map.set(`${row.company}|${row.id}`, row.cuit);
      } catch { /* sin fichas: se muestra sin CUIT */ }
    }));
    return map;
  }, { ttlMs: TTL });
};
