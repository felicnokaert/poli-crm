// Lecturas de Gerencia → Explorar (src/explore.mjs tiene la lógica). Ventas: función de la base gerencia_explorar (agrupa
// en la base, con subtotales y total). Sin esa función (migración 20261207_gerencia_explorar.sql todavía sin aplicar), un
// respaldo con gerencia_ventas_clientes (vendedor, razón social, unidad, familia y cliente; por mes/semana/trimestre/año
// pide un pedido por corte). Deuda: los mismos saldos que Gerencia → Saldos. Cobros: pagos confirmados de Cobros.
import { readPages, remember } from "./read-pages.mjs";
import { arToday } from "./ar-date.mjs";
import { loadDollarRate, loadGerenciaConfig, loadSellerNames, loadTeamUsers, loadVendedoresBoard } from "./gerencia-data.js";
import { loadSaldos } from "./balances-data.js";
import { clientBalances } from "./client-balances.mjs";
import { sellerDirectory } from "./gerencia-model.mjs";
import { assignmentsMap, attributeRows } from "./gerencia-vendedores.mjs";
import { DEFAULT_NO_VENDEDORES, DIMENSION, MEASURE, TIME_DIMS, aggregateFacts, cobrosFacts, deudaFacts, timeBuckets } from "./explore.mjs";

const MISSING_FN = /PGRST202|42883|could not find the function|does not exist/i;
const TTL = 5 * 60 * 1000;
let rpcMissing = false;

/** Quién es vendedor (para repartir lo de POLIOCHO 0003) y sus nombres. */
export const loadExploreDirectory = (supabase) => remember("explorar:directorio", async () => {
  const [{ names, emails }, team, config] = await Promise.all([
    loadSellerNames(supabase),
    loadTeamUsers(supabase).catch(() => ({ users: [], complete: false })),
    loadGerenciaConfig().catch(() => null),
  ]);
  const directory = sellerDirectory({ names, emails, users: team?.complete ? team.users : [], roles: config?.roles && Object.keys(config.roles).length ? config.roles : null, overrides: config?.overrides || {} });
  const nombres = {}; const noVendedores = new Set(DEFAULT_NO_VENDEDORES);
  for (const [id, entry] of directory) { nombres[id] = entry.name; if (entry.isSeller === false) noVendedores.add(id); else noVendedores.delete(id); }
  return { names: nombres, noVendedores: [...noVendedores].sort() };
}, { ttlMs: TTL });

