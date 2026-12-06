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
        <label className="small">Tope por día: <select value={experts.dailyBudget} disabled={Boolean(busy)} onChange={(event) => onRun("experts-set", { op: "experts-set", enabled: experts.enabled, dailyBudget: Number(event.target.value) })}>{[8, 15, 30, 60].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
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

const RECIBOS_COUNTS = [["reglas-aprobadas", "reglas aprobadas por el revisor"], ["reglas-escritas", "reglas escritas por el experto"], ["reglas-rechazadas", "descartadas por el revisor"], ["pagos-probados", "lecturas de prueba contra pagos confirmados"], ["sin-archivo", "pagos sin archivo para probar"], ["errores-lectura", "lecturas de prueba que fallaron"], ["repetidas", "reglas que ya existían"], ["abandonadas", "temas que fallaron dos veces"], ["errores", "errores"]];
const pct = (value) => (value == null ? "—" : `${value} %`);

// Etapa 3 «Recibos» (5/12, Felipe: «dale con el entrenamiento en lo que es recibos»): un experto escribe reglas para leer
// comprobantes de pago y un segundo las revisa; además se prueba el lector contra los pagos ya confirmados (solo lectura).
export function RecibosStage({ recibos, busy, onRun }) {
  if (!recibos) return null;
  const counts = recibos.counts || {};
  const ev = recibos.eval;
  return (
    <div className="expert-stage" aria-label="Entrenamiento de recibos">
      <h4>Etapa 3: Recibos (hasta el {day(recibos.until)})</h4>
      <p className="muted small">Entrena al lector de comprobantes de pago de Cobros. Un experto en tesorería y bancos escribe reglas cortas de lectura (e-cheq, cheque en papel, transferencias de cada banco, órdenes de pago con retenciones, depósitos, lo que NO es un pago como la COT) y un segundo experto las revisa: solo quedan las aprobadas. Cada lectura nueva usa solo las reglas que le corresponden. Además prueba el lector contra los pagos que administración ya confirmó, sin tocarlos, y mide cuánto acierta.</p>
      <div className="assistant-teach-actions">
        <label className="check-row"><input type="checkbox" checked={Boolean(recibos.enabled)} disabled={Boolean(busy)} onChange={(event) => onRun("recibos-set", { op: "recibos-set", enabled: event.target.checked, dailyBudget: recibos.dailyBudget, runBudget: recibos.runBudget })} /> <strong>{recibos.enabled ? "Prendida" : "Apagada"}</strong></label>
        <label className="small">Tope por día: <select value={recibos.dailyBudget} disabled={Boolean(busy)} onChange={(event) => onRun("recibos-set", { op: "recibos-set", enabled: recibos.enabled, dailyBudget: Number(event.target.value), runBudget: recibos.runBudget })}>{[4, 10, 20, 30].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
        <label className="small">Por tanda: <select value={recibos.runBudget} disabled={Boolean(busy)} onChange={(event) => onRun("recibos-set", { op: "recibos-set", enabled: recibos.enabled, dailyBudget: recibos.dailyBudget, runBudget: Number(event.target.value) })}>{[2, 4, 6].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
        <button type="button" className="secondary" disabled={Boolean(busy) || !recibos.enabled} onClick={() => onRun("recibos-run", { op: "recibos-run" })}>{busy === "recibos-run" ? "Estudiando… (hasta 1 minuto)" : "Estudiar una tanda ahora"}</button>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => onRun("recibos-probar", { op: "recibos-probar" })}>{busy === "recibos-probar" ? "Probando… (hasta 1 minuto)" : "Probar ahora"}</button>
      </div>
      <p className="small">Reglas aprobadas <strong>{recibos.rules}</strong> · temas {recibos.topicsDone} de {recibos.topics}{recibos.pending ? ` · ${recibos.pending} esperando revisión` : ""} · gastó hoy <strong>{usd(recibos.spentToday)}</strong> de {usd(recibos.dailyBudget)} · en total {usd(recibos.spentTotal)}</p>
      {ev ? (
        <div>
          <strong className="small">Prueba contra pagos confirmados: {ev.leidos} de {ev.total} leídos{ev.finished ? "" : " (sigue en la próxima tanda)"} · {pct(ev.perfectos)} sin ningún error · ≈ {usd(ev.usd)}</strong>
          {ev.porCampo?.length ? (
            <ul className="small expert-progress">{ev.porCampo.map((row) => <li key={row.campo}><span>{row.nombre}{row.campo === "cuit" ? " (puede pagar otro)" : ""}</span><progress max={row.total} value={row.ok} aria-label={`${row.nombre}: ${row.ok} de ${row.total}`} /><span className="muted">{pct(row.pct)} · {row.ok}/{row.total}</span></li>)}</ul>
          ) : <p className="muted small">Todavía no se probó ningún pago. «Probar ahora» lee algunos (cada lectura cuesta centavos).</p>}
        </div>
      ) : <p className="muted small">Todavía no se probó el lector. «Probar ahora» lo prueba contra los pagos ya confirmados, sin cambiar nada.</p>}
      {(recibos.history || []).length > 0 && <p className="small muted">Vueltas anteriores: {recibos.history.map((row) => `${day(String(row.startedAt || "").slice(0, 10))} ${pct(row.perfectos)} sin errores (${row.rules} reglas)`).join(" · ")}</p>}
      {(recibos.candidates || []).length > 0 && (
        <details>
          <summary className="small">Errores que encontró la prueba ({recibos.candidates.length}): con estos el experto escribe reglas nuevas</summary>
          <ul className="small muted">{recibos.candidates.map((row, index) => <li key={index}>{row.tipo || row.documento || "comprobante"}{row.banco ? ` de ${row.banco}` : ""}: {row.campo} leído «{row.leido ?? "vacío"}» → confirmado «{row.confirmado}»</li>)}</ul>
        </details>
      )}
      <details>
        <summary className="small">Reglas por tema</summary>
        <ul className="small muted">{(recibos.byTopic || []).map((row) => <li key={row.id}>{row.name}: {row.rules} {row.rules === 1 ? "regla" : "reglas"}{row.done ? "" : " (falta)"}</li>)}</ul>
      </details>
      <ul className="small muted">{RECIBOS_COUNTS.filter(([key]) => counts[key]).map(([key, label]) => <li key={key}>{counts[key]} {label}</li>)}</ul>
      {recibos.lastError && <p className="small muted">Último error: {recibos.lastError}</p>}
      <button type="button" className="danger-link" disabled={Boolean(busy) || !recibos.rules} onClick={() => { if (window.confirm(`¿Borrar las ${recibos.rules} reglas de lectura y apagar la etapa? El lector vuelve a leer sin ellas; los pagos no se tocan.`)) onRun("recibos-undo", { op: "recibos-undo" }); }}>Deshacer las reglas de recibos</button>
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
      <p className="muted small">Tres etapas que se turnan solas cada hora y media (si una no tiene nada que hacer, sigue la próxima): 1) respuestas del equipo y fichas, 2) expertos, 3) recibos. Además, el examen del asistente corre todos los días.</p>
      <h4>Etapa 1: respuestas del equipo y fichas (hasta el {day(state.until)})</h4>
      <p className="muted small">Prendido, la app aprende solo cada hora y media, aunque nadie lo mire: junta las respuestas que el equipo ya dio en Mercado Libre y lee las fichas técnicas de Base técnica. Usa SOLO esos datos (no inventa) y lo que se contradice no lo guarda. Lo aprendido queda marcado como «aprendido solo, sin revisar», separado de lo que enseñaste vos.</p>
      <div className="assistant-teach-actions">
        <label className="check-row"><input type="checkbox" checked={Boolean(state.enabled)} disabled={Boolean(busy)} onChange={(event) => run("set", { op: "set", enabled: event.target.checked, dailyBudget: state.dailyBudget })} /> <strong>{state.enabled ? "Prendido" : "Apagado"}</strong></label>
        <label className="small">Tope por día: <select value={state.dailyBudget} disabled={Boolean(busy)} onChange={(event) => run("set", { op: "set", enabled: state.enabled, dailyBudget: Number(event.target.value) })}>{[10, 20, 40, 60].map((value) => <option key={value} value={value}>{usd(value)}</option>)}</select></label>
        <button type="button" className="secondary" disabled={Boolean(busy) || !state.enabled} onClick={() => run("run", { op: "run" })}>{busy === "run" ? "Aprendiendo… (hasta 1 minuto)" : "Aprender una tanda ahora"}</button>
      </div>
      <p className="small">Aprendió <strong>{state.learned ?? "—"}</strong> respuestas · gastó hoy <strong>{usd(state.spentToday)}</strong> de {usd(state.dailyBudget)} · en total {usd(state.spentTotal)}{state.finished ? " · ya leyó todo lo disponible" : ""}</p>
      <ul className="small muted">{COUNT_LABELS.filter(([key]) => counts[key]).map(([key, label]) => <li key={key}>{counts[key]} {label}</li>)}</ul>
      {state.lastError && <p className="small muted">Último error: {state.lastError}</p>}
      {error && <p className="small" role="alert" style={{ color: "var(--color-red, #b91c1c)" }}>{error}</p>}
      <button type="button" className="danger-link" disabled={Boolean(busy) || !state.learned} onClick={() => { if (window.confirm(`¿Borrar las ${state.learned} respuestas que aprendió solo y apagarlo? Lo que enseñaste vos no se toca.`)) run("undo", { op: "undo" }); }}>Deshacer lo del entrenamiento clásico</button>
      <ExpertsStage experts={state.experts} busy={busy} onRun={run} />
      <RecibosStage recibos={state.recibos} busy={busy} onRun={run} />
    </section>
  );
}
