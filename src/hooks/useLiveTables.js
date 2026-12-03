import { useEffect, useRef } from "react";

// 03/12 (Felipe: «datos al momento»): cuando cambia algo en estas tablas (Supabase Realtime), la pantalla se vuelve a
// cargar sola. Se espera `delay` ms desde el primer cambio para juntar varios en una sola recarga (una venta de ML
// trae 3 o 4 avisos seguidos). Solo llegan los cambios de filas que la persona puede leer (RLS).
// `tables` = ["crm_alerts", …] o [{ table, event, filter }]. Sin conexión o sin Realtime no hace nada.
export function liveSpecs(tables = []) {
  return (tables || [])
    .map((entry) => (typeof entry === "string" ? { table: entry } : entry))
    .filter((entry) => entry && typeof entry.table === "string" && /^[a-z_][a-z0-9_]*$/.test(entry.table))
    .map((entry) => ({ event: entry.event || "*", schema: "public", table: entry.table, ...(entry.filter ? { filter: entry.filter } : {}) }));
}

/** Cuánto esperar antes de recargar: `delay` desde el último cambio, pero nunca antes de `minInterval` desde la última recarga. */
export function waitFor(lastFiredAt, now, { delay = 1500, minInterval = 0 } = {}) {
  return Math.max(delay, lastFiredAt ? lastFiredAt + minInterval - now : 0);
}

export function useLiveTables(supabase, tables, onChange, { delay = 1500, minInterval = 0, enabled = true, name = "" } = {}) {
  const callback = useRef(onChange);
  callback.current = onChange;
  const key = JSON.stringify(liveSpecs(tables));
  useEffect(() => {
    const specs = JSON.parse(key);
    if (!enabled || !specs.length || typeof supabase?.channel !== "function") return undefined;
    let timer = null;
    let lastFiredAt = 0;
    // Si ya hay una recarga en espera, no se corre (con avisos seguidos igual se recarga a los `delay` ms, no nunca).
    const fire = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        lastFiredAt = Date.now();
        try { callback.current?.(); } catch { /* la pantalla decide */ }
      }, waitFor(lastFiredAt, Date.now(), { delay, minInterval }));
    };
    let channel = supabase.channel(`live-${name || specs.map((spec) => spec.table).join("-")}-${Math.random().toString(36).slice(2, 8)}`);
    for (const spec of specs) channel = channel.on("postgres_changes", spec, fire);
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      try { supabase.removeChannel(channel); } catch { /* ya cerrado */ }
    };
  }, [supabase, key, delay, minInterval, enabled, name]);
}
