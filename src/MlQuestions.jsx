import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, MessageCircleQuestion, RefreshCw, Search, Send, Sparkles } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { AccountTag } from "./MlAccountTag.jsx";
import { Empty } from "./ui-primitives";
import { useLiveTables } from "./hooks/useLiveTables.js";
import { loadReplyKnowledge } from "./reply-knowledge.mjs";
import { MAX_ANSWER, PENDING_TABLE, ago, answerProblems, filterQuestions, isLate, listingContext, listingUrl } from "./ml-question-rules.mjs";

// Canales online → Mercado Libre → Preguntas (04/12, hoja de ruta: «responder preguntas desde la app, sin ir a
// Administrado; todas juntas; las atiende Brenda»). Las preguntas sin responder de las 6 cuentas, con su publicación,
// un cuadro para responder, «Sugerir respuesta» (Poli: lo que más repetimos en ML + lo enseñado + la publicación) y
// «Responder», que la manda a Mercado Libre con la cuenta dueña (lib/ml-questions.mjs). Al responder desaparece de la
// lista y de la campanita. Nada se manda solo.

const money = (value, currency) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: currency || "ARS", maximumFractionDigits: 0 }) : "");
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

/** Contexto para «Sugerir respuesta»: la publicación, lo ya respondido en ella y el conocimiento del asistente. */
async function suggestionContext(supabase, row, item) {
  let past = [];
  let description = "";
  if (supabase && row.item_id) {
    try {
      const { data } = await supabase.from("ml_questions").select("question,answer").eq("item_id", row.item_id).order("answered_at", { ascending: false }).limit(8);
      past = data || [];
    } catch { /* sigue sin lo ya respondido */ }
    try {
      const { data } = await supabase.from("ml_items").select("description").eq("id", row.item_id).maybeSingle();
      description = data?.description || "";
    } catch { /* sigue sin la descripción */ }
  }
  let knowledge = "";
  try { knowledge = await loadReplyKnowledge(supabase, `${row.question} ${item?.title || ""}`); } catch { knowledge = ""; }
  return [listingContext({ ...(item || {}), description }, past), knowledge].filter(Boolean).join("\n\n");
}

