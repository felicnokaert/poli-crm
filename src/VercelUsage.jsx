import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { BRAKE_PCT, dayText, MONTHLY_CPU_MS, usageSummary, VERCEL_USAGE_KEY, WARN_PCT } from "./vercel-usage.mjs";

// Configuración → Datos y conexiones → Conexiones (solo administradores). 9/12: el plan gratis de Vercel da 4 h de CPU
// por mes y al 100 % pausa la app. Lo que se ve acá es una ESTIMACIÓN de la app (src/vercel-usage.mjs); el número real
// está en vercel.com → Usage. Leer esta tarjeta no llama a Vercel: lee la fila directo de la base.
const routeName = (route) => {
  if (route.startsWith("cron:")) return `Automático: ${route.slice(5)}`;
  if (route.startsWith("action:")) return `Pantalla: ${route.slice(7)}`;
  return route;
};
const hours = (value) => value.toLocaleString("es-AR", { maximumFractionDigits: 2 });
const pct = (value) => `${Math.round(value)} %`;

export function VercelUsage({ supabase }) {
  const [state, setState] = useState({ status: "loading", detail: null });
  const [real, setReal] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    Promise.resolve(supabase.from("crm_system_status").select("detail").eq("key", VERCEL_USAGE_KEY).maybeSingle())
      .then(({ data, error }) => { if (!alive) return; if (error) throw error; setState({ status: "ready", detail: data?.detail || null }); })
      .catch(() => { if (alive) setState({ status: "error", detail: null }); });
    return () => { alive = false; };
  }, [supabase]);

  const calibrate = async (reset = false) => {
    setMessage("Guardando…");
    try {
      const response = await adminFetch({ action: "vercel-uso", op: "calibrar", pct: real, reset });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "No se pudo guardar."); return; }
      setState({ status: "ready", detail: body.detail });
      setReal("");
      setMessage(reset ? "Listo: volvió a la medición de la app sin ajustar." : "Listo: la estimación quedó ajustada a lo que dice Vercel.");
    } catch { setMessage("No se pudo guardar."); }
  };

  const summary = usageSummary(state.detail);
  const tone = summary.level === "freno" ? "bad" : summary.level === "aviso" ? "warn" : "ok";
  const bar = Math.min(100, summary.pct);
  return (
    <section className="panel vercel-usage">
      <div className="panel-head"><div><span className="eyebrow">Plan gratis: {MONTHLY_CPU_MS / 3600000} h de CPU por mes</span><h2>Consumo de Vercel este mes</h2>
        <p className="muted small">Al 100 % Vercel pausa la app. Es una <strong>estimación</strong> de la app (mide lo que usan las actualizaciones automáticas y las pantallas); el número real está en vercel.com → Usage → «Fluid Active CPU».</p></div></div>
      {state.status === "loading" && <p className="muted" role="status">Cargando…</p>}
      {state.status === "error" && <p className="muted">No se pudo leer el consumo.</p>}
      {state.status === "ready" && (<>
        <div className="vercel-usage-figure">
          <Gauge size={18} aria-hidden="true" />
          <strong className={`integration-state ${tone}`}>{hours(summary.hours)} h de 4 · {pct(summary.pct)}</strong>
          {summary.projectedPct != null && <span className="muted small">A este ritmo, el mes termina en {pct(summary.projectedPct)}</span>}
        </div>
        <div className="vercel-usage-bar" role="img" aria-label={`${pct(summary.pct)} del CPU del mes`}>
          <span className={tone} style={{ width: `${bar}%` }} />
          <i style={{ left: `${WARN_PCT}%` }} aria-hidden="true" /><i style={{ left: `${BRAKE_PCT}%` }} aria-hidden="true" />
        </div>
        {summary.level === "aviso" && <p className="automation-note is-warning">Pasó el {WARN_PCT} %. Al {BRAKE_PCT} % se frenan solos competencia y tendencias de ML, mesa chica, entrenamiento, examen y clips hasta el día 1.</p>}
        {summary.level === "freno" && <p className="automation-note is-warning">Frenado: competencia y tendencias de ML, mesa chica, entrenamiento, examen y clips no corren hasta el {dayText(summary.resumeAt)}. Contabilium, fichero, alertas, tiempo real, Gmail, aviso de deudas y Mercado Libre por cuenta siguen.</p>}
        {!state.detail && <p className="muted small">Todavía no hay mediciones de este mes: aparecen después de la próxima actualización automática.</p>}
        {summary.top.length > 0 && (
          <div className="table-scroll"><table className="sales-history-table">
            <caption className="muted small">Lo que más gasta este mes</caption>
            <thead><tr><th>Qué</th><th>Veces</th><th>CPU</th><th>Del total</th></tr></thead>
            <tbody>{summary.top.map((row) => (
              <tr key={row.route}><td>{routeName(row.route)}</td><td>{row.llamadas.toLocaleString("es-AR")}</td><td>{(row.cpu_ms / 60000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} min</td><td>{pct(row.share * 100)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="muted small">{summary.llamadas.toLocaleString("es-AR")} pedidos medidos · {hours(summary.wallHours)} h de reloj (incluye esperas a Contabilium o Mercado Libre, que no cuentan como CPU){summary.factor !== 1 ? ` · ajustada ×${summary.factor.toLocaleString("es-AR")} con lo que dijo Vercel${summary.calibrado?.at ? ` el ${new Date(summary.calibrado.at).toLocaleDateString("es-AR")}` : ""}` : ""}.</p>
        <details className="vercel-usage-calibrate">
          <summary>Ajustar con el número real de Vercel</summary>
          <p className="muted small">Mirá en vercel.com → Usage el % de «Fluid Active CPU» y escribilo: la app corrige su estimación (no cuenta el arranque de cada función ni el webhook de WhatsApp).</p>
          <div className="vercel-usage-form">
            <label>% que dice Vercel <input type="number" inputMode="decimal" min="1" max="200" value={real} onChange={(event) => setReal(event.target.value)} /></label>
            <button type="button" className="secondary" disabled={!real} onClick={() => calibrate(false)}>Ajustar</button>
            {summary.factor !== 1 && <button type="button" className="ghost" onClick={() => calibrate(true)}>Sacar el ajuste</button>}
          </div>
          {message && <p className="muted small" role="status">{message}</p>}
        </details>
      </>)}
    </section>
  );
}
