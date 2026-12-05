import { useEffect, useMemo, useState } from "react";
import { Copy, Sparkles } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { rangeDates } from "./ml-question-history.mjs";
import { VOICE_PERIODS, buildVoiceReport, minutesText, voiceText } from "./client-voice.mjs";
import { loadVoiceData } from "./client-voice-data.js";
import { arToday } from "./ar-date.mjs";

// Gerencia → Ventas → «Qué dicen los clientes» (5/12). Se lee en 5 minutos: qué piden, por qué no compraron, cómo
// respondemos y qué pidieron que no había. Los números salen de la base sin IA; «Resumir con IA» es opcional y solo
// gasta crédito si alguien lo toca. Lógica: src/client-voice.mjs.

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

function Section({ title, hint, children }) {
  return (
    <section className="panel voice-section">
      <div className="panel-head"><div><h3>{title}</h3>{hint && <p className="muted small">{hint}</p>}</div></div>
      {children}
    </section>
  );
}

export function GerenciaClientes({ supabase }) {
  const [period, setPeriod] = useState("semana-pasada");
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [ai, setAi] = useState({ busy: false, text: "", error: "" });
  const [copied, setCopied] = useState(false);
  const range = useMemo(() => rangeDates(period, Date.now()), [period]);
  const periodLabel = VOICE_PERIODS.find((entry) => entry.id === period)?.label || "";

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    setAi({ busy: false, text: "", error: "" });
    (async () => {
      try {
        const data = await loadVoiceData(supabase, range);
        if (alive) setState({ loading: false, data, error: "" });
      } catch (error) {
        if (alive) setState({ loading: false, data: null, error: error?.message || "No se pudo leer." });
      }
    })();
    return () => { alive = false; };
  }, [supabase, range]);

  const report = useMemo(() => (state.data ? buildVoiceReport({ ...state.data, range }) : null), [state.data, range]);
  const text = useMemo(() => (report ? voiceText(report, { periodLabel }) : ""), [report, periodLabel]);

  if (!supabase) return <OfflineNotice what="Qué dicen los clientes" />;

  async function summarize() {
    setAi({ busy: true, text: "", error: "" });
    try {
      const response = await adminFetch({ action: "assistant", mode: "resumen-clientes", question: `Resumen de lo que dijeron los clientes (${periodLabel})`, contextParts: [{ module: "gerencia", text }], today: arToday() });
      const result = await readJson(response);
      if (!response.ok || !result.ok) throw new Error(result.error || "La IA no pudo resumir.");
      setAi({ busy: false, text: String(result.text || "").trim(), error: "" });
    } catch (error) {
      setAi({ busy: false, text: "", error: error.message || "La IA no pudo resumir." });
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(ai.text || text); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* sin portapapeles */ }
  }

  return (
    <div className="content-stack voice">
      <section className="panel voice-head">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Mercado Libre · Prospección · Mostrador</span>
            <h2>Qué dicen los clientes</h2>
            <p className="muted small">Qué piden, por qué no compran, cómo respondemos y qué pidieron que no había.</p>
          </div>
          <div className="panel-head-actions">
            <label className="voice-period">Período
              <select value={period} onChange={(event) => setPeriod(event.target.value)}>
                {VOICE_PERIODS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
              </select>
            </label>
            <button type="button" className="secondary" disabled={!report} onClick={copy}><Copy size={15} /> {copied ? "Copiado" : "Copiar"}</button>
            <button type="button" className="primary" disabled={!report || ai.busy} onClick={summarize}><Sparkles size={15} /> {ai.busy ? "Resumiendo…" : "Resumir con IA"}</button>
          </div>
        </div>
        {ai.error && <p className="form-notice" role="alert">{ai.error}</p>}
        {ai.text && <div className="voice-ai" aria-live="polite"><strong>Resumen de Poli</strong><p>{ai.text}</p></div>}
      </section>
      {state.error && <p className="form-notice" role="alert">{state.error}</p>}
      {state.loading || !report ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
        <div className="voice-grid">
          <Section title="Qué piden" hint={`${report.totalQuestions} preguntas de Mercado Libre en el período, por tema.`}>
            {!report.topics.length ? <p className="muted small">Sin preguntas en el período.</p> : (
              <ul className="voice-list">
                {report.topics.map((topic) => (
                  <li key={topic.key}>
                    <span className="voice-row"><strong>{topic.label}</strong><span className="num">{topic.count} · {topic.pct} %</span></span>
                    <span className="voice-bar" aria-hidden="true"><i style={{ width: `${Math.max(topic.pct, 2)}%` }} /></span>
                    <small className="muted">{topic.examples.map((example) => `«${example}»`).join(" · ")}</small>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Por qué no compraron" hint={`${report.rejections.contacts} contactos del equipo (${report.rejections.interested} con interés). Motivos marcados en Prospección y Cola del día.`}>
            {!report.rejections.reasons.length ? <p className="muted small">Nadie marcó motivos de rechazo en el período.</p> : (
              <ul className="voice-list">
                {report.rejections.reasons.map((entry) => <li key={entry.reason}><span className="voice-row"><span>{entry.reason}</span><span className="num">{entry.count}</span></span></li>)}
              </ul>
            )}
            {report.mostrador.orders > 0 && <p className="muted small voice-note">Mostrador: {report.mostrador.orders} pedidos, {report.mostrador.withShortage} con faltantes, {report.mostrador.rejected} rechazados y {report.mostrador.cancelled} cancelados.</p>}
          </Section>
          <Section title="Cómo respondemos" hint="Preguntas de Mercado Libre: desde que preguntan hasta que respondemos (Mercado Libre, Administrado o la app).">
            {!report.times.length ? <p className="muted small">Sin datos de respuestas.</p> : (
              <div className="table-scroll">
                <table className="voice-table">
                  <thead><tr><th scope="col">Cuenta</th><th scope="col">Respondidas</th><th scope="col">Mediana</th><th scope="col">En 1 h</th><th scope="col">En 24 h</th><th scope="col">Sin responder</th></tr></thead>
                  <tbody>
                    {report.times.map((row) => (
                      <tr key={row.seller}>
                        <td data-label="Cuenta">{row.name}</td>
                        <td data-label="Respondidas" className="num">{row.answered}</td>
                        <td data-label="Mediana" className="num">{minutesText(row.median)}</td>
                        <td data-label="En 1 h" className="num">{row.answered ? `${row.within1h} %` : "—"}</td>
                        <td data-label="En 24 h" className={`num${row.answered && row.within24h < 90 ? " voice-warn" : ""}`}>{row.answered ? `${row.within24h} %` : "—"}</td>
                        <td data-label="Sin responder" className={`num${row.open ? " voice-warn" : ""}`}>{row.open ? `${row.open} (la más vieja: ${minutesText(row.oldestOpen)})` : "0"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          <Section title="Lo pidieron y no había" hint="Publicaciones de ML sin stock o pausadas con preguntas, y productos que faltaron en Mostrador.">
            {!report.noStock.length && !report.mostrador.products.length ? <p className="muted small">Nada en el período.</p> : (
              <ul className="voice-list">
                {report.noStock.map((row) => <li key={row.id}><span className="voice-row"><span>{row.title}{row.sku ? <span className="ml-q-sku"> · {row.sku}</span> : null}</span><span className="num">{row.questions} preg.</span></span><small className="muted">Mercado Libre · {row.status === "paused" ? "pausada" : "sin stock"}{row.stockQuestions ? ` · ${row.stockQuestions} preguntaron por stock` : ""}</small></li>)}
                {report.mostrador.products.map((row) => <li key={`m-${row.name}`}><span className="voice-row"><span>{row.name}{row.sku ? <span className="ml-q-sku"> · {row.sku}</span> : null}</span><span className="num">{row.times}×</span></span><small className="muted">Mostrador · faltaron {row.units} u. · {row.alternative ? `se ofreció otro producto ${row.alternative} ${row.alternative === 1 ? "vez" : "veces"}` : "sin alternativa"}</small></li>)}
              </ul>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
