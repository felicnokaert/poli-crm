import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Lightbulb, MessageCircleQuestion, Play, Plus, X } from "lucide-react";
import { DESK_AGENTS, AGENT_BY_ID, RRHH_OWNER, agentSummary, arenaHistory, canSeeAgent, dailyQuestions, groupTitle, isMissingTable } from "./agent-desk.mjs";
import { fichaText, formatUsd } from "./poli.mjs";
import { CHECK_LABELS } from "./close-checks.mjs";
import { arToday } from "./ar-date.mjs";
import { adminFetch } from "./admin-api.mjs";
import { MesaChica } from "./MesaChica.jsx";
import { addIdeaToAutomations, approvedIdeas } from "./mesa-ideas.mjs";
import { ARCHIVED_BY, EN_ESTUDIO } from "./mesa-chica.mjs";
import { BANK_PER_DAY, KINDS, STATES, areaOptions, forYouToday, restList, stateOf } from "./mesa-hoy.mjs";

const SKIP_KEY = "poliplast-agent-skip";
function readSkips(today) {
  try { const saved = JSON.parse(localStorage.getItem(SKIP_KEY) || "{}"); return saved.day === today ? saved.ids || [] : []; } catch { return []; }
}
function writeSkips(today, ids) {
  try { localStorage.setItem(SKIP_KEY, JSON.stringify({ day: today, ids })); } catch { /* sin almacenamiento */ }
}
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" }) : "");
const colorOf = (id) => AGENT_BY_ID[id]?.color || "#6b7280";
const nameOf = (id) => AGENT_BY_ID[id]?.name || id;

// Partes de «Todo lo demás» (una sola barra, «Vista de la mesa»).
const MORE_TABS = [
  { id: "lista", label: "Todo lo que proponen" },
  { id: "acta", label: "Acta del CEO" },
  { id: "agentes", label: "Los agentes" },
  { id: "poli", label: "Consultas a Poli" },
  { id: "ajustes", label: "Ajustes" },
];
const LIST_PAGE = 40;

