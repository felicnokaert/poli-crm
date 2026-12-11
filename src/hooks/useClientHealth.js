import { useEffect, useMemo, useState } from "react";
import { useComprobantes } from "../CustomerBasePanel.jsx";
import { loadHealthInputs } from "../client-health-data.js";
import { arToday } from "../ar-date.mjs";

const EMPTY = new Map();
const EMPTY_COUNTS = { verde: 0, amarillo: 0, rojo: 0, riesgo: 0, total: 0 };
// 11/12 (velocidad): el cálculo (client-health.mjs y lo que arrastra: métricas, proyección de caja, gastos…) se baja
// recién cuando una pantalla pide la salud, no en el arranque de la app.
const loadHealth = () => import("../client-health.mjs");

// 05/12: Salud del cliente de toda la cartera que recibe (Empresas, ficha, Deudores, RADAR, Cola del día).
// `enabled` = solo lee cuando la pantalla lo necesita (no al arrancar la app).
export function useClientHealth(supabase, clients = [], { enabled = true } = {}) {
  const on = Boolean(supabase && enabled);
  const billing = useComprobantes(on ? supabase : null);
  const [inputs, setInputs] = useState(null);
  const [calc, setCalc] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    loadHealth().then((mod) => { if (alive) setCalc(mod); }).catch(() => { /* sin cálculo: queda «cargando» */ });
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
  const ready = on && billing.status === "ready" && Boolean(inputs) && Boolean(calc);
  const index = useMemo(() => (ready ? calc.healthIndex({ clients, rows: billing.rows, ...inputs, today }) : EMPTY), [ready, calc, clients, billing.rows, inputs, today]);
  const counts = useMemo(() => (calc ? calc.healthCounts(index) : EMPTY_COUNTS), [calc, index]);
  const status = !on ? "off" : billing.status === "error" ? "error" : ready ? "ready" : "loading";
  return useMemo(() => ({ status, index, counts }), [status, index, counts]);
}
