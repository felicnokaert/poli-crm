import { useCallback, useEffect, useRef, useState } from "react";
import { arToday } from "../ar-date.mjs";
import { mergeContabiliumClients } from "../contabilium-clients.mjs";
import { clientesComprasStamp, loadClientesCompras } from "../contabilium-clients-data.js";

// 3/12 (Felipe): la cartera se alimenta sola de Contabilium. Al abrir la app (con el espacio ya bajado de la nube) y
// cada 30 minutos mira si clientes_compras cambió (la base la rearma cada hora con los comprobantes nuevos) o si
// cambió el día (los «6 / 12 meses / perdido» dependen de la fecha). Si hay algo, lee la tabla y suma/actualiza la
// cartera con mergeContabiliumClients (nunca borra ni pisa lo comercial). Lo deja anotado en data.contabiliumClientsSync.
// Si la tabla no existe todavía, no insiste.
const EVERY = 30 * 60 * 1000;

export function useContabiliumClientsSync(supabase, enabled, data, setData) {
  const dataRef = useRef(data);
  dataRef.current = data;
  const off = useRef(false);
  const busy = useRef(false);
  const [state, setState] = useState({ running: false, error: "" });

  const run = useCallback(async ({ force = false } = {}) => {
    if (!supabase?.from || busy.current || (off.current && !force)) return null;
    busy.current = true;
    setState({ running: true, error: "" });
    try {
      const stamp = await clientesComprasStamp(supabase);
      const today = arToday();
      const last = dataRef.current?.contabiliumClientsSync || {};
      if (!stamp) { setState({ running: false, error: "" }); return null; }
      if (!force && last.stamp === stamp && last.day === today) { setState({ running: false, error: "" }); return null; }
      const rows = await loadClientesCompras(supabase, { fresh: true });
      let result = null;
      setData((current) => {
        const merged = mergeContabiliumClients(current.clients || [], rows, { deletedIds: current.deletedRecordIds?.clients || [], today });
        result = { stamp, day: today, at: new Date().toISOString(), fichas: rows.length, added: merged.added, updated: merged.updated, linked: merged.linked };
        return { ...current, clients: merged.clients, contabiliumClientsSync: result };
      });
      setState({ running: false, error: "" });
      return result;
    } catch (error) {
      off.current = true;
      setState({ running: false, error: error?.message || String(error) });
      return null;
    } finally {
      busy.current = false;
    }
  }, [supabase, setData]);

  useEffect(() => {
    if (!enabled) return undefined;
    const first = setTimeout(() => run(), 4000);
    const timer = setInterval(() => run(), EVERY);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [enabled, run]);

  return { ...state, run };
}
