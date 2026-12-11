import { useEffect, useState } from "react";
import { PENDING_TABLE } from "../ml-question-rules.mjs";
import { useLiveTables } from "./useLiveTables.js";
import { everyVisible } from "../visible-interval.mjs";

// 04/12: preguntas de Mercado Libre sin responder para la campanita (solo a quien ve Mercado Libre → Preguntas).
// Cada 2 minutos y al instante cuando la tabla cambia (Realtime). Al responder una, deja de estar «pendiente» y su aviso
// se va solo. Sin la tabla (migración sin aplicar) o sin permiso: sin avisos.
export function useMlPendingQuestions(supabase, enabled) {
  const [state, setState] = useState({ rows: [], nickname: {} });
  const [tick, setTick] = useState(0);
  useLiveTables(supabase, [PENDING_TABLE], () => setTick((value) => value + 1), { delay: 2000, minInterval: 15000, enabled: Boolean(supabase && enabled), name: "ml-preguntas-campanita" });
  useEffect(() => {
    if (!supabase || !enabled) { setState({ rows: [], nickname: {} }); return undefined; }
    let alive = true;
    const load = async () => {
      try {
        const [pending, names] = await Promise.all([
          supabase.from(PENDING_TABLE).select("id,seller_id,item_id,question,asked_at,status").eq("status", "pendiente").order("asked_at", { ascending: false }).limit(100),
          supabase.rpc("ml_account_names"),
        ]);
        if (!alive || pending?.error) return;
        setState({ rows: pending?.data || [], nickname: Object.fromEntries((names?.data || []).map((row) => [String(row.seller_id), row.nickname])) });
      } catch { /* sin tabla o sin conexión: sin avisos */ }
    };
    const timer = setTimeout(load, tick ? 0 : 3000);
    const stop = everyVisible(load, 2 * 60000);
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, [supabase, enabled, tick]);
  return state;
}
