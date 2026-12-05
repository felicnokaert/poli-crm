import { useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";

// Entrenamiento intensivo (21/11, Felipe: «que labure a full hasta el 25 sin que yo tenga que revisar»). Un interruptor: el servidor
// aprende solo cada ~90 minutos (respuestas del equipo en Mercado Libre y fichas técnicas) y guarda lo aprendido marcado
// «aprendido solo». Se puede apagar o deshacer todo de una vez.
const COUNT_LABELS = [["repetidas", "respuestas repetidas del equipo"], ["juntadas", "temas juntados por la IA"], ["de-fichas", "respuestas sacadas de fichas"], ["fichas", "fichas leídas"], ["conflictos", "temas con respuestas que se contradicen (no se guardaron)"], ["insuficientes", "temas sin datos suficientes (no se guardaron)"], ["con-precio", "respuestas con precios (no se guardan: el precio va por el cotizador)"], ["genericos", "nombres de producto demasiado genéricos (no se guardaron)"], ["errores", "errores"]];
const usd = (value) => `US$ ${Number(value || 0).toFixed(2)}`;
const EXPERT_COUNTS = [["guardadas", "respuestas aprobadas por el revisor y guardadas"], ["generadas", "respuestas escritas por los expertos"], ["rechazadas-revisor", "descartadas por el segundo experto (dudosas o contra la ficha)"], ["repetidas", "ya se sabían (no se repiten)"], ["descartadas-filtro", "descartadas por traer precios o links"], ["sin-material", "temas donde la ficha no alcanzaba"], ["abandonadas", "temas que fallaron dos veces"], ["errores", "errores"]];
const day = (iso = "") => iso.split("-").reverse().slice(0, 2).join("/");

// Etapa 2 «Expertos» (5/12): químicos e ingenieros por familia leen las fichas a fondo y «profesores» por área escriben guías;
// un segundo experto revisa todo antes de guardar. Componente propio (no adentro de IntensiveTraining).
function ExpertsStage({ experts, busy, onRun }) {
  if (!experts) return null;
  const counts = experts.counts || {};
  const families = (experts.families || []).filter((row) => row.total);
  const empty = (experts.families || []).filter((row) => !row.total).map((row) => row.name);
  return (
    <div className="expert-stage">
      <h4>Etapa 2: Expertos (hasta el {day(experts.until)})</h4>
      <p className="muted small">Un químico o ingeniero de cada familia lee cada ficha técnica y explica a fondo cómo funciona el producto, por qué falla, en qué superficies va, la seguridad y cómo contárselo a un cliente. Los números salen SOLO de la ficha; lo general queda marcado «Dato general». Además, «profesores» de cada área escriben guías prácticas (ventas, cobranzas, compras, administración, logística, marketing, liderazgo y acompañamiento) que usan Poli y la Mesa chica. Un segundo experto revisa todo y descarta lo dudoso antes de guardar.</p>
      <div className="assistant-teach-actions">
        <label className="check-row"><input type="checkbox" checked={Boolean(experts.enabled)} disabled={Boolean(busy)} onChange={(event) => onRun("experts-set", { op: "experts-set", enabled: event.target.checked, dailyBudget: experts.dailyBudget })} /> <strong>{experts.enabled ? "Prendida" : "Apagada"}</strong></label>
        <label className="small">Tope por día: <select value={experts.dailyBudget} disabled={Boolean(busy)} onChange={(event) => onRun("experts-set", { op: "experts-set", enabled: experts.enabled, dailyBudget: Number(event.target.value) })}>{[3, 5, 8, 12].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
        <button type="button" className="secondary" disabled={Boolean(busy) || !experts.enabled} onClick={() => onRun("experts-run", { op: "experts-run" })}>{busy === "experts-run" ? "Estudiando… (hasta 1 minuto)" : "Estudiar una tanda ahora"}</button>
      </div>
      <p className="small">Avance <strong>{experts.done} de {experts.units}</strong> temas · aprendió <strong>{experts.learned ?? "—"}</strong> respuestas · gastó hoy <strong>{usd(experts.spentToday)}</strong> de {usd(experts.dailyBudget)} · en total {usd(experts.spentTotal)} de {usd(experts.totalBudget)} · falta ≈ {usd(experts.estimateLeft)}{experts.pending ? ` · ${experts.pending} esperando revisión` : ""}{experts.finished ? " · terminó todo" : ""}</p>
      <div className="expert-progress-grid">
        <div>
          <strong className="small">Por familia de producto</strong>
          <ul className="small expert-progress">{families.map((row) => <li key={row.id}><span>{row.name}</span><progress max={row.total} value={row.done} aria-label={`${row.name}: ${row.done} de ${row.total}`} /><span className="muted">{row.done}/{row.total} · {row.saved} guardadas</span></li>)}</ul>
          {empty.length > 0 && <p className="muted small">Sin fichas técnicas cargadas: {empty.join(", ")}. Subilas en Academia → Fichas técnicas y los expertos las estudian solas.</p>}
        </div>
        <div>
          <strong className="small">Por área (guías de los profesores)</strong>
          <ul className="small expert-progress">{(experts.areas || []).map((row) => <li key={row.id}><span>{row.name}</span><progress max={row.total} value={row.done} aria-label={`${row.name}: ${row.done} de ${row.total}`} /><span className="muted">{row.done}/{row.total} · {row.saved} guardadas</span></li>)}</ul>
        </div>
      </div>
      <ul className="small muted">{EXPERT_COUNTS.filter(([key]) => counts[key]).map(([key, label]) => <li key={key}>{counts[key]} {label}</li>)}</ul>
      {experts.lastError && <p className="small muted">Último error: {experts.lastError}</p>}
      <button type="button" className="danger-link" disabled={Boolean(busy) || !experts.learned} onClick={() => { if (window.confirm(`¿Borrar las ${experts.learned} respuestas de los expertos y apagar la etapa? Lo que enseñaste vos no se toca.`)) onRun("experts-undo", { op: "experts-undo" }); }}>Deshacer solo lo de los expertos</button>
    </div>
  );
}

export function IntensiveTraining({ supabase }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function call(body) {
    const { data } = await supabase.auth.getSession();
    const response = await adminFetch({ action: "training", ...body }, data?.session?.access_token || "");
    const json = await response.json().catch(() => ({}));
    if (!response.ok || json.ok === false) throw new Error(json.error || `El servidor respondió ${response.status}.`);
    return json;
  }
  async function run(label, body) {
    setBusy(label); setError("");
    try { setState(await call(body)); } catch (failure) { setError(failure.message); }
    setBusy("");
  }
  useEffect(() => { if (supabase?.auth) run("load", { op: "status" }); }, [supabase]);

  if (!state) return <section className="panel"><h3>Entrenamiento intensivo</h3><p className="muted small">{error || "Cargando…"}</p></section>;
  const counts = state.counts || {};
  return (
    <section className="panel" aria-label="Entrenamiento intensivo">
      <h3>Entrenamiento intensivo</h3>
      <h4>Etapa 1: respuestas del equipo y fichas (hasta el {day(state.until)})</h4>
      <p className="muted small">Prendido, la app aprende solo cada hora y media, aunque nadie lo mire: junta las respuestas que el equipo ya dio en Mercado Libre y lee las fichas técnicas de Base técnica. Usa SOLO esos datos (no inventa) y lo que se contradice no lo guarda. Lo aprendido queda marcado como «aprendido solo, sin revisar», separado de lo que enseñaste vos.</p>
      <div className="assistant-teach-actions">
        <label className="check-row"><input type="checkbox" checked={Boolean(state.enabled)} disabled={Boolean(busy)} onChange={(event) => run("set", { op: "set", enabled: event.target.checked, dailyBudget: state.dailyBudget })} /> <strong>{state.enabled ? "Prendido" : "Apagado"}</strong></label>
        <label className="small">Tope por día: <select value={state.dailyBudget} disabled={Boolean(busy)} onChange={(event) => run("set", { op: "set", enabled: state.enabled, dailyBudget: Number(event.target.value) })}>{[5, 10, 20, 30].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
        <button type="button" className="secondary" disabled={Boolean(busy) || !state.enabled} onClick={() => run("run", { op: "run" })}>{busy === "run" ? "Aprendiendo… (hasta 1 minuto)" : "Aprender una tanda ahora"}</button>
      </div>
      <p className="small">Aprendió <strong>{state.learned ?? "—"}</strong> respuestas · gastó hoy <strong>{usd(state.spentToday)}</strong> de {usd(state.dailyBudget)} · en total {usd(state.spentTotal)}{state.finished ? " · ya leyó todo lo disponible" : ""}</p>
      <ul className="small muted">{COUNT_LABELS.filter(([key]) => counts[key]).map(([key, label]) => <li key={key}>{counts[key]} {label}</li>)}</ul>
      {state.lastError && <p className="small muted">Último error: {state.lastError}</p>}
      {error && <p className="small" role="alert" style={{ color: "var(--color-red, #b91c1c)" }}>{error}</p>}
      <button type="button" className="danger-link" disabled={Boolean(busy) || !state.learned} onClick={() => { if (window.confirm(`¿Borrar las ${state.learned} respuestas que aprendió solo y apagarlo? Lo que enseñaste vos no se toca.`)) run("undo", { op: "undo" }); }}>Deshacer lo del entrenamiento clásico</button>
      <ExpertsStage experts={state.experts} busy={busy} onRun={run} />
    </section>
  );
}
