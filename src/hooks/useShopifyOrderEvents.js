import { useEffect, useState } from "react";
import { everyVisible } from "../visible-interval.mjs";

// Cambios de estado de pedidos de Shopify para la campanita (02/12): los deja el servidor en crm_system_status
// key «shopify-order-events» (aviso de Shopify orders/updated o la actualización diaria). Sin datos del comprador.
export function useShopifyOrderEvents(supabase, enabled) {
  const [events, setEvents] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const { data, error } = await supabase.from("crm_system_status").select("detail").eq("key", "shopify-order-events").maybeSingle();
        if (alive && !error) setEvents(Array.isArray(data?.detail?.events) ? data.detail.events : []);
      } catch { /* sin lectura: sin novedades */ }
    };
    const timer = setTimeout(load, 3500);
    const stop = everyVisible(load, 5 * 60000);
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, [supabase, enabled]);
  return events;
}
