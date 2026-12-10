import { useEffect, useState } from "react";
import { AGENT_BY_ID } from "./agent-desk.mjs";
import { areaName, morningBrief } from "./mesa-chica.mjs";
import { arToday } from "./ar-date.mjs";

// Resumen de la mañana del CEO (5/12, filtro diario de la mesa chica): las 5 prioridades del día con responsable y lo
// que quedó sin resolver de antes. Arriba de la Mesa chica y como tarjeta del Inicio para administradores. Sin IA ni mail.
const colorOf = (area) => AGENT_BY_ID[area]?.color || "#6b7280";
const shortDay = (iso = "") => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

export const MESA_OPEN_KEY = "poliplast-open-mesa";

export function MesaMorningBrief({ brief, compact = false, onOpen }) {
  if (!brief) return null;
  const { prioridades, sinResolver, enEstudio, dia } = brief;
  const empty = !prioridades.length && !sinResolver.length;
  return (
    <div className="content-stack mesa-morning">
      {empty && <p className="agent-empty">Todavía no hay acta del CEO. Se arma sola a las 8:50 y te llega por mail.</p>}
      {prioridades.length > 0 && (
        <div>
          <h4>Las {prioridades.length} prioridades de hoy{dia ? ` (acta del ${shortDay(dia)})` : ""}</h4>
          <ol>{prioridades.map((row, index) => <li key={index}><strong style={{ color: colorOf(row.area) }}>{areaName(row.area)}</strong> · {row.titulo} — <em>{row.quien || "a definir"}</em></li>)}</ol>
        </div>
      )}
      {sinResolver.length > 0 && (
        <div>
          <h4>Sin resolver de antes ({sinResolver.length})</h4>
          <ul>{sinResolver.slice(0, compact ? 3 : 10).map((row) => <li key={row.id}>{areaName(row.agente)} · {row.titulo}{row.para_quien ? ` — ${row.para_quien}` : ""} <small className="muted">desde el {shortDay(row.datos?.promovido_dia || row.creado)}</small></li>)}</ul>
          {compact && sinResolver.length > 3 && <small className="muted">y {sinResolver.length - 3} más.</small>}
        </div>
      )}
      <small className="muted">{enEstudio === 1 ? "1 propuesta o pregunta en estudio" : `${enEstudio} propuestas y preguntas en estudio`} (el CEO las filtra cada noche).</small>
      {onOpen && <div><button type="button" className="secondary" onClick={onOpen}>Abrir la Mesa de agentes</button></div>}
    </div>
  );
}

// Lo que la Mesa y el Inicio leen: el último acta y los ítems de la mesa pendientes o en estudio.
export async function loadMesaBrief(supabase) {
  const [minutes, items] = await Promise.all([
    supabase.from("agent_minutes").select("dia,acta").order("dia", { ascending: false }).limit(1),
    supabase.from("agent_items").select("id,agente,tipo,estado,titulo,detalle,prioridad,para_quien,creado,datos,clave").in("estado", ["pendiente", "en_estudio"]).like("clave", "mesa:%").order("creado", { ascending: false }).limit(400),
  ]);
  if (minutes.error) throw minutes.error;
  return { minutes: minutes.data || [], items: items.error ? [] : items.data || [] };
}

// Tarjeta del Inicio (solo administradores): se carga sola, sin frenar la entrada.
export function MesaMorningCard({ supabase, onNavigate }) {
  const [brief, setBrief] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const { minutes, items } = await loadMesaBrief(supabase);
        if (alive) setBrief(morningBrief({ minutes, items, today: arToday(), visible: (area) => area !== "rrhh" }));
      } catch { if (alive) setFailed(true); }
    }, 1500);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase]);
  if (failed) return null;
  const open = () => {
    try { window.sessionStorage.setItem(MESA_OPEN_KEY, "1"); } catch { /* sin almacenamiento: abre Tareas igual */ }
    onNavigate?.("tasks");
  };
  return (
    <section className="panel" aria-label="Prioridades del CEO">
      <div className="panel-head"><div><span className="eyebrow">Mesa chica · resumen de la mañana</span><h2>Prioridades del CEO</h2></div></div>
      {brief ? <MesaMorningBrief brief={brief} compact onOpen={onNavigate ? open : null} /> : <p className="muted small">Cargando…</p>}
    </section>
  );
}
