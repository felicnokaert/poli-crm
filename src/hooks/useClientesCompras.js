import { useCallback, useEffect, useRef, useState } from "react";
import { clientesComprasStamp, loadClientesCompras } from "../contabilium-clients-data.js";
import { everyVisible } from "../visible-interval.mjs";

// 3/12: clientes de Contabilium leídos EN VIVO de clientes_compras (tabla compartida, la rearma la base cada hora).
// No se copian al espacio de trabajo: Empresas muestra la unión (src/contabilium-clients.mjs contabiliumView).
// Se lee al abrir (con un respiro, para no competir con el arranque) y cada 30 min solo si la tabla cambió.
// Si la tabla todavía no existe (migración sin aplicar), queda vacío y no insiste.
const EVERY = 30 * 60 * 1000;

export function useClientesCompras(supabase, enabled) {
  const [state, setState] = useState({ rows: [], stamp: "", at: "", loading: false, error: "" });
  const stampRef = useRef("");
  const off = useRef(false);
  const busy = useRef(false);

  const refresh = useCallback(async ({ force = false } = {}) => {
    if (!supabase?.from || busy.current || (off.current && !force)) return;
    busy.current = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const stamp = await clientesComprasStamp(supabase);
      if (!force && stamp && stamp === stampRef.current) { setState((current) => ({ ...current, loading: false })); return; }
      const rows = stamp ? await loadClientesCompras(supabase, { fresh: true }) : [];
      stampRef.current = stamp;
      setState({ rows, stamp, at: new Date().toISOString(), loading: false, error: "" });
    } catch (error) {
      off.current = true;
      setState((current) => ({ ...current, loading: false, error: error?.message || String(error) }));
    } finally {
      busy.current = false;
    }
  }, [supabase]);

  useEffect(() => {
    if (!enabled) return undefined;
    const first = setTimeout(() => refresh(), 3000);
    const stop = everyVisible(() => refresh(), EVERY);
    return () => { clearTimeout(first); stop(); };
  }, [enabled, refresh]);

  return { ...state, refresh };
}