/** Valores para los filtros: unidades y familias del catálogo. */
export const loadExploreOptions = (supabase) => remember("explorar:opciones", async () => {
  try {
    const rows = await readPages(() => supabase.from("catalog_products").select("brand,family").order("id"));
    const uniq = (key) => [...new Set(rows.map((row) => String(row[key] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    return { unidades: uniq("brand"), familias: uniq("family") };
  } catch { return { unidades: [], familias: [] }; }
}, { ttlMs: 30 * 60 * 1000 });

/** Filas agregadas para una especificación y un período. { rows, source: 'base' | 'respaldo' | 'deuda' | 'cobros', note }. */
export async function loadExploreRows(supabase, spec, period, { noVendedores = DEFAULT_NO_VENDEDORES, today = arToday() } = {}) {
  const source = MEASURE[spec.measure]?.source || "ventas";
  if (source === "deuda") {
    const rows = await remember(`explorar:deuda:${today}`, async () => deudaFacts(clientBalances(await loadSaldos(supabase), { today }).clients), { ttlMs: TTL });
    return { rows: aggregateFacts(rows, spec), source };
  }
  if (source === "cobros") {
    const facts = await remember(`explorar:cobros:${period.from}:${period.to}`, async () => {
      const [pagos, dolar] = await Promise.all([
        readPages(() => supabase.schema("recibos").from("pagos")
          .select("id,fecha_operacion,importe,moneda,tc_aplicado,cliente_id,cliente_texto,cliente:clientes(razon_social),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo)")
          .in("estado", ["confirmado", "recibo_emitido", "enviado"]).gte("fecha_operacion", period.from).lte("fecha_operacion", period.to).order("id")),
        loadDollarRate().catch(() => 0),
      ]);
      return cobrosFacts(pagos, { dolar });
    }, { ttlMs: TTL });
    return { rows: aggregateFacts(facts, spec), source, note: "Cobros cargados en la app (Cobros → Por revisar): los que no pasaron por la app no están." };
  }
  const key = `explorar:ventas:${period.from}:${period.to}:${spec.dim}:${spec.dim2}:${JSON.stringify(spec.filters)}:${noVendedores.join(",")}`;
  if (!rpcMissing && typeof supabase?.rpc === "function") {
    try {
      const rows = await remember(key, async () => {
        // Por páginas (una función que devuelve filas también respeta el tope de 1000 por pedido: producto × mes pasa).
        const args = { desde: period.from, hasta: period.to, dim1: spec.dim, dim2: spec.dim2 || "", filtros: spec.filters || {}, no_vendedores: noVendedores };
        return readPages(() => supabase.rpc("gerencia_explorar", args).order("nivel").order("k1").order("k2"), { max: 20000 });
      }, { ttlMs: TTL });
      return { rows, source: "base" };
    } catch (error) {
      if (!MISSING_FN.test(`${error?.code || ""} ${error?.message || error}`)) throw error;
      rpcMissing = true;
    }
  }
  return loadFallback(supabase, spec, period, noVendedores);
}

/** Lo que el respaldo no puede abrir/medir (lo dice la pantalla). */
export function fallbackLimit(spec) {
  const dims = [spec.dim, spec.dim2].filter(Boolean);
  const dim = dims.find((id) => DIMENSION[id]?.newOnly || id === "rubro" || id === "producto");
  if (dim) return `«${DIMENSION[dim].label}» necesita la función nueva de la base (falta aplicar la migración de Explorar).`;
  if (MEASURE[spec.measure]?.lines && spec.measure !== "usd") return `«${MEASURE[spec.measure].short}» necesita la función nueva de la base (falta aplicar la migración de Explorar).`;
  if (spec.filters?.canal?.length) return "El filtro por canal necesita la función nueva de la base.";
  return "";
}

async function loadFallback(supabase, spec, period, noVendedores) {
  const limit = fallbackLimit(spec);
  if (limit) { const error = new Error(limit); error.code = "explorar-sin-funcion"; throw error; }
  const time = [spec.dim, spec.dim2].find((id) => TIME_DIMS.has(id));
  const cuts = time ? timeBuckets(time, period).slice(0, 26).map((key, index, list) => cutRange(time, key, period, index === list.length - 1)) : [{ key: "", from: period.from, to: period.to }];
  const parts = await Promise.all(cuts.map(async (cut) => ({ cut, data: await loadVendedoresBoard(supabase, { from: cut.from, to: cut.to }) })));
  const isSeller = (id) => id !== "sin-vendedor" && !noVendedores.includes(String(id));
  const facts = [];
  for (const { cut, data } of parts) {
    const assignments = assignmentsMap(data.assignments?.rows || []);
    for (const row of attributeRows(data.rows || [], { isSeller, assignments })) {
      facts.push({ fecha: cut.from, razon: row.company, vendedor: row.vendedor, cliente_key: row.cliente_key, cliente: row.cliente, unidad: row.unidad || "", familia: row.familia || "", usd: row.usd, comprobantes: row.comprobantes });
    }
  }
  return { rows: aggregateFacts(facts, spec), source: "respaldo", note: "Sin Mercado Libre y con «comprobantes» aproximados: falta aplicar la función nueva de la base." };
}

// Desde/hasta de un corte de tiempo dentro del período (el primero y el último se recortan al período).
function cutRange(dim, key, period) {
  let from; let to;
  if (dim === "mes") { from = `${key}-01`; const [y, m] = key.split("-").map(Number); to = `${key}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; }
  else if (dim === "semana") { from = key; to = new Date(Date.parse(`${key}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10); }
  else if (dim === "trimestre") { const y = key.slice(0, 4); const q = Number(key.slice(6)); const m1 = (q - 1) * 3 + 1; const m3 = m1 + 2; from = `${y}-${String(m1).padStart(2, "0")}-01`; to = `${y}-${String(m3).padStart(2, "0")}-${String(new Date(Date.UTC(Number(y), m3, 0)).getUTCDate()).padStart(2, "0")}`; }
  else { from = `${key}-01-01`; to = `${key}-12-31`; }
  return { key, from: from < period.from ? period.from : from, to: to > period.to ? period.to : to };
}
