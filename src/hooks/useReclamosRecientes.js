import { useEffect, useState } from "react";
import { everyVisible } from "../visible-interval.mjs";

// 02/12: casos sin revisar de «Pedidos con problemas» de los últimos 7 días (para la campanita). Solo si la persona ve
// Etiquetas → Reclamos (la base igual lo controla: puede_ver_reclamos). Cada 5 minutos.
export function useReclamosRecientes(supabase, enabled) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) { setRows([]); return undefined; }
    let alive = true;
    const load = async () => {
      try {
        const since = new Date(Date.now() - 7 * 86400000).toISOString();
        const { data, error } = await supabase.from("ml_reclamos")
          .select("claim_id,tipo,cuenta,motivo_cliente,categoria,lineas,preparo,fecha,estado")
          .gte("fecha", since).eq("estado", "nuevo").order("fecha", { ascending: false }).limit(60);
        if (alive && !error) setRows(data || []);
      } catch { /* sin tabla o sin permiso: sin avisos */ }
    };
    const timer = setTimeout(load, 3500);
    const stop = everyVisible(load, 5 * 60000);
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, [supabase, enabled]);
  return rows;
}
