// Ventas cargadas a mano ↔ Contabilium (11/12): lecturas. La lógica está en sale-link.mjs.
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta. Solo lee.
import { useEffect, useMemo, useState } from "react";
import { readPages, remember } from "./read-pages.mjs";
import { linkSales, lookupPlan, suggestionPlan } from "./sale-link.mjs";
import { arToday } from "./ar-date.mjs";

const COMP_COLS = "company,id,tipo,numero,fecha,cliente,cliente_id,neto,total,saldo,moneda,tc,vendedor,pv,origen";

async function withCuit(supabase, comps) {
  const byCompany = new Map();
  for (const comp of comps) if (comp.cliente_id) {
    const set = byCompany.get(comp.company) || new Set();
    set.add(String(comp.cliente_id));
    byCompany.set(comp.company, set);
  }
  const cuits = new Map();
  for (const [company, ids] of byCompany) {
    const list = [...ids];
    for (let i = 0; i < list.length; i += 150) {
      try {
        const { data } = await supabase.from("contabilium_clientes").select("company,id,cuit").eq("company", company).in("id", list.slice(i, i + 150));
        for (const row of data || []) cuits.set(`${row.company}:${row.id}`, row.cuit || "");
      } catch { /* sin CUIT: se empareja por nombre */ }
    }
  }
  return comps.map((comp) => ({ ...comp, cuit: cuits.get(`${comp.company}:${comp.cliente_id}`) || "" }));
}

/** Comprobantes con esos números (los de las ventas cargadas a mano). De a 100 números. */
export async function loadCompsByNumber(supabase, keys = []) {
  const out = [];
  for (let i = 0; i < keys.length; i += 100) {
    const part = keys.slice(i, i + 100);
    try {
      const rows = await readPages(() => supabase.from("contabilium_comprobantes").select(COMP_COLS).in("numero", part).order("company").order("id"));
      out.push(...rows);
    } catch { /* sin conexión o sin permiso: queda «esperando» */ }
  }
  return out;
}

/** Candidatos para las que no encontraron su número: el cliente (una palabra del nombre) a ±7 días. */
export async function loadCompsForSuggestions(supabase, plan = []) {
  const out = [];
  for (let i = 0; i < plan.length; i += 6) {
    const parts = await Promise.all(plan.slice(i, i + 6).map(async (row) => {
      try {
        const { data } = await supabase.from("contabilium_comprobantes").select(COMP_COLS).gte("fecha", row.from).lte("fecha", row.to).ilike("cliente", `%${row.word}%`).limit(20);
        return data || [];
      } catch { return []; }
    }));
    for (const rows of parts) out.push(...rows);
  }
  return out;
}

/** Vínculos de todas las ventas cargadas a mano (cacheado 5 min por la lista de números). */
export async function loadSaleLinks(supabase, sales = [], { today = arToday() } = {}) {
  const { keys } = lookupPlan(sales);
  const cacheKey = `ventas-vinculo:${keys.join(",")}`;
  const base = await remember(cacheKey, async () => withCuit(supabase, await loadCompsByNumber(supabase, keys)), { ttlMs: 5 * 60 * 1000 });
  let links = linkSales(sales, base, { today });
  const plan = suggestionPlan(sales, links);
  if (!plan.length) return { links, comps: base };
  const extra = await remember(`ventas-vinculo-sug:${plan.map((row) => `${row.id}:${row.word}:${row.from}`).join("|")}`, async () => withCuit(supabase, await loadCompsForSuggestions(supabase, plan)), { ttlMs: 5 * 60 * 1000 });
  const seen = new Set(base.map((comp) => `${comp.company}:${comp.id}`));
  const comps = [...base, ...extra.filter((comp) => !seen.has(`${comp.company}:${comp.id}`))];
  links = linkSales(sales, comps, { today });
  return { links, comps };
}

/** Hook: { links (Map o null mientras lee), loading, error }. Sin conexión, links = null (todas cuentan aparte). */
export function useSaleLinks(supabase, sales = []) {
  const [state, setState] = useState({ links: null, loading: false, error: "" });
  const signature = useMemo(() => (sales || []).map((sale) => `${sale.id}:${sale.documentKey || ""}:${sale.pointOfSale}-${sale.documentNumber}:${sale.date}:${sale.ctbLink?.id || ""}:${(sale.ctbRejected || []).join(",")}`).join("|"), [sales]);
  useEffect(() => {
    if (!supabase || !(sales || []).length) { setState({ links: null, loading: false, error: "" }); return undefined; }
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      try {
        const { links } = await loadSaleLinks(supabase, sales);
        if (alive) setState({ links, loading: false, error: "" });
      } catch (failure) {
        if (alive) setState({ links: null, loading: false, error: failure?.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** Renglones de un comprobante (contabilium_items) en orden. */
export const loadCompItems = (supabase, comp) => remember(`ventas-vinculo:items:${comp.company}:${comp.id}`, async () => {
  if (!supabase || !comp?.company || !comp?.id) return [];
  const { data, error } = await supabase.from("contabilium_items").select("linea,codigo,nombre,cantidad,neto,neto_usd,moneda,tc,signo").eq("company", comp.company).eq("comprobante_id", String(comp.id)).order("linea");
  if (error) throw new Error(error.message);
  return data || [];
}, { ttlMs: 10 * 60 * 1000 });

/** Comprobantes de Contabilium de estos números de vendedor en el período (para Mis ventas → Comprobantes). */
export const loadSellerComps = (supabase, { from, to }, ids = []) => {
  const list = [...ids].map(String).filter(Boolean).sort();
  return remember(`ventas-vinculo:vendedor:${from}:${to}:${list.join(",")}`, async () => {
    if (!supabase || !list.length) return [];
    const rows = await readPages(() => supabase.from("contabilium_comprobantes").select(COMP_COLS).in("vendedor", list).gte("fecha", from).lte("fecha", to).order("fecha", { ascending: false }).order("company").order("id"));
    return rows.filter((comp) => !String(comp.numero || "").endsWith("-00000000") && !/mercado\s*(libre|pago)/i.test(String(comp.origen || "")) && !/^ND/i.test(String(comp.tipo || "")));
  }, { ttlMs: 5 * 60 * 1000 });
};