export function QuestionCard({ row, item, nickname, supabase, session, onAnswered }) {
  const [text, setText] = useState("");
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const problems = text.trim() ? answerProblems(text) : [];
  const late = isLate(row.asked_at);
  const link = listingUrl(item, row.item_id);

  async function suggest() {
    setBusy("sugerir");
    setError("");
    try {
      const context = await suggestionContext(supabase, row, item);
      const response = await adminFetch({ action: "assistant", mode: "ml-pregunta", question: row.question, contextParts: [{ module: "mercadolibre", text: context }], today: today() }, session?.access_token);
      const result = await readJson(response);
      if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo sugerir una respuesta.");
      setText(String(result.draft || "").slice(0, MAX_ANSWER));
      setReview(result.review || "");
    } catch (suggestError) {
      setError(suggestError.message || "No se pudo sugerir una respuesta.");
    }
    setBusy("");
  }

  async function send() {
    const found = answerProblems(text);
    if (found.length) { setError(found[0]); return; }
    setBusy("responder");
    setError("");
    try {
      const response = await adminFetch({ action: "ml-preguntas", op: "answer", questionId: row.id, sellerId: row.seller_id, text: text.trim() }, session?.access_token);
      const result = await readJson(response);
      if (response.status === 409 && result.answered) { onAnswered(row.id, result.error); return; }
      if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo responder.");
      onAnswered(row.id, "");
    } catch (sendError) {
      setError(sendError.message || "No se pudo responder.");
      setBusy("");
    }
  }

  const counterClass = text.trim().length > MAX_ANSWER ? "ml-q-count over" : "ml-q-count";
  return (
    <li className={`ml-q-card${late ? " late" : ""}`}>
      <div className="ml-q-item">
        {item?.thumbnail ? <img src={item.thumbnail} alt="" width="56" height="56" loading="lazy" /> : <span className="ml-q-noimg" aria-hidden="true"><MessageCircleQuestion size={22} /></span>}
        <div className="ml-q-item-text">
          {link ? <a href={link} target="_blank" rel="noreferrer"><strong>{item?.title || row.item_id}</strong></a> : <strong>{item?.title || row.item_id || "Publicación"}</strong>}
          <span className="ml-q-meta">
            <AccountTag name={nickname[row.seller_id] || row.seller_id} />
            {item?.sku ? <span className="ml-q-sku">SKU {item.sku}</span> : item ? <span className="badge warn">Sin SKU</span> : null}
            {link && <a className="ml-q-open" href={link} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Ver publicación</a>}
            {money(item?.price, item?.currency) && <span>{money(item.price, item.currency)}</span>}
            {typeof item?.available_quantity === "number" && <span>Stock {item.available_quantity}</span>}
            {item?.status && item.status !== "active" && <span className="badge warn">{item.status === "paused" ? "Pausada" : item.status}</span>}
          </span>
        </div>
      </div>
      <div className="ml-q-question">
        <p>{row.question}</p>
        <small className={late ? "ml-q-late" : "muted"}>{ago(row.asked_at) || "sin fecha"}{late ? " · más de 24 h sin respuesta" : ""}</small>
      </div>
      <label className="ml-q-answer">
        <textarea aria-label={`Respuesta a: ${row.question.slice(0, 80)}`} rows={3} value={text} maxLength={MAX_ANSWER + 200} placeholder="Escribí la respuesta o tocá «Sugerir respuesta»" onChange={(event) => { setText(event.target.value); setError(""); }} disabled={busy === "responder"} />
      </label>
      {review && <p className="ml-q-review"><strong>Para revisar:</strong> {review}</p>}
      {problems.length > 0 && <ul className="ml-q-problems">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {error && <p className="ml-q-error" role="alert">{error}</p>}
      <div className="ml-q-actions">
        <span className={counterClass}>{text.trim().length} / {MAX_ANSWER}</span>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={suggest}><Sparkles size={15} /> {busy === "sugerir" ? "Pensando…" : "Sugerir respuesta"}</button>
        <button type="button" className="primary" disabled={Boolean(busy) || !text.trim() || problems.length > 0} onClick={send}><Send size={15} /> {busy === "responder" ? "Enviando…" : "Responder"}</button>
      </div>
    </li>
  );
}

export function MlQuestions({ supabase, session, seller = "", nickname: boardNicknames = {} }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [order, setOrder] = useState("viejas");
  const [onlyLate, setOnlyLate] = useState(false);
  const [done, setDone] = useState([]);
  const [tick, setTick] = useState(0);

  const load = useCallback(async (op = "list") => {
    if (!session) { setData({ rows: [], items: {}, nicknames: {}, needsTable: false, errors: [] }); return; }
    if (op === "refresh") setBusy(true);
    try {
      const response = await adminFetch({ action: "ml-preguntas", op }, session?.access_token);
      const result = await readJson(response);
      if (!response.ok || !result.ok) throw new Error(result.error || "No se pudieron leer las preguntas.");
      setData(result);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "No se pudieron leer las preguntas.");
      setData((current) => current || { rows: [], items: {}, nicknames: {}, needsTable: false, errors: [] });
    }
    setBusy(false);
  }, [session]);

  useEffect(() => { load("list"); }, [load, tick]);
  // Llega una pregunta nueva (o la responden desde ML): la lista se actualiza sola.
  useLiveTables(supabase, [PENDING_TABLE], () => setTick((value) => value + 1), { delay: 2500, minInterval: 20000, enabled: Boolean(supabase && session && data && !data.needsTable), name: "ml-preguntas" });

  const nickname = useMemo(() => ({ ...(data?.nicknames || {}), ...boardNicknames }), [data, boardNicknames]);
  const rows = useMemo(() => {
    const list = filterQuestions(data?.rows || [], { seller, text, order, items: data?.items || {} });
    return onlyLate ? list.filter((row) => isLate(row.asked_at)) : list;
  }, [data, seller, text, order, onlyLate]);
  const total = (data?.rows || []).filter((row) => !seller || String(row.seller_id) === String(seller));
  const lateCount = total.filter((row) => isLate(row.asked_at)).length;

  function answered(id, note) {
    setData((current) => (current ? { ...current, rows: current.rows.filter((row) => row.id !== id) } : current));
    setDone((list) => [{ id, note }, ...list].slice(0, 5));
  }

  if (data === null) return <div className="ml-skeleton" role="status" aria-label="Cargando preguntas"><i /><i /><i /></div>;
  return (
    <section className="panel ml-questions">
      <div className="panel-head">
        <div>
          <h2>Preguntas sin responder</h2>
          <p className="muted small">{total.length ? `${total.length} ${total.length === 1 ? "pregunta" : "preguntas"}${lateCount ? ` · ${lateCount} con más de 24 h` : ""}.` : "Todas respondidas."} Responder rápido sube las ventas y cuida la reputación.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => load("refresh")}><RefreshCw size={15} /> {busy ? "Actualizando…" : "Actualizar"}</button>
        </div>
      </div>
      {data.needsTable && <div className="system-message ml-q-notice">Falta activar el guardado de preguntas en la base: por ahora se leen en vivo de Mercado Libre y no hay aviso en la campanita. Se puede responder igual.</div>}
      {error && <div className="system-message error">{error}</div>}
      {(data.errors || []).length > 0 && <div className="system-message error">No se pudo leer: {data.errors.slice(0, 2).join(" · ")}</div>}
      {done.map((entry) => <div key={entry.id} className={`system-message${entry.note ? " error" : ""}`}>{entry.note || "Respondida. Ya se ve en Mercado Libre."}</div>)}
      <div className="list-toolbar ml-q-toolbar">
        <label className="search"><Search size={15} /><input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar en la pregunta o la publicación" aria-label="Buscar pregunta" /></label>
        <div className="ml-q-filters">
          <label className="check-row"><input type="checkbox" checked={onlyLate} onChange={(event) => setOnlyLate(event.target.checked)} /> Solo más de 24 h</label>
          <label className="ml-q-order">Orden
            <select value={order} onChange={(event) => setOrder(event.target.value)}>
              <option value="viejas">Más viejas primero</option>
              <option value="nuevas">Más nuevas primero</option>
            </select>
          </label>
        </div>
      </div>
      {rows.length === 0 ? <Empty text={total.length ? "Ninguna pregunta coincide con el filtro." : "No hay preguntas sin responder. 👌"} /> : (
        <ul className="ml-q-list">
          {rows.map((row) => <QuestionCard key={row.id} row={row} item={data.items?.[row.item_id]} nickname={nickname} supabase={supabase} session={session} onAnswered={answered} />)}
        </ul>
      )}
    </section>
  );
}
