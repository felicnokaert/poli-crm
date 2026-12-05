import { useEffect, useRef, useState } from "react";
import { FEEDBACK_SOURCES } from "./ml-question-suggest.mjs";
import { GraduationCap, Play } from "lucide-react";
import { askAi, TeachForm } from "./AssistantWindow.jsx";
import { IntensiveTraining } from "./IntensiveTraining.jsx";
import { AssistantExam } from "./AssistantExam.jsx";
import { matchTaught } from "./assistant-answer.mjs";
import { draftCandidates } from "./assistant-draft.mjs";
import { appendEvalHistory, conflictingAnswers, evalSummary, familySiblings, pickQuestions, realAnswer, suggestTeachings, trainingContext, trainingQuestion, VERDICT_LABEL } from "./assistant-training.mjs";

// Configuración → Datos y conexiones → Asistente (solo Felipe, 21/10). Toma preguntas reales ya respondidas en Mercado Libre, se
// las hace a la IA sin mostrarle la respuesta real y pone las dos lado a lado. Si la IA le erra, "Enseñarle"
// guarda la respuesta correcta (assistant_knowledge) y desde ahí va primero para todo el equipo.
// Cada pregunta cuesta centavos de dólar del crédito prepago.
const BATCH = 10;
// Evaluación automática (3/11): la IA contesta y un «juez» (otra llamada corta) compara con lo que respondió el equipo.
const EVAL_COUNTS = [20, 40, 60, 100];
const EVAL_HISTORY_KEY = "poliplast-assistant-evals";
const readHistory = () => { try { const list = JSON.parse(localStorage.getItem(EVAL_HISTORY_KEY) || "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
const VERDICT_CLASS = { correcta: "badge ok", parcial: "badge", incorrecta: "badge warn", "sin-dato": "badge" };

// La base entrega hasta 1000 filas por pedido: se piden de a páginas hasta traer todo (21/10: sin esto
// faltaban títulos y preguntas, y las sugeridas daban 0).
async function fetchAll(page, size = 1000, maxPages = 20) {
  const rows = [];
  for (let index = 0; index < maxPages; index += 1) {
    const { data, error } = await page(index * size, index * size + size - 1);
    if (error || !data?.length) break;
    rows.push(...data);
    if (data.length < size) break;
  }
  return { data: rows };
}

// 👎 para revisar (22/10): lo que el equipo marcó como "no me sirvió". Felipe le enseña la respuesta correcta
// (queda resuelto como "enseñada") o lo descarta. Los 👍 solo se cuentan.
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "");
const who = (email) => String(email || "").split("@")[0];

function FeedbackReview({ supabase }) {
  const [rows, setRows] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const [teach, setTeach] = useState(null);
  const [error, setError] = useState("");
  async function load() {
    const { data, error: loadError } = await supabase.from("assistant_feedback").select("id,question,answer,source,vote,email,created_at,resolved_at,resolution").order("created_at", { ascending: false }).limit(500);
    if (loadError) { setError("No se pudieron leer los votos."); setRows([]); return; }
    setRows(data || []);
  }
  useEffect(() => { if (supabase?.from) load(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  async function resolve(row, resolution) {
    const resolvedAt = new Date().toISOString();
    const { error: saveError } = await supabase.from("assistant_feedback").update({ resolved_at: resolvedAt, resolution }).eq("id", row.id);
    if (saveError) { setError("No se pudo marcar como resuelto."); return; }
    setRows((current) => current.map((item) => (item.id === row.id ? { ...item, resolved_at: resolvedAt, resolution } : item)));
  }
  if (!rows) return <p className="muted small">Cargando votos…</p>;
  const bad = rows.filter((row) => row.vote < 0);
  const pending = bad.filter((row) => !row.resolved_at);
  const good = rows.filter((row) => row.vote > 0).length;
  const shown = showDone ? bad : pending;
  return (
    <section className="panel" aria-label="Revisar votos">
      <h3>Lo que no le sirvió al equipo (👎) y preguntas sin buena respuesta</h3>
      <p className="muted small">{pending.length} para revisar · {bad.length - pending.length} ya resueltos · {good} 👍 en total. Enseñale la respuesta correcta o descartalo si no corresponde. Las marcadas “automático” son preguntas en las que la IA no tenía el dato: enseñándolas, la próxima vez responde bien.</p>
      {error && <p className="muted small">{error}</p>}
      <div className="assistant-teach-actions">
        <button type="button" className="secondary" onClick={load}>Actualizar</button>
        <label className="small"><input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} /> Ver también los resueltos</label>
      </div>
      {teach && <TeachForm key={teach.row.id} supabase={supabase} initial={{ question: teach.row.question, product: "", answer: "" }} onSaved={() => { resolve(teach.row, "enseñada"); setTeach(null); }} onCancel={() => setTeach(null)} />}
      {shown.length === 0 && <p className="muted">{pending.length ? "" : "No hay 👎 pendientes. ¡Bien!"}</p>}
      <div className="training-list">
        {shown.map((row) => (
          <article key={row.id} className="training-row">
            <span className="muted small">{when(row.created_at)} · {who(row.email)} · {FEEDBACK_SOURCES[row.source] ? FEEDBACK_SOURCES[row.source] : row.source === "ia-sin-dato" ? "automático: la IA no tenía el dato" : row.source === "pedido-guardar" ? "pidieron guardarla desde el chat (la respuesta es la propuesta)" : row.source === "ia" ? "respuesta de la IA" : row.source === "validada" ? "respuesta validada" : "buscador"}{row.resolved_at ? ` · resuelto (${row.resolution || "sí"})` : ""}</span>
            <strong>{row.question}</strong>
            {row.answer && <div className="training-compare"><div><span className="muted small">Lo que respondió</span><p>{row.answer}</p></div></div>}
            {!row.resolved_at && (
              <div className="assistant-teach-actions">
                <button type="button" className="link-button" onClick={() => setTeach({ row })}><GraduationCap size={14} /> Enseñarle la correcta</button>
                <button type="button" className="link-button" onClick={() => resolve(row, "descartada")}>Descartar</button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function AssistantTraining({ supabase }) {
  const [rows, setRows] = useState([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [teach, setTeach] = useState(null);
  const [usage, setUsage] = useState({ input: 0, output: 0 });
  const [suggested, setSuggested] = useState(null);
  const [conflicts, setConflicts] = useState(null);
  const [drafts, setDrafts] = useState(null);
  const [draftCount, setDraftCount] = useState(20);
  const [teachingId, setTeachingId] = useState("");
  const [evalCount, setEvalCount] = useState(40);
  const [summary, setSummary] = useState(null);
  const [history, setHistory] = useState(readHistory);
  const stop = useRef(false);
  const pool = useRef(null);

  // Las preguntas y títulos de Mercado Libre, y las guías y lo enseñado, se traen una vez.
  async function load() {
    if (pool.current) return pool.current;
    const [questions, items, guides, taught] = await Promise.all([
      fetchAll((from, to) => supabase.from("ml_questions").select("id,item_id,question,answer").order("id").range(from, to)),
      fetchAll((from, to) => supabase.from("ml_items").select("id,title").order("id").range(from, to)),
      supabase.from("product_guides").select("id,family,product,summary,sections,status"),
      supabase.from("assistant_knowledge").select("id,question,product,answer"),
    ]);
    const titles = Object.fromEntries((items.data || []).map((item) => [item.id, item.title]));
    pool.current = { questions: questions.data || [], titles, guides: guides.data || [], taught: taught.data || [] };
    return pool.current;
  }

  async function run(count = BATCH, auto = false) {
    try { await runInner(count, auto); } catch (error) { setStatus(`Se cortó: ${error?.message || error}`); setRunning(false); }
  }

  async function runInner(count, auto) {
    setRunning(true); setStatus("Buscando preguntas…"); stop.current = false; setSummary(null);
    if (auto) setRows([]);
    const results = [];
    let tokens = 0;
    const { questions, titles, guides, taught } = await load();
    const picked = pickQuestions(questions, titles, { count });
    if (!picked.length) { setStatus("No encontré preguntas de Mercado Libre para probar."); setRunning(false); return; }
    // 3/11: de a 4 en paralelo (antes de a una: 40 preguntas tardaban unos 5 minutos) y las fichas de las publicaciones en UNA consulta.
    const listings = {};
    try {
      const ids = [...new Set(picked.map((row) => row.item_id))];
      const { data } = await supabase.from("ml_items").select("id,title,description,attributes").in("id", ids);
      for (const item of data || []) listings[item.id] = item;
    } catch { /* sin fichas: la IA contesta igual */ }
    let done = 0;
    let fatal = false;
    async function work(row) {
      const question = trainingQuestion(row);
      const siblings = questions.filter((other) => other.item_id === row.item_id).slice(0, 40);
      const family = familySiblings(row, questions, titles);
      const { team, context } = trainingContext(row, siblings, { guides, taught: matchTaught(taught, question), listing: listings[row.item_id] || null, family });
      const reply = await askAi(supabase, { question, context }).catch(() => ({ ok: false, reason: "red" }));
      if (!reply.ok && ["sin-clave", "sin-credito", "clave"].includes(reply.reason)) {
        fatal = true;
        setStatus(`${reply.error || "La IA no está disponible."}${reply.detail ? ` (${reply.detail})` : ""}`);
        return;
      }
      if (reply.usage) { tokens += (reply.usage.input || 0) + (reply.usage.output || 0); setUsage((current) => ({ input: current.input + (reply.usage.input || 0), output: current.output + (reply.usage.output || 0) })); }
      let verdict = null;
      if (auto) {
        if (!reply.ok) verdict = { verdict: "sin-dato", reason: "La IA no respondió." };
        else {
          const judged = await askAi(supabase, { mode: "juez", question, realAnswer: realAnswer(row), aiAnswer: reply.text }).catch(() => ({ ok: false }));
          if (judged.usage) { tokens += (judged.usage.input || 0) + (judged.usage.output || 0); setUsage((current) => ({ input: current.input + (judged.usage.input || 0), output: current.output + (judged.usage.output || 0) })); }
          verdict = judged.ok ? { verdict: judged.verdict, reason: judged.reason } : { verdict: "parcial", reason: "El juez no pudo evaluarla: revisala a mano." };
        }
        results.push({ intent: row.intent, verdict: verdict.verdict });
      }
      done += 1;
      setStatus(`Listas ${done} de ${picked.length}…`);
      setRows((current) => [{ ...row, asked: question, ai: reply.ok ? reply.text : `(No respondió: ${reply.error || reply.reason})`, team, ...(verdict || {}) }, ...current]);
    }
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, picked.length) }, async () => {
      while (!stop.current && !fatal && next < picked.length) { const row = picked[next]; next += 1; await work(row); }
    }));
    if (fatal) { setRunning(false); return; }
    if (auto && results.length) {
      const finished = evalSummary(results);
      setSummary(finished);
      const nextHistory = appendEvalHistory(readHistory(), finished, { tokens });
      setHistory(nextHistory);
      try { localStorage.setItem(EVAL_HISTORY_KEY, JSON.stringify(nextHistory)); } catch { /* sin almacenamiento: el resumen igual se ve */ }
    }
    setStatus(stop.current ? "Pausado." : auto ? "Listo. Abajo están las que falló o no supo: enseñale la correcta." : "Listo. Revisá cada una: si la IA le erró, enseñale la correcta.");
    setRunning(false);
  }

  // "¿Anda la IA?" (22/10): una pregunta mínima (menos de un centavo) que dice si responde o el error exacto.
  async function check() {
    setStatus("Probando la IA…");
    const reply = await askAi(supabase, { question: "Respondé solo: La IA de la app está funcionando.", context: "" }).catch(() => ({ ok: false, reason: "red" }));
    setStatus(reply.ok ? `✓ La IA responde: “${reply.text.split(/\n/)[0].slice(0, 120)}”` : `✗ No responde: ${reply.error || reply.reason}${reply.detail ? ` (${reply.detail})` : ""}`);
  }

  // Sugeridas: lo que el equipo repitió 3+ veces por producto y tema. No usa IA: no gasta nada.
  async function suggest() {
    setStatus("Buscando lo que más repetimos…");
    const { questions, titles, taught } = await load();
    setSuggested(suggestTeachings(questions, titles, { taught }));
    setStatus("");
  }
  // Aprobar todas las sugeridas de una vez (3/11, Felipe: las validadas salen por repetición, sin inventar nada): cada una ya es
  // lo que el equipo respondió 3+ veces en Mercado Libre para ese producto y tema.
  async function approveAll() {
    const list = suggested || [];
    if (!list.length || !window.confirm(`Guardar las ${list.length} respuestas sugeridas como validadas? Son lo que el equipo ya respondió 3 o más veces en Mercado Libre; después podés corregir cualquiera.`)) return;
    setStatus(`Guardando ${list.length} respuestas…`);
    const now = new Date().toISOString();
    const rows = list.map((entry) => ({ question: entry.question.trim(), product: String(entry.product || "").trim(), answer: entry.answer.trim(), updated_at: now }));
    const { error } = await supabase.from("assistant_knowledge").insert(rows);
    if (error) { setStatus("No se pudieron guardar. Probá de nuevo."); return; }
    setSuggested([]); pool.current = null;
    setStatus(`Listo: ${rows.length} respuestas guardadas. Desde ahora van primero para todo el equipo.`);
  }
  // Redactar con IA (10/11): junta lo que el equipo respondió en Mercado Libre para el mismo producto y tema en UNA respuesta,
  // sin agregar datos. Cuesta centavos por tema; nada se guarda hasta que se aprueba.
  async function redact() {
    try {
      setRunning(true); stop.current = false; setDrafts([]); setStatus("Buscando temas con varias respuestas del equipo…");
      const { questions, titles, taught } = await load();
      const list = draftCandidates(questions, titles, { taught, max: draftCount });
      if (!list.length) { setStatus("No encontré temas nuevos con 2 o más respuestas del equipo."); setRunning(false); return; }
      let done = 0; let next = 0; let fatal = false;
      await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => {
        while (next < list.length && !stop.current && !fatal) {
          const entry = list[next]; next += 1;
          const reply = await askAi(supabase, { mode: "redactar", question: `${entry.product} · ${entry.intent}`, product: entry.product, topic: entry.intent, pairs: entry.pairs }).catch(() => ({ ok: false, reason: "red" }));
          if (!reply.ok && ["sin-clave", "sin-credito", "clave"].includes(reply.reason)) { fatal = true; setStatus(`${reply.error || "La IA no está disponible."}${reply.detail ? ` (${reply.detail})` : ""}`); return; }
          if (reply.usage) setUsage((current) => ({ input: current.input + (reply.usage.input || 0), output: current.output + (reply.usage.output || 0) }));
          done += 1; setStatus(`Redactadas ${done} de ${list.length}…`);
          setDrafts((current) => [...(current || []), { ...entry, state: reply.ok ? reply.state : "insuficiente", answer: reply.ok ? reply.answer : "", note: reply.ok ? reply.note : `La IA no respondió: ${reply.error || reply.reason}` }]);
        }
      }));
      if (!fatal) setStatus(stop.current ? "Pausado." : `Listo: ${done} temas revisados. Mirá cada uno y aprobá los que estén bien.`);
    } catch (error) { setStatus(`Se cortó: ${error?.message || error}`); }
    setRunning(false);
  }
  async function approveDrafts() {
    const clear = (drafts || []).filter((entry) => entry.state === "clara" && entry.answer);
    if (!clear.length || !window.confirm(`Guardar las ${clear.length} respuestas redactadas como validadas? Revisalas antes: salen de lo que el equipo respondió, pero las junta la IA.`)) return;
    const now = new Date().toISOString();
    const { error } = await supabase.from("assistant_knowledge").insert(clear.map((entry) => ({ question: entry.question.trim(), product: String(entry.product || "").trim(), answer: entry.answer.trim(), updated_at: now })));
    if (error) { setStatus("No se pudieron guardar. Probá de nuevo."); return; }
    const ids = new Set(clear.map((entry) => entry.id));
    setDrafts((current) => (current || []).filter((entry) => !ids.has(entry.id))); pool.current = null;
    setStatus(`Listo: ${clear.length} respuestas guardadas.`);
  }
  // Respuestas que no coinciden: mismo producto y tema, números distintos. Felipe elige la correcta.
  async function findConflicts() {
    setStatus("Buscando respuestas que no coinciden…");
    const { questions, titles, taught } = await load();
    setConflicts(conflictingAnswers(questions, titles, { taught }));
    setStatus("");
  }
  function saved() {
    setTeach(null); pool.current = null;
    if (teachingId) setSuggested((current) => (current || []).filter((entry) => entry.id !== teachingId));
    if (teachingId) setDrafts((current) => (current ? current.filter((entry) => entry.id !== teachingId) : current));
    if (teachingId) setConflicts((current) => (current || []).filter((entry) => entry.id !== teachingId));
    setTeachingId("");
    setStatus("Guardado: desde ahora va primero para todo el equipo.");
  }

  useEffect(() => () => { stop.current = true; }, []);

  return (
    <>
    <AssistantExam supabase={supabase} />
    <IntensiveTraining supabase={supabase} />
    <FeedbackReview supabase={supabase} />
    <section className="panel" aria-label="Probar el asistente">
      <h3>Probar el asistente con Mercado Libre</h3>
      <p className="muted small">
        Toma {BATCH} preguntas reales ya respondidas, se las hace a la IA <strong>sin mostrarle la respuesta real</strong> (solo lo que respondimos en otras preguntas de esa publicación, las guías y lo que le enseñaste) y las compara. Cada tanda cuesta centavos del crédito.
      </p>
      <p className="muted small">Al enseñarle, completá el <strong>producto corto</strong> (ej. “Easy Spray”): así la respuesta se usa solo para ese producto.</p>
      <div className="assistant-teach-actions">
        <button type="button" className="primary" disabled={running} onClick={() => run(BATCH, false)}><Play size={15} /> {rows.length ? "Probar otras 10" : "Probar 10 preguntas"}</button>
        {running && <button type="button" className="secondary" onClick={() => { stop.current = true; }}>Pausar</button>}
        <button type="button" className="secondary" disabled={running} onClick={check}>¿Anda la IA?</button>
        <button type="button" className="secondary" disabled={running} onClick={suggest}><GraduationCap size={15} /> Ver respuestas sugeridas</button>
        <button type="button" className="secondary" disabled={running} onClick={findConflicts}>Respuestas que no coinciden</button>
        <select aria-label="Cuántos temas redactar" value={draftCount} disabled={running} onChange={(event) => setDraftCount(Number(event.target.value))}>{[20, 50, 100, 200].map((n) => <option key={n} value={n}>{n} temas</option>)}</select>
        <button type="button" className="secondary" disabled={running} onClick={redact}><GraduationCap size={15} /> Redactar con IA</button>
        {status && <span className="muted small" role="status">{status}</span>}
      </div>
      <div className="assistant-teach-actions" aria-label="Evaluación automática">
        <label className="small">Evaluación automática con juez:{" "}
          <select value={evalCount} disabled={running} onChange={(event) => setEvalCount(Number(event.target.value))}>
            {EVAL_COUNTS.map((n) => <option key={n} value={n}>{n} preguntas</option>)}
          </select>
        </label>
        <button type="button" className="primary" disabled={running} onClick={() => { if (window.confirm(`Se hacen hasta ${evalCount} preguntas reales a la IA y otro tanto de juicios, con el crédito de Anthropic. Se puede pausar. ¿Seguimos?`)) run(evalCount, true); }}><Play size={15} /> Evaluar</button>
      </div>
      {summary && (
        <div className="training-list" role="status">
          <strong>Resultado: {summary.pct} % correctas · {summary.pctServe} % le sirven al cliente (correctas + parciales)</strong>
          <p className="muted small">{summary.total} preguntas · {summary.correcta} correctas · {summary.parcial} parciales · {summary.incorrecta} incorrectas · {summary.sinDato} sin dato</p>
          <ul>
            {summary.byIntent.map((entry) => <li key={entry.label}>{entry.label}: {entry.pct} % ({entry.n})</li>)}
          </ul>
        </div>
      )}
      {history.length > 0 && (
        <details>
          <summary className="muted small">Evaluaciones anteriores ({history.length}) · solo en este navegador</summary>
          <ul className="muted small">{history.map((entry) => <li key={entry.at}>{when(entry.at)}: {entry.pct} % correctas, {entry.pctServe} % sirven ({entry.total} preguntas, {(entry.tokens || 0).toLocaleString("es-AR")} tokens)</li>)}</ul>
        </details>
      )}
      {usage.input > 0 && <p className="muted small">Usado en esta prueba: {usage.input.toLocaleString("es-AR")} tokens de entrada y {usage.output.toLocaleString("es-AR")} de salida (el gasto exacto se ve en la consola de Anthropic → Usage).</p>}
      {teach && <TeachForm key={teach.question} supabase={supabase} initial={teach} onSaved={saved} onCancel={() => setTeach(null)} />}
      {conflicts && (
        <div className="training-list">
          <strong>Respuestas que no coinciden ({conflicts.length}) · mismo producto y tema, con números distintos en Mercado Libre</strong>
          {conflicts.length === 0 && <p className="muted small">No encontré respuestas con números distintos (o ya enseñaste la correcta).</p>}
          {conflicts.map((entry) => (
            <article key={entry.id} className="training-row">
              <span className="muted small">{entry.titles.join(" · ")}</span>
              <strong>{entry.product} · {entry.intent}</strong>
              {entry.options.map((option) => (
                <div key={option.signature} className="training-option">
                  <p>{option.text}</p>
                  <span className="muted small">Lo respondimos así {option.uses} veces · </span>
                  <button type="button" className="link-button" onClick={() => { setTeachingId(entry.id); setTeach({ question: entry.question, product: entry.product, answer: option.text }); }}><GraduationCap size={14} /> Esta es la correcta</button>
                </div>
              ))}
              <span className="muted small">Si ninguna está bien, elegí la más cercana y corregila antes de guardar.</span>
            </article>
          ))}
        </div>
      )}
      {drafts && (
        <div className="training-list">
          <strong>Respuestas redactadas con IA ({drafts.length}) · juntan lo que respondió el equipo, sin agregar datos</strong>
          <p className="muted small">«Clara»: se puede aprobar. «Conflicto»: el equipo se contradice, elegí vos la correcta. «Insuficiente»: no alcanza para contestar.</p>
          {drafts.some((entry) => entry.state === "clara") && <button type="button" className="primary" onClick={approveDrafts}>Aprobar las {drafts.filter((entry) => entry.state === "clara").length} claras</button>}
          {drafts.map((entry) => (
            <article key={entry.id} className="training-row">
              <span className="muted small">{entry.intent} · {entry.total} respuestas del equipo · <em className={entry.state === "clara" ? "badge ok" : "badge warn"}>{entry.state === "clara" ? "Clara" : entry.state === "conflicto" ? "Conflicto" : "Insuficiente"}</em></span>
              <strong>{entry.product}</strong>
              {entry.answer ? <p>{entry.answer}</p> : null}
              {entry.note ? <span className="muted small">{entry.note}</span> : null}
              <details><summary className="muted small">Ver lo que respondió el equipo</summary>{entry.pairs.map((pair, index) => <p key={index} className="small">• {pair.answer}</p>)}</details>
              <button type="button" className="link-button" onClick={() => { setTeachingId(entry.id); setTeach({ question: entry.question, product: entry.product, answer: entry.answer || entry.pairs[0]?.answer || "" }); }}><GraduationCap size={14} /> Revisar y aprobar</button>
            </article>
          ))}
        </div>
      )}
      {suggested && (
        <div className="training-list">
          <strong>Respuestas sugeridas ({suggested.length}) · lo que más repetimos en Mercado Libre, sin costo</strong>
          {suggested.length === 0 && <p className="muted small">No hay más sugeridas por ahora.</p>}
          {suggested.length > 1 && <button type="button" className="primary" onClick={approveAll}>Aprobar las {suggested.length} sugeridas</button>}
          {suggested.map((entry) => (
            <article key={entry.id} className="training-row">
              <span className="muted small">{entry.title}</span>
              <strong>{entry.product} · {entry.question}</strong>
              <p>{entry.answer}</p>
              <span className="muted small">Lo respondimos así en {entry.uses} de {entry.total} preguntas{entry.titles?.length > 1 ? ` (en ${entry.titles.length} variantes del producto)` : ""}</span>
              <button type="button" className="link-button" onClick={() => { setTeachingId(entry.id); setTeach({ question: entry.question, product: entry.product, answer: entry.answer }); }}><GraduationCap size={14} /> Revisar y aprobar</button>
            </article>
          ))}
        </div>
      )}
      <div className="training-list">
        {rows.map((row) => (
          <article key={row.id} className="training-row">
            <span className="muted small">{row.intent?.label} · {row.title || "Publicación sin título"}{row.verdict && <> · <em className={VERDICT_CLASS[row.verdict]}>{VERDICT_LABEL[row.verdict]}</em>{row.reason ? ` · ${row.reason}` : ""}</>}</span>
            <strong>{row.question}</strong>
            <div className="training-compare">
              <div><span className="muted small">Lo que respondimos</span><p>{realAnswer(row)}</p></div>
              <div><span className="muted small">Lo que dijo la IA</span><p>{row.ai}</p></div>
            </div>
            <button type="button" className="link-button" onClick={() => setTeach({ question: row.question, product: "", answer: realAnswer(row) })}><GraduationCap size={14} /> Enseñarle la nuestra</button>
          </article>
        ))}
      </div>
    </section>
    </>
  );
}
