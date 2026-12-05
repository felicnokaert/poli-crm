import { useCallback, useEffect, useMemo, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { AGENT_BY_ID, isMissingTable } from "./agent-desk.mjs";
import { EN_ESTUDIO, MESA_AREAS, MESA_AREA_IDS, MESA_DEFAULTS, MESA_ORG, SKIP_TEXT, areaComms, areaName, dailyCostEstimate, morningBrief } from "./mesa-chica.mjs";
import { MesaMorningBrief } from "./MesaMorningCard.jsx";
import { arToday } from "./ar-date.mjs";
import { formatUsd } from "./poli.mjs";
import { adminFetch } from "./admin-api.mjs";

const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const colorOf = (area) => AGENT_BY_ID[area]?.color || "#6b7280";

async function callMesa(body) {
  const response = await adminFetch({ action: "mesa-chica", ...body });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.ok === false) throw new Error(json.error || `El servidor respondió ${response.status}.`);
  return json;
}

// Tareas → Automatizaciones → Mesa de agentes → «Mesa chica» (solo administradores). Lo que piensa cada área, el acta de
// la reunión de la noche y lo que aprendió cada agente. Los agentes SOLO proponen: nada se manda ni se cambia solo.
export function MesaChica({ supabase, visible }) {
  const [status, setStatus] = useState(null);
  const [actas, setActas] = useState([]);
  const [actaDay, setActaDay] = useState("");
  const [memory, setMemory] = useState([]);
  const [tables, setTables] = useState(supabase ? "loading" : "offline");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [budget, setBudget] = useState(String(MESA_DEFAULTS.dailyBudget));
  const [memArea, setMemArea] = useState("");
  const [items, setItems] = useState([]);
  const [asks, setAsks] = useState([]);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const next = await callMesa({ op: "status" });
      setStatus(next);
      setBudget(String(next.dailyBudget ?? MESA_DEFAULTS.dailyBudget));
    } catch (error) { setMessage(error.message); }
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [minutesRes, memoryRes, itemsRes, asksRes] = await Promise.all([
      supabase.from("agent_minutes").select("dia,acta,usd,error,creado").order("dia", { ascending: false }).limit(10),
      supabase.from("agent_memory").select("id,agente,hecho,fuente,confianza,origen,creado").eq("obsoleto", false).order("creado", { ascending: false }).limit(400),
      supabase.from("agent_items").select("id,agente,tipo,estado,titulo,detalle,prioridad,para_quien,creado,datos,clave").in("estado", ["pendiente", EN_ESTUDIO]).like("clave", "mesa:%").order("creado", { ascending: false }).limit(400),
      // 07/12: lo que le preguntaron a cada área (Poli, el CEO, Felipe) en 30 días, para «Cómo se comunican».
      supabase.from("agent_items").select("agente,tipo,estado,clave,datos").eq("tipo", "pregunta-poli").gte("creado", since).limit(600),
    ]);
    if (!itemsRes.error) setItems(itemsRes.data || []);
    if (!asksRes?.error) setAsks(asksRes?.data || []);
    const error = minutesRes.error || memoryRes.error;
    if (error) { setTables(isMissingTable(error) ? "missing" : "error"); if (!isMissingTable(error)) setMessage(error.message); return; }
    setActas(minutesRes.data || []);
    setActaDay((current) => current || minutesRes.data?.[0]?.dia || "");
    setMemory(memoryRes.data || []);
    setTables("ready");
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function save(patch) {
    setBusy("config");
    try { await callMesa({ op: "set", ...patch }); await load(); setMessage(patch.enabled === false ? "Mesa chica apagada." : "Guardado."); } catch (error) { setMessage(error.message); }
    setBusy("");
  }
  async function run(area) {
    setBusy(area);
    setMessage(area === "reunion" ? "La mesa está en reunión (hasta un minuto)…" : `${areaName(area)} está pensando con sus 10 especialistas (hasta un minuto)…`);
    try {
      const result = await callMesa({ op: "run", area });
      setMessage(result.skipped ? (result.text || SKIP_TEXT[result.skipped] || result.skipped)
        : area === "reunion" ? `Acta lista · ${result.propuestas} propuestas del día · ≈ ${formatUsd(result.usd)}${result.error ? ` (${result.error})` : ""}`
        : `${areaName(area)}: ${result.nuevas} propuestas nuevas${result.pregunta ? " y 1 pregunta" : ""}${result.respuestasPoli ? ` · contestó ${result.respuestasPoli} de Poli` : ""} · ≈ ${formatUsd(result.usd)}${result.error ? ` (${result.error})` : ""}`);
      await load();
    } catch (error) { setMessage(error.message); }
    setBusy("");
  }
  // Cualquiera que ve la Mesa puede pasar a pendientes algo que quedó en estudio (no espera al CEO).
  async function promote(row) {
    const today = arToday();
    let who = "a mano";
    try { who = (await supabase.auth.getUser())?.data?.user?.email || who; } catch { /* sin usuario: queda «a mano» */ }
    const datos = { ...(row.datos || {}), promovido_dia: today, promovido_por: who };
    setItems((rows) => rows.map((entry) => (entry.id === row.id ? { ...entry, estado: "pendiente", datos } : entry)));
    const { error } = await supabase.from("agent_items").update({ estado: "pendiente", datos }).eq("id", row.id).eq("estado", EN_ESTUDIO);
    if (error) { setMessage(error.message); load(); } else setMessage("Pasó a pendientes: ya está en «Propuestas y preguntas».");
  }
  async function forget(row) {
    setMemory((rows) => rows.filter((entry) => entry.id !== row.id));
    try { await callMesa({ op: "forget", id: row.id }); } catch (error) { setMessage(error.message); load(); }
  }

  const acta = actas.find((row) => row.dia === actaDay) || null;
  const brief = morningBrief({ minutes: actas, items, today: arToday(), visible });
  const studying = items.filter((row) => row.estado === EN_ESTUDIO && visible(row.agente));
  const areas = MESA_AREA_IDS.filter((id) => visible(id));
  const memRows = useMemo(() => memory.filter((row) => visible(row.agente) && (!memArea || row.agente === memArea)), [memory, memArea, visible]);
  const enabled = Boolean(status?.enabled);
  const comms = useMemo(() => areaComms({ asks, items, acta: actas[0] || null }), [asks, items, actas]);

  return (
    <div className="content-stack">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Siempre activa · cada área con 10 especialistas · solo propone</span>
            <h2>Mesa chica</h2>
            <p>Cada área mira sus números cada 2 horas (lunes a sábado de 8 a 20), consulta a sus 10 especialistas y deja hasta 3 propuestas en la mesa. A la noche el CEO · Gerente general dirige la reunión: elige las 5 prioridades de mañana, cada una con un responsable, y le hace una pregunta difícil a cada área. Nada se manda ni se cambia solo.</p>
          </div>
          <label className="agent-switch" title={enabled ? "Prendida: trabaja sola" : "Apagada: no gasta nada"}>
            <input type="checkbox" checked={enabled} disabled={!status || busy === "config"} onChange={(event) => save({ enabled: event.target.checked })} />
            <span>{enabled ? "Prendida" : "Apagada"}</span>
          </label>
        </div>
        {tables === "missing" && <div className="system-message">Falta aplicar la migración de la mesa chica (20261205_mesa_chica.sql): todavía no hay actas ni memoria.</div>}
        {tables === "offline" && <div className="system-message">Sin conexión con la base.</div>}
        {status && !status.hasKey && <div className="system-message">Falta la clave de Anthropic en el servidor: la mesa no puede pensar.</div>}
        {status?.paused && <div className="system-message">Lo automático está en pausa: la mesa no corre hasta reanudar.</div>}
        {message && <div className="system-message" role="status">{message}</div>}
        <div className="agent-totals">
          <span><strong>{formatUsd(status?.today || 0)}</strong> hoy</span>
          <span><strong>{formatUsd(status?.month || 0)}</strong> este mes</span>
          <span>≈ {formatUsd(dailyCostEstimate())} por día como máximo</span>
        </div>
        <form className="agent-question-row" onSubmit={(event) => { event.preventDefault(); save({ dailyBudget: Number(String(budget).replace(",", ".")) }); }}>
          <label>Tope por día (US$) <input value={budget} inputMode="decimal" onChange={(event) => setBudget(event.target.value)} aria-label="Tope de gasto por día en dólares" style={{ maxWidth: 90 }} /></label>
          <button type="submit" className="secondary" disabled={!status || busy === "config"}>Guardar tope</button>
          <button type="button" className="ghost" onClick={load}><RefreshCw size={15} /> Actualizar</button>
        </form>
      </section>

      <section className="panel" aria-label="Resumen de la mañana del CEO">
        <div className="panel-head"><div><span className="eyebrow">Resumen de la mañana · CEO · Gerente general</span><h3>Prioridades de hoy</h3></div></div>
        <MesaMorningBrief brief={brief} />
        <details className="mesa-study">
          <summary className="agent-link">En estudio ({studying.length})</summary>
          <p className="muted small">Lo que propusieron las áreas y todavía no le llega a nadie. Cada noche el CEO pasa a pendientes como mucho 5 propuestas y 3 preguntas; lo urgente (plata en riesgo hoy) pasa solo, hasta 2 por día. Si algo no puede esperar, pasalo a mano.</p>
          {!studying.length && <p className="agent-empty">Nada en estudio.</p>}
          <ul className="agent-answers">
            {studying.slice(0, 120).map((row) => (
              <li key={row.id} style={{ borderLeft: `3px solid ${colorOf(row.agente)}`, paddingLeft: 8 }}>
                <strong>{areaName(row.agente)} · {row.tipo === "pregunta" ? "pregunta" : row.prioridad}</strong>
                <span>{row.titulo}</span>
                <small>{when(row.creado)} <button type="button" className="agent-link" onClick={() => promote(row)}>Pasar a pendientes</button></small>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div><span className="eyebrow">Reunión de la noche · la dirige el CEO · Gerente general</span><h3>Acta del día</h3></div>
          <span className="agent-actions">
            {actas.length > 1 && (
              <select value={actaDay} onChange={(event) => setActaDay(event.target.value)} aria-label="Día del acta">
                {actas.map((row) => <option key={row.dia} value={row.dia}>{row.dia}</option>)}
              </select>
            )}
            <button type="button" className="secondary" disabled={Boolean(busy) || !status} onClick={() => run("reunion")}><Play size={15} /> {busy === "reunion" ? "Reunidos…" : "Reunir ahora"}</button>
          </span>
        </div>
        {!acta && <p className="agent-empty">{tables === "ready" ? "Todavía no hay acta. Se escribe sola a las 20:50 (lunes a sábado) o con «Reunir ahora»." : "Cuando la mesa esté activa, acá queda el acta de cada día."}</p>}
        {acta && <ActaView acta={acta} visible={visible} />}
      </section>

      <section className="panel" aria-label="Organigrama de la mesa">
        <div className="panel-head"><div><span className="eyebrow">Una empresa completa · cada área con 10 especialistas</span><h3>Organigrama de la mesa</h3></div></div>
        <MesaOrg visible={visible} />
      </section>

      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Lo último que pensó cada área</span><h3>Qué está pensando cada área</h3></div></div>
        <details className="mesa-study">
          <summary className="agent-link">Cómo se comunican</summary>
          <ul className="agent-sublist mesa-comms-help">
            <li><strong>Con Poli:</strong> lo que Poli (el asistente) no sabe contestar queda como pregunta para el área que sabe del tema; el área la contesta en su próxima vuelta y Poli usa esa respuesta y la memoria del área (marcadas «sin revisar»).</li>
            <li><strong>Con el CEO:</strong> cada área deja hasta 3 propuestas «en estudio»; a la noche el CEO elige 5 propuestas y 3 preguntas para la gente y le hace una pregunta difícil a cada área, que la contesta al día siguiente.</li>
            <li><strong>Entre áreas:</strong> en la reunión cada área apoya u objeta lo que propusieron las otras (el debate queda en el acta).</li>
            <li><strong>Con Felipe:</strong> las preguntas de Felipe van primero y su respuesta le llega como pendiente; las áreas le preguntan a Felipe solo lo que destraba algo.</li>
          </ul>
        </details>
        <div className="agent-grid">
          {areas.map((area) => <AreaCard key={area} area={area} info={status?.areas?.[area]} comms={comms[area]} busy={busy} canRun={Boolean(status)} onRun={() => run(area)} />)}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Conociéndola cada día más · cada hecho con su fuente</span>
            <h3>Memoria de los agentes</h3>
            <p>Lo que aprendieron de los datos y de lo que ustedes aprobaron, descartaron o respondieron. Si algo está mal, «Olvidar» lo marca como viejo y deja de usarse.</p>
          </div>
          <select value={memArea} onChange={(event) => setMemArea(event.target.value)} aria-label="Memoria de qué agente">
            <option value="">Todos los agentes</option>
            {areas.map((area) => <option key={area} value={area}>{areaName(area)}</option>)}
          </select>
        </div>
        {!memRows.length && <p className="agent-empty">{tables === "ready" ? "Todavía no aprendió nada." : "Cuando la mesa esté activa, acá queda lo que aprende."}</p>}
        <ul className="agent-answers">
          {memRows.slice(0, 120).map((row) => (
            <li key={row.id} style={{ borderLeft: `3px solid ${colorOf(row.agente)}`, paddingLeft: 8 }}>
              <strong>{areaName(row.agente)}</strong>
              <span>{row.hecho}</span>
              <small>Fuente: {row.fuente} · confianza {row.confianza} · {when(row.creado)} <button type="button" className="agent-link" onClick={() => forget(row)}>Olvidar</button></small>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ActaView({ acta, visible }) {
  const data = acta.acta || {};
  const own = (areas = []) => !areas.length || areas.some((area) => visible(area));
  return (
    <div className="content-stack">
      {data.resumen && <p className="agent-detail">{data.resumen}</p>}
      {(data.top5 || []).length > 0 && (
        <div>
          <h4>Top 5 para mañana (decide el CEO)</h4>
          <ol>{data.top5.filter((row) => visible(row.area)).map((row, index) => <li key={index}><strong style={{ color: colorOf(row.area) }}>{areaName(row.area)}</strong> · {row.titulo}{row.quien ? ` — ${row.quien}` : ""}</li>)}</ol>
        </div>
      )}
      {(data.preguntas || []).filter((row) => visible(row.area)).length > 0 && (
        <div>
          <h4>Lo que el CEO le pregunta a cada área</h4>
          <ul>{data.preguntas.filter((row) => visible(row.area)).map((row, index) => <li key={index}><strong style={{ color: colorOf(row.area) }}>{areaName(row.area)}</strong> · {row.pregunta}</li>)}</ul>
          <small className="muted">Cada área la contesta en su próxima vuelta.</small>
        </div>
      )}
      {(data.decisiones || []).length > 0 && (
        <div>
          <h4>Decisiones para Felipe</h4>
          <ul>{data.decisiones.filter((row) => own(row.areas)).map((row, index) => <li key={index}><strong>{row.titulo}</strong>{row.porque ? ` — ${row.porque}` : ""}</li>)}</ul>
        </div>
      )}
      {(data.conflictos || []).length > 0 && (
        <div>
          <h4>Dónde no coinciden las áreas</h4>
          <ul>{data.conflictos.filter((row) => own(row.areas)).map((row, index) => <li key={index}><strong>{row.tema}</strong> ({(row.areas || []).map(areaName).join(" y ")}){row.como ? ` → ${row.como}` : ""}</li>)}</ul>
        </div>
      )}
      <small className="muted">Escrita {when(acta.creado)} · ≈ {formatUsd(acta.usd)}{acta.error ? ` · ${acta.error}` : ""} · {(data.debate || []).length} áreas opinaron en la ronda.</small>
    </div>
  );
}

// 07/12 (Felipe: «una empresa completa»): el CEO arriba, las áreas abajo, cada una con sus 10 especialistas plegados.
function MesaOrg({ visible }) {
  const list = MESA_ORG.areas.filter((area) => visible(area));
  const people = (area) => (
    <details>
      <summary className="agent-link">{MESA_AREAS[area].length} especialistas</summary>
      <ul className="agent-sublist">{MESA_AREAS[area].map((row) => <li key={row.id}><small><strong>{row.name}</strong> — {row.focus}</small></li>)}</ul>
    </details>
  );
  return (
    <div className="mesa-org">
      <div className="mesa-org-ceo" style={{ borderTopColor: colorOf(MESA_ORG.ceo) }}>
        <strong>{areaName(MESA_ORG.ceo)}</strong>
        <small className="muted">Dirige la reunión de cada noche</small>
        {people(MESA_ORG.ceo)}
      </div>
      <div className="mesa-org-areas">
        {list.map((area) => (
          <div key={area} className="mesa-org-area" style={{ borderTopColor: colorOf(area) }}>
            <strong>{areaName(area)}</strong>
            {people(area)}
          </div>
        ))}
      </div>
    </div>
  );
}

function CommsLine({ comms }) {
  if (!comms) return <small className="agent-line muted">Todavía nadie le preguntó nada (30 días).</small>;
  const asked = [comms.felipe ? `Felipe ${comms.felipe}` : "", comms.ceo ? `el CEO ${comms.ceo}` : "", comms.poli ? `Poli ${comms.poli}` : ""].filter(Boolean).join(" · ");
  return (
    <small className="agent-line mesa-comms">
      {asked ? `Le preguntaron: ${asked} · contestó ${comms.contesto}` : "Nadie le preguntó (30 días)"}
      {comms.aFelipe ? ` · Le preguntó a Felipe: ${comms.aFelipe}` : ""}
      {comms.debateRespondio || comms.debateRecibio ? ` · Debate: respondió a ${comms.debateRespondio}, le objetaron ${comms.debateRecibio}` : ""}
    </small>
  );
}

function AreaCard({ area, info, comms, busy, canRun, onRun }) {
  const specialists = MESA_AREAS[area];
  const results = Object.fromEntries((info?.especialistas || []).map((row) => [row.id, row]));
  return (
    <article className="agent-card" style={{ borderTopColor: colorOf(area) }}>
      <div className="agent-card-head">
        <div>
          <strong>{areaName(area)}</strong>
          <small className="agent-line">{info?.at ? `Pensó ${when(info.at)} · ≈ ${formatUsd(info.usd)} · ${info.nuevas || 0} nuevas` : "Todavía no pensó."}</small>
        </div>
        <button type="button" className="secondary agent-btn" disabled={Boolean(busy) || !canRun} onClick={onRun}><Play size={14} /> {busy === area ? "Pensando…" : "Correr ahora"}</button>
      </div>
      <CommsLine comms={comms} />
      {info?.resumen && <p className="agent-watch">{info.resumen}</p>}
      {info?.error && <p className="agent-verdict">{info.error}</p>}
      <details>
        <summary className="agent-link">Sus 10 especialistas</summary>
        <ul className="agent-sublist">
          {specialists.map((specialist) => {
            const result = results[specialist.id];
            return (
              <li key={specialist.id}>
                <div>
                  <span className="agent-line"><strong>{specialist.name}</strong> — {specialist.focus}</span>
                  {result && !result.ok && <small>No contestó: {result.error}</small>}
                  {(result?.ideas || []).map((idea, index) => <small key={index} className="agent-line">• {idea.titulo}{idea.porque ? ` (${idea.porque})` : ""}</small>)}
                  {result?.ok && !result.ideas?.length && <small>Sin ideas nuevas en esta vuelta.</small>}
                </div>
              </li>
            );
          })}
        </ul>
      </details>
    </article>
  );
}