// Tareas → Automatizaciones → Mesa de agentes (solo administradores). 6/12 (Felipe: «lo unificaría todo, es larguísimo;
// que me pregunten solo lo necesario»): UNA sola vista. Arriba «Para vos hoy» (como mucho 5: preguntas que solo Felipe
// puede contestar y decisiones que piden su OK, con como mucho 3 preguntas, ordenadas por impacto). Todo lo demás
// (en estudio, ideas, controles del Tesorero, historial, acta, agentes, consultas a Poli y ajustes) queda plegado abajo.
// automations/onAutomationsChange = la matriz de Automatizaciones: las ideas aprobadas se suman desde acá.
export function AgentDesk({ supabase, automations = null, onAutomationsChange = null }) {
  const today = arToday();
  const [items, setItems] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [email, setEmail] = useState("");
  const [state, setState] = useState(supabase ? "loading" : "offline");
  const [message, setMessage] = useState("");
  const [skips, setSkips] = useState(() => readSkips(today));
  const [openAgent, setOpenAgent] = useState("");
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ area: "", kind: "", state: "", text: "" });
  // Desde el Inicio («Prioridades del CEO») se abre directo el acta.
  const [more, setMore] = useState(() => {
    try {
      if (window.sessionStorage.getItem("poliplast-open-mesa") !== "1") return "";
      window.sessionStorage.removeItem("poliplast-open-mesa");
      return "acta";
    } catch { return ""; }
  });

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    setEmail(String(session?.session?.user?.email || "").toLowerCase());
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [itemsRes, profilesRes] = await Promise.all([
      supabase.from("agent_items").select("*").or(`estado.eq.pendiente,estado.eq.${EN_ESTUDIO},creado.gte.${since},tipo.eq.pregunta`).order("creado", { ascending: false }).limit(900),
      supabase.from("agent_profiles").select("*"),
    ]);
    const error = itemsRes.error || profilesRes.error;
    if (error) { setState(isMissingTable(error) ? "missing" : "error"); setMessage(isMissingTable(error) ? "" : error.message); return; }
    setItems(itemsRes.data || []);
    setProfiles(Object.fromEntries((profilesRes.data || []).map((row) => [row.agente, row])));
    setState("ready");
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const rrhhReaders = useMemo(() => profiles.rrhh?.lectores || [], [profiles]);
  const visible = useCallback((id) => canSeeAgent(id, email, rrhhReaders), [email, rrhhReaders]);
  const answered = useMemo(() => new Set(items.filter((item) => item.tipo === "pregunta" && item.estado === "respondido" && String(item.clave || "").startsWith("banco:")).map((item) => item.clave.slice(6))), [items]);
  const answeredToday = items.filter((item) => item.tipo === "pregunta" && item.estado === "respondido" && String(item.clave || "").startsWith("banco:") && String(item.resuelto_at || "").slice(0, 10) === today).length;
  const showBank = state === "ready" || state === "missing" || state === "offline";
  const bank = showBank && answeredToday < BANK_PER_DAY ? dailyQuestions({ today, answered, answeredToday: 0, skipped: skips, perDay: 3, visible }) : [];
  const forYou = forYouToday({ items, bank, today, visible });
  const topIds = forYou.top.map((entry) => entry.item?.id).filter(Boolean);
  const studyCount = items.filter((item) => visible(item.agente) && ["propuesta", "pregunta"].includes(item.tipo) && item.estado === EN_ESTUDIO).length;
  const moreSummary = [
    forYou.waiting.length ? `${forYou.waiting.length} más esperando` : "",
    studyCount ? `${studyCount} en estudio` : "",
    forYou.controls ? `${forYou.controls} controles` : "",
    "acta del CEO, agentes y ajustes",
  ].filter(Boolean).join(" · ");
  const canWrite = state === "ready";

  async function resolve(rows, estado, extra = {}) {
    if (!canWrite || !rows.length) return;
    const ids = rows.map((row) => row.id);
    const at = new Date().toISOString();
    setItems((current) => current.map((item) => (ids.includes(item.id) ? { ...item, estado, resuelto_por: extra.resuelto_por || email, resuelto_at: at, ...(extra.respuesta ? { respuesta: extra.respuesta } : {}), ...(extra.datos ? { datos: { ...(item.datos || {}), ...extra.datos } } : {}) } : item)));
    const patch = { estado, resuelto_por: extra.resuelto_por || email, resuelto_at: at, ...(extra.respuesta ? { respuesta: extra.respuesta } : {}) };
    let error = null;
    if (extra.datos) {
      for (const row of rows) {
        const result = await supabase.from("agent_items").update({ ...patch, datos: { ...(row.datos || {}), ...extra.datos } }).eq("id", row.id);
        error = error || result.error;
      }
    } else error = (await supabase.from("agent_items").update(patch).in("id", ids)).error;
    if (error) { setMessage(`No se guardó: ${error.message}`); load(); }
  }
  async function answer(entry, text) {
    const respuesta = String(text || "").trim();
    if (!respuesta || !canWrite) return false;
    const at = new Date().toISOString();
    const question = entry.bank;
    const { error } = question
      ? await supabase.from("agent_items").upsert({ agente: question.agent, tipo: "pregunta", clave: `banco:${question.id}`, titulo: question.text, para_quien: "Felipe", estado: "respondido", respuesta, resuelto_por: email, resuelto_at: at }, { onConflict: "clave" })
      : await supabase.from("agent_items").update({ estado: "respondido", respuesta, resuelto_por: email, resuelto_at: at }).eq("id", entry.item.id);
    if (error) { setMessage(`No se guardó: ${error.message}`); return false; }
    setMessage(`Guardado: ${nameOf(entry.agent)} lo suma a lo que sabe y no te lo vuelve a preguntar.`);
    load();
    return true;
  }
  function skip(entry) {
    if (!entry.bank) return;
    const next = [...skips, entry.bank.id];
    setSkips(next);
    writeSkips(today, next);
  }
  async function promote(row) {
    if (!canWrite) return;
    const datos = { ...(row.datos || {}), promovido_dia: today, promovido_por: email || "a mano" };
    setItems((rows) => rows.map((entry) => (entry.id === row.id ? { ...entry, estado: "pendiente", datos } : entry)));
    const { error } = await supabase.from("agent_items").update({ estado: "pendiente", datos }).eq("id", row.id).eq("estado", EN_ESTUDIO);
    if (error) { setMessage(error.message); load(); } else setMessage("Pasó a esperando tu respuesta.");
  }
  async function saveProfile(agentId, patch) {
    if (!canWrite) return;
    const current = profiles[agentId] || { agente: agentId, ficha: {}, activo: true };
    const next = { ...current, ...patch, updated_at: new Date().toISOString(), updated_by: email };
    setProfiles((all) => ({ ...all, [agentId]: next }));
    const { error } = await supabase.from("agent_profiles").upsert({ agente: agentId, ...patch, updated_at: next.updated_at, updated_by: email }, { onConflict: "agente" });
    if (error) { setMessage(`No se guardó: ${error.message}`); load(); }
  }
  async function runTesorero() {
    setBusy(true); setMessage("El Tesorero está revisando los comprobantes…");
    try {
      const { data } = await supabase.auth.getSession();
      const response = await adminFetch({ action: "agents", op: "run-tesorero" }, data?.session?.access_token || "");
      const json = await response.json().catch(() => ({}));
      if (!response.ok || json.ok === false) throw new Error(json.error || `El servidor respondió ${response.status}.`);
      setMessage(json.skipped || `Listo: revisó ${json.reviewed} comprobantes · ${json.nuevos} avisos nuevos · ${json.resueltos} ya corregidos. ${json.verdict}`);
      load();
    } catch (error) { setMessage(error.message); }
    setBusy(false);
  }
  const closeRepeated = () => Promise.all(forYou.repeated.filter((row) => row.match).map(({ item, match }) => resolve([item], "respondido", { respuesta: match.respuesta, resuelto_por: "mesa (ya la habías contestado)" })));
  const archiveStale = () => resolve(forYou.stale, "resuelto", { resuelto_por: ARCHIVED_BY, datos: { archivada: true } });
  const openList = (patch) => { setFilters((all) => ({ ...all, ...patch })); setMore("lista"); };

  return (
    <div className="content-stack agent-desk">
      <section className="panel mesa-hoy" aria-label="Para vos hoy">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Mesa de agentes · los agentes trabajan solos</span>
            <h2>Para vos hoy</h2>
          </div>
          <span className="mesa-hoy-count" aria-live="polite"><strong>{forYou.top.length}</strong> para vos hoy</span>
        </div>
        <ul className="mesa-rules">
          <li><strong>Sí</strong> = estás de acuerdo: lo hace la persona que figura. <strong>No</strong> = se descarta y el agente aprende a no proponerlo.</li>
          <li><strong>Contestar</strong> = le enseñás algo que solo vos sabés; no te lo vuelve a preguntar.</li>
          <li>Si no contestás, <strong>no pasa nada</strong>: nada se ejecuta solo y a los 7 días se archiva.</li>
        </ul>
        {state === "missing" && <div className="system-message">Falta aplicar la migración de la mesa (20261203_mesa_agentes.sql): se ven los agentes y las preguntas, pero todavía no se guarda nada.</div>}
        {state === "offline" && <div className="system-message">Sin conexión con la base: se ven los agentes y las preguntas, sin guardar.</div>}
        {state === "error" && <div className="system-message">No se pudo leer la mesa: {message}</div>}
        {message && state === "ready" && <div className="system-message" role="status">{message}</div>}
        {forYou.top.length > 0 ? (
          <ol className="mesa-hoy-list">
            {forYou.top.map((entry) => (
              <ForYouRow key={entry.key} entry={entry} canWrite={canWrite}
                onYes={() => resolve([entry.item], entry.kind === "respuesta" ? "resuelto" : "aprobado")}
                onNo={() => resolve([entry.item], "descartado")}
                onAnswer={(text) => answer(entry, text)}
                onSkip={entry.bank ? () => skip(entry) : null} />
            ))}
          </ol>
        ) : (
          <p className="agent-empty">{state === "loading" ? "Cargando…" : "Nada para vos hoy. Los agentes siguen trabajando solos; si algo necesita tu OK, aparece acá."}</p>
        )}
        {(forYou.repeated.length > 0 || forYou.stale.length > 0 || forYou.controls > 0) && (
          <ul className="mesa-hoy-notes">
            {forYou.repeated.length > 0 && (
              <li>{forYou.repeated.length === 1 ? "1 pregunta se parece" : `${forYou.repeated.length} preguntas se parecen`} a otra que ya contestaste: no te la muestro.
                {canWrite && forYou.repeated.some((row) => row.match) && <button type="button" className="agent-link" onClick={closeRepeated}>Cerrarlas con tu respuesta anterior</button>}</li>
            )}
            {forYou.stale.length > 0 && (
              <li>{forYou.stale.length === 1 ? "1 cosa espera" : `${forYou.stale.length} cosas esperan`} hace más de 7 días: se archivan solas esta noche (no se hace nada).
                {canWrite && <button type="button" className="agent-link" onClick={archiveStale}>Archivar ahora</button>}</li>
            )}
            {forYou.controls > 0 && (
              <li>{forYou.controls} {forYou.controls === 1 ? "comprobante" : "comprobantes"} para corregir en Contabilium (Tesorero): los resuelve Administración, no necesitan tu OK.
                <button type="button" className="agent-link" onClick={() => openList({ kind: "control", state: "", area: "" })}>Ver</button></li>
            )}
          </ul>
        )}
      </section>

      {onAutomationsChange && <IdeasToMatrix items={items.filter((item) => visible(item.agente))} automations={automations || {}} onChange={onAutomationsChange} />}

      <section className="panel mesa-more">
        <button type="button" className="mesa-more-toggle" aria-expanded={Boolean(more)} onClick={() => setMore(more ? "" : "lista")}>
          {more ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          <span><strong>Todo lo demás</strong><small>{moreSummary}</small></span>
        </button>
        {more && (
          <div className="content-stack mesa-more-body">
            <div className="segmented" role="tablist" aria-label="Vista de la mesa">
              {MORE_TABS.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={more === tab.id} className={more === tab.id ? "selected" : ""} onClick={() => setMore(tab.id)}>{tab.label}</button>)}
            </div>
            {more === "lista" && (
              <RestList items={items} exclude={topIds} filters={filters} onFilters={(patch) => setFilters((all) => ({ ...all, ...patch }))} visible={visible} today={today} canWrite={canWrite}
                onResolve={resolve} onPromote={promote} onAnswer={(item, text) => answer({ item, agent: item.agente }, text)} />
            )}
            {more === "acta" && <MesaChica supabase={supabase} visible={visible} part="acta" />}
            {more === "agentes" && (
              <>
                <section className="panel" aria-label="Fichas de los agentes">
                  <div className="panel-head"><div><span className="eyebrow">Lo que sabe cada agente</span><h3>Fichas de los agentes</h3><p>Prendelo o apagalo, y en «Ver ficha» anotá lo que tiene que saber: así te pregunta menos.</p></div></div>
                  <div className="agent-grid agent-fichas">
                  {DESK_AGENTS.filter((agent) => visible(agent.id)).map((agent) => (
                    <AgentCard key={agent.id} agent={agent} profile={profiles[agent.id]} summary={agentSummary(agent.id, items, { today })}
                      open={openAgent === agent.id} onOpen={() => setOpenAgent(openAgent === agent.id ? "" : agent.id)}
                      onFilter={() => openList({ area: agent.id, kind: "", state: "" })} canWrite={canWrite} canEditReaders={agent.id === "rrhh" && email === RRHH_OWNER}
                      onSave={(patch) => saveProfile(agent.id, patch)} />
                  ))}
                  </div>
                </section>
                <MesaChica supabase={supabase} visible={visible} part="areas" />
              </>
            )}
            {more === "poli" && <ArenaHistory items={items.filter((item) => visible(item.agente))} ready={state === "ready"} />}
            {more === "ajustes" && (
              <>
                {canWrite && (
                  <section className="panel">
                    <div className="panel-head">
                      <div><span className="eyebrow">Administración y finanzas · cada mañana solo</span><h3>Control de cierre del Tesorero</h3><p>Revisa los comprobantes de Contabilium del mes y deja lo que hay que corregir para Administración.</p></div>
                      <button type="button" className="secondary" disabled={busy} onClick={runTesorero}><Play size={15} /> {busy ? "Revisando…" : "Correr el Tesorero ahora"}</button>
                    </div>
                  </section>
                )}
                <MesaChica supabase={supabase} visible={visible} part="ajustes" />
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

// Un renglón de «Para vos hoy»: quién, qué (1-2 renglones) y un botón claro.
function ForYouRow({ entry, canWrite, onYes, onNo, onAnswer, onSkip }) {
  const [answering, setAnswering] = useState(false);
  const [text, setText] = useState("");
  const [expanded, setExpanded] = useState(false);
  const color = colorOf(entry.agent);
  const full = entry.item?.detalle || entry.detail || "";
  const long = full.length > (entry.detail || "").length;
  return (
    <li className={`mesa-hoy-item kind-${entry.kind}${entry.urgent ? " urgent" : ""}`} style={{ borderLeftColor: color }}>
      <div className="mesa-hoy-text">
      <div className="mesa-hoy-meta">
        <span className="agent-who" style={{ "--agent-color": color }}>{nameOf(entry.agent)}</span>
        <span className="mesa-kind">{entry.urgent ? "Urgente" : KINDS[entry.kind]}</span>
      </div>
      <p className="mesa-hoy-title" title={entry.title}>{entry.title}</p>
      {entry.detail && <p className={`mesa-hoy-detail${expanded ? " open" : ""}`}>{expanded ? full : entry.detail}</p>}
      {long && <button type="button" className="agent-link mesa-more-link" onClick={() => setExpanded(!expanded)}>{expanded ? "Ver menos" : "Ver más"}</button>}
      </div>
      {entry.kind === "pregunta" ? (
        answering ? (
          <form className="agent-question-row mesa-hoy-form" onSubmit={async (event) => { event.preventDefault(); if (await onAnswer(text)) { setText(""); setAnswering(false); } }}>
            <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Tu respuesta…" aria-label={`Respuesta: ${entry.title}`} disabled={!canWrite} autoFocus />
            <button type="submit" className="primary" disabled={!canWrite || !text.trim()}>Guardar</button>
            <button type="button" className="ghost" onClick={() => setAnswering(false)}>Cancelar</button>
          </form>
        ) : (
          <div className="mesa-hoy-actions">
            <button type="button" className="primary" onClick={() => setAnswering(true)}><MessageCircleQuestion size={15} /> Contestar</button>
            {onSkip && <button type="button" className="ghost" onClick={onSkip}>Ahora no</button>}
          </div>
        )
      ) : entry.kind === "respuesta" ? (
        <div className="mesa-hoy-actions"><button type="button" className="primary" disabled={!canWrite} onClick={onYes}><Check size={15} /> Leída</button></div>
      ) : (
        <div className="mesa-hoy-actions">
          <button type="button" className="primary" disabled={!canWrite} onClick={onYes} aria-label={`Sí: ${entry.title}`}><Check size={15} /> Sí</button>
          <button type="button" className="secondary" disabled={!canWrite} onClick={onNo} aria-label={`No: ${entry.title}`}><X size={15} /> No</button>
        </div>
      )}
    </li>
  );
}

// «Todo lo que proponen»: una sola lista con filtros (área, tipo, estado y texto). Los controles del Tesorero van
// agrupados por tema. Lo en estudio se puede pasar a «esperando» a mano.
function RestList({ items, exclude, filters, onFilters, visible, today, canWrite, onResolve, onPromote, onAnswer }) {
  const [shown, setShown] = useState(LIST_PAGE);
  const [open, setOpen] = useState({});
  const list = restList(items, { exclude, ...filters, visible, today });
  const areas = areaOptions(items, visible);
  const groups = list.groups.slice(0, shown);
  return (
    <section className="panel" aria-label="Todo lo que proponen">
      <div className="mesa-filters">
        <select value={filters.area} onChange={(event) => onFilters({ area: event.target.value })} aria-label="Filtrar por área">
          <option value="">Todas las áreas</option>
          {areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
        </select>
        <select value={filters.kind} onChange={(event) => onFilters({ kind: event.target.value })} aria-label="Filtrar por tipo">
          <option value="">Todos los tipos</option>
          {Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select value={filters.state} onChange={(event) => onFilters({ state: event.target.value })} aria-label="Filtrar por estado">
          <option value="">Esperando y en estudio</option>
          {Object.entries(STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <input value={filters.text} onChange={(event) => onFilters({ text: event.target.value })} placeholder="Buscar…" aria-label="Buscar en lo que proponen" />
      </div>
      <p className="muted small">{list.total ? `${list.total} ${list.total === 1 ? "cosa" : "cosas"}, lo de más impacto primero.` : "Nada coincide con el filtro."} Lo «en estudio» lo filtra el CEO cada noche: no te hace falta mirarlo.</p>
      <div className="mesa-rest">
        {groups.map((group) => <RestRow key={group.key} group={group} open={Boolean(open[group.key])} onToggle={() => setOpen((all) => ({ ...all, [group.key]: !all[group.key] }))} canWrite={canWrite} onResolve={onResolve} onPromote={onPromote} onAnswer={onAnswer} />)}
      </div>
      {list.groups.length > shown && <button type="button" className="secondary" onClick={() => setShown(shown + LIST_PAGE)}>Mostrar {Math.min(LIST_PAGE, list.groups.length - shown)} más</button>}
    </section>
  );
}

function RestRow({ group, open, onToggle, canWrite, onResolve, onPromote, onAnswer }) {
  const [text, setText] = useState("");
  const [answering, setAnswering] = useState(false);
  const first = group.items[0];
  const many = group.items.length > 1;
  const color = colorOf(group.agent);
  const status = stateOf(first);
  const waiting = status === "pendiente";
  const title = many ? groupTitle({ items: group.items, grupo: group.grupo }, CHECK_LABELS) : first.titulo;
  return (
    <article className="agent-item" style={{ borderLeftColor: color }}>
      <div className="agent-item-head">
        {many ? (
          <button type="button" className="agent-toggle" aria-expanded={open} onClick={onToggle}>
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span className="agent-line">{title}</span>
          </button>
        ) : <span className="agent-line agent-line-strong" title={title}>{title}</span>}
        <span className="agent-who" style={{ "--agent-color": color }}>{nameOf(group.agent)} · {KINDS[group.kind] || ""}{status !== "pendiente" && group.kind !== "estudio" ? ` · ${STATES[status] || status}` : ""}</span>
        {canWrite && (
          <span className="agent-actions">
            {status === EN_ESTUDIO && <button type="button" className="secondary agent-btn" onClick={() => onPromote(first)} title="Pasa a esperando tu respuesta">A esperando</button>}
            {waiting && first.tipo === "pregunta" && !many && <button type="button" className="secondary agent-btn" onClick={() => setAnswering(!answering)}>Contestar</button>}
            {(waiting || status === EN_ESTUDIO) && first.tipo === "propuesta" && <button type="button" className="secondary agent-btn" onClick={() => onResolve(group.items, "aprobado")} aria-label={`Sí: ${title}`}><Check size={14} /> {many ? "Todas" : "Sí"}</button>}
            {(waiting || status === EN_ESTUDIO) && <button type="button" className="ghost agent-btn" onClick={() => onResolve(group.items, "descartado")} aria-label={`No: ${title}`}><X size={14} /> No</button>}
          </span>
        )}
      </div>
      {!many && first.detalle && <p className="agent-detail mesa-rest-detail">{first.detalle}</p>}
      {!many && first.respuesta && <p className="agent-detail"><strong>Respuesta:</strong> {first.respuesta}</p>}
      {!many && first.resuelto_por && !waiting && status !== EN_ESTUDIO && <small className="muted">{first.resuelto_por} · {shortDate(first.resuelto_at)}</small>}
      {answering && (
        <form className="agent-question-row" onSubmit={async (event) => { event.preventDefault(); if (await onAnswer(first, text)) { setText(""); setAnswering(false); } }}>
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Tu respuesta…" aria-label={`Respuesta: ${first.titulo}`} />
          <button type="submit" className="primary" disabled={!text.trim()}>Guardar</button>
        </form>
      )}
      {many && open && (
        <ul className="agent-sublist">
          {group.items.map((item) => (
            <li key={item.id}>
              <div><span className="agent-line">{item.titulo.replace(/^[^:]+:\s*/, "")}</span>{item.detalle && <small className="agent-line">{item.detalle}</small>}</div>
              {canWrite && stateOf(item) === "pendiente" && <span className="agent-actions"><button type="button" className="secondary agent-btn" aria-label={`Sí: ${item.titulo}`} onClick={() => onResolve([item], "aprobado")}><Check size={14} /></button><button type="button" className="ghost agent-btn" aria-label={`No: ${item.titulo}`} onClick={() => onResolve([item], "descartado")}><X size={14} /></button></span>}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

// Ideas aprobadas de «Imaginación e ideas» que todavía no están en la matriz de Automatizaciones.
function IdeasToMatrix({ items, automations, onChange }) {
  const rows = approvedIdeas(items, automations);
  if (!rows.length) return null;
  return (
    <section className="panel agent-ideas-matrix">
      <div className="panel-head"><div><span className="eyebrow">Imaginación e ideas · aprobadas por vos</span><h3><Lightbulb size={18} /> Para sumar a Automatizaciones</h3><p>Pasan a la matriz como pendientes, con impacto, facilidad y costo estimados (los podés cambiar ahí).</p></div></div>
      <ul className="agent-sublist">
        {rows.map((item) => (
          <li key={item.id}>
            <div><span className="agent-line">{String(item.titulo).replace(/^idea:\s*/i, "")}</span>{item.detalle && <small className="agent-line">{item.detalle}</small>}</div>
            <span className="agent-actions"><button type="button" className="secondary agent-btn" onClick={() => onChange(addIdeaToAutomations(automations, item))}><Plus size={14} /> Sumar a Automatizaciones</button></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Lo que se pensó con la arena de Poli (3 a 5 agentes + juez). Solo administradores; lo de RRHH solo quien ve RRHH.
function ArenaHistory({ items, ready }) {
  const [text, setText] = useState("");
  const [agent, setAgent] = useState("");
  const all = arenaHistory(items);
  const rows = arenaHistory(items, { text, agent }).slice(0, 40);
  const usd = all.reduce((sum, item) => sum + (Number(item.datos?.usd) || 0), 0);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Poli · «Pensarlo con la mesa» · últimos 30 días</span>
          <h3>Consultas a la mesa</h3>
          <p>Varios agentes contestan desde su área y un juez arma una sola respuesta. {all.length ? `${all.length} consultas · ≈ ${formatUsd(usd)}.` : ""}</p>
        </div>
      </div>
      {all.length > 0 && (
        <div className="agent-arena-meta">
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar en las consultas…" aria-label="Buscar en las consultas a la mesa" />
          <select value={agent} onChange={(event) => setAgent(event.target.value)} aria-label="Filtrar por agente">
            <option value="">Todos los agentes</option>
            {DESK_AGENTS.filter((entry) => entry.id !== "asistente").map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </div>
      )}
      {!all.length && <p className="agent-empty">{ready ? "Todavía nadie pensó una pregunta con la mesa. Se hace desde Poli: «Pensarlo con la mesa» o con una pregunta de decisión («¿qué nos conviene…?»)." : "Cuando la mesa esté activa, acá quedan las consultas."}</p>}
      {all.length > 0 && !rows.length && <p className="agent-empty">Nada coincide con el filtro.</p>}
      <div className="agent-arena-list">
        {rows.map((item) => (
          <details key={item.id} className="agent-arena-item">
            <summary><span className="agent-line">{item.titulo}</span></summary>
            <div className="agent-arena-meta">
              {(item.datos?.agents || []).map((entry) => {
                const info = AGENT_BY_ID[entry.id] || { color: "#6b7280" };
                return <span key={entry.id} className={`poli-chip${entry.ok === false ? " off" : ""}`} style={{ "--chip": info.color }}>{entry.name}</span>;
              })}
              <small className="muted">{item.datos?.by || ""} · {shortDate(item.creado)}{Number.isFinite(item.datos?.usd) ? ` · ≈ ${formatUsd(item.datos.usd)}` : ""}</small>
            </div>
            <p className="agent-detail agent-ficha-known">{String(item.detalle || "").replace(/\*\*/g, "")}</p>
          </details>
        ))}
      </div>
    </section>
  );
}


function AgentCard({ agent, profile, summary, open, onOpen, onFilter, canWrite, canEditReaders, onSave }) {
  const active = profile ? profile.activo !== false : true;
  const { notas: _notas, ...rest } = profile?.ficha || {};
  const known = fichaText(rest);
  const [notes, setNotes] = useState(profile?.ficha?.notas || "");
  const [readers, setReaders] = useState((profile?.lectores || []).join(", "));
  useEffect(() => { setNotes(profile?.ficha?.notas || ""); setReaders((profile?.lectores || []).join(", ")); }, [profile]);
  return (
    <article className={`agent-card${active ? "" : " off"}`} style={{ borderTopColor: agent.color }}>
      <div className="agent-card-head">
        <div>
          <strong>{agent.name}</strong>
          <small className="agent-line" title={`${agent.role} · ${agent.stage}`}>{agent.role} · {agent.stage}</small>
        </div>
        <label className="agent-switch" title={active ? "Activo: trabaja y propone" : "Apagado: no propone nada"}>
          <input type="checkbox" checked={active} disabled={!canWrite} onChange={(event) => onSave({ activo: event.target.checked })} />
          <span>{active ? "Activo" : "Apagado"}</span>
        </label>
      </div>
      <p className="agent-watch">{agent.watches}</p>
      <dl className="agent-facts">
        <div><dt>Hoy hizo</dt><dd className="agent-line" title={summary.lastDone?.titulo || ""}>{summary.lastDone ? summary.lastDone.titulo : agent.id === "tesorero" ? "Todavía no corrió hoy." : "Todavía no trabaja solo."}</dd></div>
        <div><dt>Propone</dt><dd>{summary.pending ? <button type="button" className="agent-link" onClick={onFilter}>{summary.pending} pendientes{summary.important ? ` · ${summary.important} importantes` : ""}</button> : "Nada pendiente"}</dd></div>
        <div><dt>Pregunta</dt><dd>{summary.openQuestions ? `${summary.openQuestions} abiertas` : `${summary.answers.length} de ${agent.questions.length} respondidas`}</dd></div>
      </dl>
      {summary.lastDone?.detalle && <p className="agent-verdict">{summary.lastDone.detalle}</p>}
      <button type="button" className="agent-link" aria-expanded={open} onClick={onOpen}>{open ? "Cerrar ficha" : "Ver ficha"}</button>
      {open && (
        <div className="agent-ficha">
          <label>Lo que sabe (notas)
            <textarea rows={4} value={notes} disabled={!canWrite} onChange={(event) => setNotes(event.target.value)} placeholder="Reglas, datos y criterios que tiene que tener en cuenta." />
          </label>
          {canWrite && <button type="button" className="secondary" onClick={() => onSave({ ficha: { ...(profile?.ficha || {}), notas: notes } })}>Guardar ficha</button>}
          {known && <div><small className="muted">Lo que ya sabe de cómo trabaja la empresa (Poli lo usa al contestar):</small><p className="agent-ficha-known">{known}</p></div>}
          {canEditReaders && (
            <label>Quién más ve RRHH (mails, separados por coma)
              <input value={readers} onChange={(event) => setReaders(event.target.value)} />
              <button type="button" className="secondary" onClick={() => onSave({ lectores: readers.split(/[,;\s]+/).map((entry) => entry.trim().toLowerCase()).filter((entry) => entry.includes("@")) })}>Guardar</button>
            </label>
          )}
          {summary.answers.length > 0 && (
            <ul className="agent-answers">
              {summary.answers.map((item) => <li key={item.id}><strong>{item.titulo}</strong><span>{item.respuesta}</span><small>{item.resuelto_por} · {shortDate(item.resuelto_at)}</small></li>)}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}
