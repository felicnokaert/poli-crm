import { useEffect, useMemo, useState } from "react";
import { readPages, remember } from "../read-pages.mjs";
import { salesBySeller, sellerIndex } from "../client-seller-index.mjs";

const EMPTY = { index: new Map(), names: {}, status: "off" };

// 7/12: vendedor de cada empresa (asignado en la ficha o quien más le facturó en 24 meses). Solo lee si se pide.
export function useClientSellers(supabase, clients = [], { enabled = true } = {}) {
  const on = Boolean(supabase?.from && enabled);
  const [inputs, setInputs] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    const desde = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10);
    remember("clientes:vendedores", async () => {
      const [sales, manual, names] = await Promise.all([
        readPages(() => supabase.from("contabilium_comprobantes").select("company,cliente_id,vendedor").gte("fecha", desde).or("tipo.like.FC*,tipo.eq.COT").order("id")),
        supabase.from("cliente_vendedores").select("cliente_key,vendedor"),
        supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle(),
      ]);
      const manualMap = new Map();
      for (const row of manual?.data || []) manualMap.set(row.cliente_key, [...(manualMap.get(row.cliente_key) || []), String(row.vendedor)]);
      return { sales: salesBySeller(sales || []), manual: manualMap, names: names?.data?.detail?.names || {} };
    }).then((value) => { if (alive) setInputs(value); }).catch(() => { if (alive) setInputs({ sales: new Map(), manual: new Map(), names: {}, error: true }); });
    return () => { alive = false; };
  }, [on, supabase]);
  return useMemo(() => {
    if (!on) return EMPTY;
    if (!inputs) return { ...EMPTY, status: "loading" };
    return { index: sellerIndex(clients, inputs), names: inputs.names, status: inputs.error ? "error" : "ready" };
  }, [on, inputs, clients]);
}
