import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { KPI_GROUPS, PRIVATE_GROUPS } from "./metricas.mjs";
import { loadMetricas } from "./metricas-data.js";
import { adminFetch } from "./admin-api.mjs";

// Academia → «Métricas del negocio» (7/12, Felipe: «todos tienen que ser expertos en métricas y en público objetivo»).
// Glosario corto de cada métrica (qué es, cómo se calcula, valor de hoy, dónde verla, qué hacer si baja) y el público
// objetivo por línea de negocio. Los valores salen de la foto diaria del servidor; RRHH muestra solo las definiciones.
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const GROUP_IDS = Object.keys(KPI_GROUPS);

export function AcademyMetrics({ supabase, isAdmin = false }) {
  const [state, setState] = useState({ status: "loading", metricas: null, publicos: null });
  const [group, setGroup] = useState("ventas");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    const result = await loadMetricas(supabase);
    setState({ status: "ready", ...result });
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function refresh() {
    setBusy(true); setNote("");
    try {
      const response = await adminFetch({ action: "mesa-chica", op: "metricas" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || json.ok === false) throw new Error(json.error || `El servidor respondió ${response.status}.`);
      await load();
      setNote("Listo: valores recalculados.");
    } catch (error) { setNote(`No se pudo actualizar: ${error.message}`); }
    setBusy(false);
  }

  const values = state.metricas?.values || {};
  const def = KPI_GROUPS[group];
  const lines = state.publicos?.lines || [];
  return (
    <div className="content-stack">
      <section className="panel commercial-knowledge">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Métricas del negocio</span>
            <h2>Qué medimos, cómo se calcula y cómo venimos hoy</h2>
            <p className="muted small">Regla de la casa: toda idea dice qué métrica mueve, su valor de hoy, el objetivo y cómo se mide. {state.metricas?.at ? `Valores calculados el ${new Date(state.metricas.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.` : state.status === "ready" ? "Todavía no hay valores calculados." : ""}</p>
          </div>
          {isAdmin && <button type="button" className="secondary" onClick={refresh} disabled={busy}><RefreshCw size={15} /> {busy ? "Calculando…" : "Actualizar valores"}</button>}
        </div>
        {note && <p className="muted small" role="status">{note}</p>}
        <div className="segmented academy-subtabs metrics-groups" role="tablist" aria-label="Área">
          {GROUP_IDS.map((id) => <button key={id} type="button" role="tab" aria-selected={group === id} className={group === id ? "selected" : ""} onClick={() => setGroup(id)}>{KPI_GROUPS[id].name}</button>)}
        </div>
        {PRIVATE_GROUPS.has(group) && <p className="muted small">Los valores de RRHH son privados: se ven en RRHH. Acá van solo las definiciones.</p>}
        <div className="knowledge-grid profiles metrics-grid">
          {def.kpis.map((kpi) => {
            const value = values[group]?.[kpi.id];
            const missing = !value || (value.valor == null && /^sin dato/.test(value.texto || ""));
            return (
              <article key={kpi.id}>
                <span>{kpi.nombre}</span>
                <p className={missing ? "metric-value is-missing" : "metric-value"}>{PRIVATE_GROUPS.has(group) ? "Ver en RRHH" : value?.texto || "sin dato todavía"}{value?.periodo ? <small> · {value.periodo}{value.fuente ? ` · ${value.fuente}` : ""}</small> : null}</p>
                <ul>
                  <li><strong>Qué es:</strong> {kpi.que}</li>
                  <li><strong>Cómo se calcula:</strong> {kpi.calculo}</li>
                  <li><strong>Dónde verla:</strong> {kpi.donde}</li>
                  <li><strong>Si baja:</strong> {kpi.siBaja}</li>
                </ul>
              </article>
            );
          })}
        </div>
      </section>
      <section className="panel commercial-knowledge">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Público objetivo</span>
            <h2>Quién nos compra en cada línea</h2>
            <p className="muted small">Sale de las ventas directas de 12 meses (Contabilium), las publicaciones y preguntas de Mercado Libre y los rubros de Prospección.</p>
          </div>
        </div>
        {!lines.length && <p className="muted">{state.status === "loading" ? "Cargando…" : "Todavía no se calculó."}</p>}
        <div className="knowledge-grid profiles metrics-grid">
          {lines.map((line) => (
            <article key={line.id}>
              <span>{line.name}</span>
              <p className="metric-value">{line.clientes ? `${line.clientes} clientes · ${usd(line.usd12m)} en 12 meses` : "Sin ventas directas identificadas"}</p>
              <ul>
                {line.clientes > 0 && <li><strong>Ticket y frecuencia:</strong> {usd(line.ticket)} por compra · {line.frecuencia} compras por año{line.concentracion10 != null ? ` · el 10 % que más compra hace el ${line.concentracion10} %` : ""}</li>}
                {line.zonas?.length > 0 && <li><strong>Zonas:</strong> {line.zonas.map((z) => `${z.name} (${z.n})`).join(", ")}</li>}
                {line.tamanos?.length > 0 && <li><strong>Tamaño:</strong> {line.tamanos.map((s) => `${s.name} ${s.n}`).join(" · ")}</li>}
                {line.empresas?.length > 0 && <li><strong>Factura:</strong> {line.empresas.map((e) => e.name).join(", ")}</li>}
                {line.ml?.publicaciones > 0 && <li><strong>Mercado Libre:</strong> {line.ml.publicaciones} publicaciones · {line.ml.preguntas90} preguntas en 90 días{line.ml.temas?.length ? ` (${line.ml.temas.map((t) => t.name).join(", ")})` : ""}</li>}
                {line.rubros?.length > 0 && <li><strong>Rubros a buscar:</strong> {line.rubros.join(", ")}</li>}
                {line.overlap && <li className="muted">{line.overlap}</li>}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
