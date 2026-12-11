import { useEffect, useState } from "react";
import { everyVisible } from "../visible-interval.mjs";

// Movimientos de Entregas de los últimos 3 días para la campanita (30/11). Si la persona no tiene rol de Entregas,
// la base no devuelve nada (RLS) y no pasa nada.
export function useEntregasEvents(supabase, enabled) {
  const [events, setEvents] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const since = new Date(Date.now() - 3 * 86400000).toISOString();
        const { data, error } = await supabase.from("entregas_eventos")
          .select("id,tipo,a_estado,datos,created_at,user_email,operador,pedido:entregas_pedidos(codigo,cliente,vendedor_email,created_by)")
          .gte("created_at", since).in("tipo", ["estado", "archivo", "comentario"]).order("created_at", { ascending: false }).limit(200);
        if (alive && !error) setEvents(data || []);
      } catch { /* sin Entregas: sin novedades */ }
    };
    const timer = setTimeout(load, 3000);
    const stop = everyVisible(load, 5 * 60000);
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, [supabase, enabled]);
  return events;
}
