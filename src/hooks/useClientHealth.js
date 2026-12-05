import { useEffect, useMemo, useState } from "react";
import { useComprobantes } from "../CustomerBasePanel.jsx";
import { loadHealthInputs } from "../client-health-data.js";
import { healthCounts, healthIndex } from "../client-health.mjs";
import { arToday } from "../ar-date.mjs";

const EMPTY = new Map();

// 05/12: Salud del cliente de toda la cartera que recibe (Empresas, ficha, Deudores, RADAR, Cola del día).
// `enabled` = solo lee cuando la pantalla lo necesita (no al arrancar la app).
export function useClientHealth(supabase, clients = [], { enabled = true } = {}) {
  const on = Boolean(supabase && enabled);
  const billing = useComprobantes(on ? supabase : null);
  const [inputs, setInputs] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    (async () => {
      try {
        const result = await loadHealthInputs(supabase);
        if (alive) setInputs(result);
      } catch {
        if (alive) setInputs({ saldoRows: [], pagadas: [], cuits: new Map(), bcraRows: [] });
      }
    })();
    return () => { alive = false; };
  }, [on, supabase]);
  const today = arToday();
  const ready = on && billing.status === "ready" && Boolean(inputs);
  const index = useMemo(() => (ready ? healthIndex({ clients, rows: billing.rows, ...inputs, today }) : EMPTY), [ready, clients, billing.rows, inputs, today]);
  const counts = useMemo(() => healthCounts(index), [index]);
  const status = !on ? "off" : billing.status === "error" ? "error" : ready ? "ready" : "loading";
  return useMemo(() => ({ status, index, counts }), [status, index, counts]);
}
