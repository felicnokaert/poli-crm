import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Lightbulb, MessageCircleQuestion, Play, Plus, X } from "lucide-react";
import { DESK_AGENTS, AGENT_BY_ID, RRHH_OWNER, agentSummary, arenaHistory, canSeeAgent, dailyQuestions, deskBoard, groupTitle, isMissingTable } from "./agent-desk.mjs";
import { fichaText, formatUsd } from "./poli.mjs";
import { CHECK_LABELS } from "./close-checks.mjs";
import { arToday } from "./ar-date.mjs";
import { adminFetch } from "./admin-api.mjs";
import { MesaChica } from "./MesaChica.jsx";
import { addIdeaToAutomations, approvedIdeas } from "./mesa-ideas.mjs";

const SKIP_KEY = "poliplast-agent-skip";
function readSkips(today) {
  try { const saved = JSON.parse(localStorage.getItem(SKIP_KEY) || "{}"); return saved.day === today ? saved.ids || [] : []; } catch { return []; }
}
function writeSkips(today, ids) {
  try { localStorage.setItem(SKIP_KEY, JSON.stringify({ day: today, ids })); } catch { /* sin almacenamiento */ }
}
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" }) : "");

// Tareas → Automatizaciones → Mesa de agentes (solo administradores). Cada agente propone y pregunta; una persona decide.
// 07/12: automations/onAutomationsChange = la matriz de Automatizaciones (data.automations del espacio de Felipe): las
// ideas aprobadas del área Imaginación e ideas se suman desde acá (en el navegador; el servidor no toca ese espacio).
export function AgentDesk({ supabase, automations = null, onAutomationsChange = null }) {
  const today = arToday();
  const [items, setItems] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [email, setEmail] = useState("");
  const [state, setState] = useState(supabase ? "loading" : "offline");
  const [message, setMessage] = useState("");
  const [skips, setSkips] = useState(() => readSkips(today));
  const [filterAgent, setFilterAgent] = useState("");
  const [open, setOpen] = useState({});
  const [openAgent, setOpenAgent] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(() => {
    try {
      if (window.sessionStorage.getItem("poliplast-open-mesa") !== "1") return "propuestas";
      window.sessionStorage.removeItem("poliplast-open-mesa");
      return "chica";
    } catch { return "propuestas"; }
  });

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    setEmail(String(session?.session?.user?.email || "").toLowerCase());
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [itemsRes, profilesRes] = await Promise.all([
      supabase.from("agent_items").select("*").or(`estado.eq.pendiente,creado.gte.${since},tipo.eq.pregunta`).order("creado", { ascending: false }).limit(800),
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
  const questions = state === "ready" || state === "missing" || state === "offline" ? dailyQuestions({ today, answered, answeredToday, skipped: skips, visible }) : [];
  const agentQuestions = items.filter((item) => item.tipo === "pregunta" && item.estado === "pendiente" && visible(item.agente));
  const board = deskBoard(items.filter((item) => visible(item.agente)), { filterAgent });
  const canWrite = state === "ready";

  async function resolve(rows, estado) {
    if (!canWrite) return;
    const ids = rows.map((row) => row.id);
    const at = new Date().toISOString();
    setItems((current) => current.map((item) => (ids.includes(item.id) ? { ...item, estado, resuelto_por: email, resuelto_at: at } : item)));
    const { error } = await supabase.from("agent_items").update({ estado, resuelto_por: email, resuelto_at: at }).in("id", ids);
    if (error) { setMessage(`No se guardó: ${error.message}`); load(); }
  }
  async function answer(question, text) {
    const respuesta = text.trim();
    if (!respuesta || !canWrite) return;
    const at = new Date().toISOString();
    const row = question.dbId
      ? { estado: "respondido", respuesta, resuelto_por: email, resuelto_at: at }
      : { agente: question.agent, tipo: "pregunta", clave: `banco:${question.id}`, titulo: question.text, para_quien: "Felipe", estado: "respondido", respuesta, resuelto_por: email, resuelto_at: at };
    const { error } = question.dbId
      ? await supabase.from("agent_items").update(row).eq("id", question.dbId)
      : await supabase.from("agent_items").upsert(row, { onConflict: "clave" });
    if (error) { setMessage(`No se guardó: ${error.message}`); return; }
    setMessage(`Guardado en la ficha de ${AGENT_BY_ID[question.agent]?.name || question.agent}.`);
    load();
  }
  function skip(question) {
    const next = [...skips, question.id];
    setSkips(next);
    writeSkips(today, next);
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

  const allQuestions = [
    ...agentQuestions.map((item) => ({ id: item.id, dbId: item.id, agent: item.agente, text: item.titulo, detail: item.detalle })),
    ...questions,
  ];

  const viewTabs = (
    <div className="segmented" role="tablist" aria-label="Vista de la mesa">
      <button type="button" role="tab" aria-selected={view === "propuestas"} className={view === "propuestas" ? "selected" : ""} onClick={() => setView("propuestas")}>Propuestas y preguntas</button>
      <button type="button" role="tab" aria-selected={view === "chica"} className={view === "chica" ? "selected" : ""} onClick={() => setView("chica")}>Mesa chica</button>
    </div>
  );
  if (view === "chica") {
    return (
      <div className="content-stack agent-desk">
        {viewTabs}
        <MesaChica supabase={supabase} visible={visible} />
      </div>
    );
  }

  return (
    <div className="content-stack agent-desk">
      {viewTabs}
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Cada agente propone y pregunta · una persona decide</span>
            <h2>Mesa de agentes</h2>
            <p>Nada se manda ni se corrige solo: aprobás o descartás con un toque. Poli (el asistente) contesta con la ficha de cada agente.</p>
          </div>
          {canWrite && <button type="button" className="secondary" disabled={busy} onClick={runTesorero}><Play size={15} /> {busy ? "Revisando…" : "Correr el Tesorero ahora"}</button>}
        </div>
        {state === "missing" && <div className="system-message">Falta aplicar la migración de la mesa (20261203_mesa_agentes.sql): se ven los agentes y las preguntas, pero todavía no se guarda nada.</div>}
        {state === "offline" && <div className="system-message">Sin conexión con la base: se ven los agentes y las preguntas, sin guardar.</div>}
        {state === "error" && <div className="system-message">No se pudo leer la mesa: {message}</div>}
        {message && state === "ready" && <div className="system-message" role="status">{message}</div>}
        <div className="agent-totals">
          <span><strong>{board.total}</strong> propuestas</span>
          <span><strong>{board.levels.find((level) => level.key === "alta")?.count || 0}</strong> importantes</span>
          <span><strong>{allQuestions.length}</strong> preguntas hoy</span>
        </div>
      </section>

      {onAutomationsChange && <IdeasToMatrix items={items.filter((item) => visible(item.agente))} automations={automations || {}} onChange={onAutomationsChange} />}

      {allQuestions.length > 0 && (
        <section className="panel">
          <div className="panel-head"><div><span className="eyebrow">Para llenarlos de información · de a 3 por día</span><h3><MessageCircleQuestion size={18} /> Preguntas de hoy</h3></div></div>
          <div className="agent-questions">
            {allQuestions.map((question) => <QuestionRow key={question.id} question={question} disabled={!canWrite} onAnswer={answer} onSkip={question.dbId ? null : skip} />)}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div><span className="eyebrow">Primero lo importante · lo chico agrupado</span><h3>Propone</h3></div>
          {filterAgent && <button type="button" className="secondary" onClick={() => setFilterAgent("")}>Ver todos los agentes</button>}
        </div>
        {!board.total && <p className="agent-empty">{state === "ready" ? (filterAgent ? "Este agente no tiene nada pendiente." : "Nada pendiente. Que no haya avisos no prueba que esté todo bien: mirá «Hoy hizo» en cada agente.") : "Cuando la mesa esté activa, acá aparecen las propuestas."}</p>}
        {board.levels.map((level) => (
          <div key={level.key} className={`agent-level agent-level-${level.key}`}>
            <h4>{level.label} <small>{level.count} · {level.help}</small></h4>
            {level.rows.map((row) => {
              const agent = AGENT_BY_ID[row.agente] || { name: row.agente, color: "#6b7280" };
              const many = row.items.length > 1;
              const expanded = !many || open[row.key];
              return (
                <article key={row.key} className="agent-item" style={{ borderLeftColor: agent.color }}>
                  <div className="agent-item-head">
                    {many ? (
                      <button type="button" className="agent-toggle" aria-expanded={!!open[row.key]} onClick={() => setOpen((all) => ({ ...all, [row.key]: !all[row.key] }))}>
                        {open[row.key] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span className="agent-line">{groupTitle(row, CHECK_LABELS)}</span>
                      </button>
                    ) : <span className="agent-line agent-line-strong">{row.items[0].titulo}</span>}
                    <span className="agent-who" style={{ "--agent-color": agent.color }}>{agent.name}</span>
                    {canWrite && (
                      <span className="agent-actions">
                        <button type="button" className="secondary agent-btn" title={many ? "Aprobar todas: lo tomo" : "Aprobar: lo tomo"} onClick={() => resolve(row.items, "aprobado")}><Check size={15} /> {many ? "Todas" : "Aprobar"}</button>
                        <button type="button" className="ghost agent-btn" title={many ? "Descartar todas: está bien así" : "Descartar: está bien así"} onClick={() => resolve(row.items, "descartado")}><X size={15} /> {many ? "Descartar" : "Descartar"}</button>
                      </span>
                    )}
                  </div>
                  {!many && row.items[0].detalle && <p className="agent-detail">{row.items[0].detalle}</p>}
                  {many && expanded && (
                    <ul className="agent-sublist">
                      {row.items.map((item) => (
                        <li key={item.id}>
                          <div><span className="agent-line">{item.titulo.replace(/^[^:]+:\s*/, "")}</span>{item.detalle && <small className="agent-line">{item.detalle}</small>}</div>
                          {canWrite && <span className="agent-actions"><button type="button" className="secondary agent-btn" aria-label={`Aprobar ${item.titulo}`} onClick={() => resolve([item], "aprobado")}><Check size={14} /></button><button type="button" className="ghost agent-btn" aria-label={`Descartar ${item.titulo}`} onClick={() => resolve([item], "descartado")}><X size={14} /></button></span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        ))}
      </section>

      <section className="agent-grid">
        {DESK_AGENTS.filter((agent) => visible(agent.id)).map((agent) => (
          <AgentCard key={agent.id} agent={agent} profile={profiles[agent.id]} summary={agentSummary(agent.id, items, { today })}
            open={openAgent === agent.id} onOpen={() => setOpenAgent(openAgent === agent.id ? "" : agent.id)}
            onFilter={() => setFilterAgent(agent.id)} canWrite={canWrite} canEditReaders={agent.id === "rrhh" && email === RRHH_OWNER}
            onSave={(patch) => saveProfile(agent.id, patch)} />
        ))}
      </section>

      <ArenaHistory items={items.filter((item) => visible(item.agente))} ready={state === "ready"} />
    </div>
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

function QuestionRow({ question, disabled, onAnswer, onSkip }) {
  const [text, setText] = useState("");
  const agent = AGENT_BY_ID[question.agent] || { name: question.agent, color: "#6b7280" };
  return (
    <form className="agent-question" style={{ borderLeftColor: agent.color }} onSubmit={(event) => { event.preventDefault(); onAnswer(question, text); setText(""); }}>
      <span className="agent-who" style={{ "--agent-color": agent.color }}>{agent.name}</span>
      <p>{question.text}</p>
      {question.detail && <small>{question.detail}</small>}
      <div className="agent-question-row">
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Tu respuesta…" aria-label={`Respuesta: ${question.text}`} disabled={disabled} />
        <button type="submit" className="primary" disabled={disabled || !text.trim()}>Responder</button>
        {onSkip && <button type="button" className="ghost" onClick={() => onSkip(question)}>Ahora no</button>}
      </div>
    </form>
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
