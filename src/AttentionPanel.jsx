import { useEffect, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { RefreshButton } from "./RefreshButton.jsx";
import { useLiveTables } from "./hooks/useLiveTables.js";
import { adminFetch } from "./admin-api.mjs";
import { useConfirm } from "./ConfirmDialog";
import { SEVERITY_LABEL, groupAlerts } from "./crm-alerts.mjs";

const DATA_SECTION_KEY = "poliplast-data-section";
const store = (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* sin almacenamiento: abre igual */ } };

// Lleva a la pantalla donde se arregla cada alerta (y la deja filtrada si corresponde).
function openAlert(link = {}, onNavigate) {
  if (!link.view) return;
  if (link.view === "mercadolibre" && (link.issue || link.tab)) store("poliplast-open-ml", link.issue || `tab:${link.tab}`);
  if (link.view === "shopify") store("poliplast-open-shopify", link.tab && link.tab !== "productos" ? `tab:${link.tab}` : link.issue || "tab:productos");
  if (link.view === "facturacion" && link.tab) store("poliplast-open-facturacion", link.tab);
  if (link.view === "productos" && link.filter) store("poliplast-open-productos", link.filter);
  if (link.view === "settings" && link.section) store(DATA_SECTION_KEY, link.section);
  // 05/12: pedido trabado de Entregas → abre el pedido (Entregas lee la dirección al abrir).
  if (link.view === "entregas" && link.codigo) { try { window.history.replaceState(null, "", `#/p/${encodeURIComponent(link.codigo)}`); } catch { /* sin historial */ } }
  onNavigate?.(link.view);
}

// "Qué atender hoy" (24/10): lo que dejó el servidor en crm_alerts, ordenado por gravedad y con los días que lleva cada una.
// 02/12 (Felipe: «es de tareas y personal, no lo quiero en otros lados»): solo en Inicio; «Ver todas» lo despliega ahí mismo.
export function AttentionPanel({ supabase, session, isAdmin, onNavigate, compact = false }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [all, setAll] = useState(false);
  const confirm = useConfirm();

  async function load() {
    if (!supabase?.from) return;
    const { data, error } = await supabase.from("crm_alerts").select("*").is("resolved_at", null);
    setRows(error ? [] : data || []);
    if (error) setMessage("Todavía no está la tabla de alertas.");
  }
  useEffect(() => { load(); }, [supabase]);
  // 03/12: alerta nueva o resuelta → la lista se actualiza sola (Supabase Realtime).
  useLiveTables(supabase, ["crm_alerts"], load, { delay: 2000, name: compact ? "alerts-home" : "alerts" });

  async function refresh() {
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "alerts" }, session?.access_token);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Error ${response.status}`);
      setMessage(`Alertas al día: ${body.active} activas, ${body.resolved} resueltas.`);
      await load();
    } catch (error) { setMessage(error.message || "No se pudo actualizar."); }
    setBusy(false);
  }

  // Escribe en Trello (no en Mercado Libre ni Shopify), por eso pide confirmación.
  async function sendPlan() {
    const ok = await confirm({ title: "Crear el plan del día en Trello", message: "Se crea la tarjeta \"Plan del día\" en la lista Prioridad semanal con las alertas más importantes de hoy (máximo 5). Si ya había una de hoy, se crea otra. ¿Seguro?", confirmLabel: "Crear en Trello" });
    if (!ok) return;
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "trello-plan" }, session?.access_token);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Error ${response.status}`);
      setMessage(body.skipped ? `No se creó: ${body.skipped}.` : `Plan creado en Trello con ${body.items} ítems${body.url ? `: ${body.url}` : ""}.`);
    } catch (error) { setMessage(error.message || "No se pudo crear el plan."); }
    setBusy(false);
  }

  if (rows === null) return null;
  const groups = groupAlerts(rows);
  if (!groups.total && !isAdmin && compact) return null;
  const short = compact && !all;
  const shown = short ? ["alta", "media"] : ["alta", "media", "baja"];
  const takenAt = rows.map((row) => row.last_seen).filter(Boolean).sort().at(-1);
  return (
    <section className="panel attention-panel" aria-label="Qué atender hoy">
      <div className="panel-head">
        <div><h2>Qué atender hoy</h2></div>
        <div className="attention-actions">
          <RefreshButton onClick={isAdmin ? refresh : null} busy={busy} at={takenAt} />
          {isAdmin && !short && <button type="button" className="ghost" disabled={busy} onClick={sendPlan}>Crear plan en Trello</button>}
        </div>
      </div>
      {message && <p className="muted small">{message}</p>}
      {!groups.accion && <p className="muted small"><CircleCheck size={14} /> Nada urgente por ahora.{isAdmin ? " Si recién se publicó, tocá Actualizar." : ""}</p>}
      {shown.map((severity) => groups[severity].length > 0 && (
        <div key={severity} className={`attention-group attention-${severity}`}>
          <h3>{SEVERITY_LABEL[severity]} ({groups[severity].length})</h3>
          <ul className="ml-alerts">
            {groups[severity].slice(0, short ? 5 : 30).map((alert) => (
              <li key={`${alert.type}|${alert.entity_id}`} className={severity === "alta" ? "is-urgent" : ""}>
                <TriangleAlert size={16} aria-hidden="true" />
                <span><strong>{alert.title}</strong>{alert.days >= 1 && <small className="muted"> · hace {alert.days} {alert.days === 1 ? "día" : "días"}</small>}{alert.detail ? <small className="muted"> · {alert.detail}</small> : null}</span>
                {alert.link?.view && <button type="button" className="secondary" onClick={() => openAlert(alert.link, onNavigate)}>Ver</button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!short && groups.datos.length > 0 && (
        <details className="attention-group attention-datos">
          <summary><h3>Para ordenar cuando haya tiempo ({groups.datos.length})</h3></summary>
          <p className="muted small">Datos que no coinciden o están incompletos (precios, publicaciones, tipo de cambio). No son tareas del día.</p>
          <ul className="ml-alerts">
            {groups.datos.slice(0, 40).map((alert) => (
              <li key={`${alert.type}|${alert.entity_id}`}>
                <TriangleAlert size={16} aria-hidden="true" />
                <span><strong>{alert.title}</strong>{alert.detail ? <small className="muted"> · {alert.detail}</small> : null}</span>
                {alert.link?.view && <button type="button" className="secondary" onClick={() => openAlert(alert.link, onNavigate)}>Ver</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {short && (groups.baja.length > 0 || groups.datos.length > 0 || groups.alta.length > 5 || groups.media.length > 5) && <button type="button" className="link-button small" onClick={() => setAll(true)}>Ver todas ({groups.total}{groups.datos.length ? `, ${groups.datos.length} de datos` : ""})</button>}
    </section>
  );
}
