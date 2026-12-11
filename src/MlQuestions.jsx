import { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Check, ExternalLink, MessageCircleQuestion, RefreshCw, Repeat, Search, Send, Sparkles, Trash2, X } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { AccountTag } from "./MlAccountTag.jsx";
import { Empty } from "./ui-primitives";
import { OfflineNotice } from "./StateNotice.jsx";
import { useLiveTables } from "./hooks/useLiveTables.js";
import { loadReplyKnowledge } from "./reply-knowledge.mjs";
import { matchRule } from "./ml-keyword-replies.mjs";
import { KeywordRulesEditor } from "./MlKeywordRules.jsx";
import { MAX_ANSWER, PENDING_TABLE, ago, answerPermissionMessage, answerProblems, filterQuestions, isLate, isVeryOld, listingUrl, readOnlyNotice, withSignature } from "./ml-question-rules.mjs";
import { listingContext } from "./assistant-answer.mjs";
import { answerKey, draftWarnings, editedMuch, repeatedAnswer, suggestionFeedback, suggestionPrompt, withoutBlocked } from "./ml-question-suggest.mjs";
import { isChannelAdmin } from "./user-channels.mjs";
import { loadSuggestionData } from "./ml-question-data.js";
import { MlQuestionsHistory } from "./MlQuestionsHistory.jsx";

// Canales online → Mercado Libre → Preguntas (04/12, hoja de ruta: «responder preguntas desde la app, sin ir a
// Administrado; todas juntas; las atiende Brenda»). Las preguntas sin responder de las 6 cuentas, con su publicación,
// un cuadro para responder, «Sugerir respuesta» (Poli: lo que más repetimos en ML + lo enseñado + la publicación) y
// «Responder», que la manda a Mercado Libre con la cuenta dueña (lib/ml-questions.mjs). Al responder desaparece de la
// lista y de la campanita. Nada se manda solo.

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

/**
 * «Sugerir» (04/12, ilimitado): primero una respuesta nuestra ya usada 3+ veces para una pregunta parecida (en esta
 * publicación o en el mismo SKU), al instante y sin IA. Si no hay (o la descartaron), Poli redacta con lo ya respondido,
 * la ficha técnica, la publicación y el envío (src/ml-question-suggest.mjs).
 */
async function buildSuggestion({ supabase, session, row, item, skipRepeated, rejected = [], nickname = "", blocked = [], rules = [] }) {
  // 11/12: primero la respuesta por palabra clave que armó un administrador (igual se aprueba con «Usar»).
  const rule = skipRepeated ? null : matchRule(row.question, rules);
  if (rule) {
    const signed = withSignature(rule.respuesta, nickname).slice(0, MAX_ANSWER);
    return { source: "regla", text: signed, original: rule.respuesta, rule: rule.palabras.join(", "), review: "", warnings: draftWarnings(rule.respuesta, row.question, item), taught: [] };
  }
  const data = await loadSuggestionData(supabase, row, item);
  // 6/12: las marcadas «Esta respuesta está mal» no se proponen ni van de ejemplo a Poli.
  const keys = new Set(blocked);
  const sameItem = withoutBlocked(data.sameItem, keys);
  const sameProduct = withoutBlocked(data.sameProduct, keys);
  // 6/12 (Felipe): toda sugerencia termina con «Saludos, <empresa de la cuenta>» (src/ml-question-rules.mjs withSignature).
  const sign = (text) => withSignature(text, nickname).slice(0, MAX_ANSWER);
  if (!skipRepeated) {
    const repeated = repeatedAnswer(row.question, { sameItem, sameProduct });
    if (repeated) return { source: "repetida", text: sign(repeated.text), original: repeated.text, count: repeated.count, scope: repeated.scope, review: "", warnings: draftWarnings(repeated.text, row.question, data.item), taught: [] };
  }
  let knowledge = { text: "", taught: [] };
  try { knowledge = await loadReplyKnowledge(supabase, `${row.question} ${data.item?.title || ""}`, { withSources: true }); } catch { knowledge = { text: "", taught: [] }; }
  const context = suggestionPrompt({ item: data.item, question: row.question, sameItem, sameProduct, ficha: data.ficha, listing: listingContext({ ...data.item, title: "" }), knowledge: knowledge?.text || "", rejected });
  const response = await adminFetch({ action: "assistant", mode: "ml-pregunta", question: row.question, contextParts: [{ module: "mercadolibre", text: context }], today: today() }, session?.access_token);
  const result = await readJson(response);
  if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo sugerir una respuesta.");
  const raw = String(result.draft || "").trim();
  if (!raw) throw new Error("Poli no devolvió una respuesta. Probá de nuevo.");
  return { source: "ia", text: sign(raw), original: raw, review: result.review || "", warnings: draftWarnings(raw, row.question, data.item), ficha: data.ficha?.title || "", taught: knowledge?.taught || [] };
}

/** «Usar» / «No usar» quedan en assistant_feedback para que Poli aprenda. Si falla, no frena nada. */
async function recordFeedback(supabase, payload) {
  if (!supabase?.from) return;
  try { await supabase.from("assistant_feedback").insert(suggestionFeedback(payload)); } catch { /* sin conexión: no se anota */ }
}

/**
 * Cuadro con la sugerencia: «Usar» la copia al cuadro de respuesta, «No usar» la cierra (y Poli lo anota).
 * 6/12 (Felipe): «Esta respuesta está mal: no usarla» la bloquea para todos (no vuelve a sugerirse) y, si Poli se
 * apoyó en algo enseñado (assistant_knowledge), un administrador puede borrarlo ahí mismo.
 */
export function SuggestionBox({ suggestion, onUse, onDiscard, onWrong, canDeleteTaught = false, onDeleteTaught }) {
  const repeated = suggestion.source === "repetida";
  const [confirm, setConfirm] = useState(false);
  const taught = suggestion.taught || [];
  return (
    <div className={`ml-q-suggestion${repeated ? " repeated" : ""}`} role="region" aria-label="Respuesta sugerida">
      <p className="ml-q-suggestion-head">
        {repeated ? <Repeat size={14} /> : <Sparkles size={14} />}
        <strong>{suggestion.source === "regla" ? "Respuesta por palabra clave" : repeated ? `Respuesta que ya usamos ${suggestion.count} veces` : "Sugerencia de Poli"}</strong>
        <span className="muted small">{suggestion.source === "regla" ? `coincide con «${suggestion.rule}» · revisala antes de mandar` : repeated ? (suggestion.scope === "publicacion" ? "en esta publicación" : "en el mismo producto") : suggestion.ficha ? `con la ficha «${suggestion.ficha}»` : "revisala antes de mandar"}</span>
      </p>
      <p className="ml-q-suggestion-text">{suggestion.text}</p>
      {suggestion.review && <p className="ml-q-review"><strong>Para revisar:</strong> {suggestion.review}</p>}
      {(suggestion.warnings || []).map((warning) => <p key={warning} className="ml-q-review">{warning}</p>)}
      {suggestion.wrongNote && <p className="ml-q-review" role="status">{suggestion.wrongNote}</p>}
      {canDeleteTaught && taught.length > 0 && (
        <div className="ml-q-taught">
          <p className="muted small">Poli se apoyó en esto que se le enseñó:</p>
          <ul>
            {taught.map((entry) => (
              <li key={entry.id}>
                <span><strong>{entry.product || "General"}</strong>{/^ia-/.test(entry.by || "") ? <> <span className="badge warn">aprendido solo, sin revisar</span></> : null} {String(entry.answer || "").slice(0, 220)}</span>
                <button type="button" className="danger-link" onClick={() => onDeleteTaught?.(entry)}><Trash2 size={13} /> Borrar lo enseñado</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted small ml-q-learn">Lo que elijas le enseña a Poli qué sirve.</p>
      <div className="ml-q-suggestion-actions">
        <button type="button" className="primary" onClick={onUse}><Check size={15} /> Usar</button>
        <button type="button" className="secondary" onClick={onDiscard}><X size={15} /> No usar</button>
        {onWrong && !suggestion.wrongDone && (confirm
          ? <span className="ml-q-wrong-confirm" role="group" aria-label="Confirmar">
              <span className="small">¿Seguro? No se va a sugerir más.</span>
              <button type="button" className="danger-link" onClick={() => { setConfirm(false); onWrong(); }}>Sí, no usarla</button>
              <button type="button" className="secondary" onClick={() => setConfirm(false)}>Cancelar</button>
            </span>
          : <button type="button" className="danger-link" onClick={() => setConfirm(true)}><Ban size={14} /> Esta respuesta está mal: no usarla</button>)}
      </div>
    </div>
  );
}

/**
 * 5/12 (Felipe: «en vez del precio, un botón para ir a la publicación con nombre y SKU»): la publicación es un botón
 * grande que abre Mercado Libre en otra pestaña, con foto, nombre y SKU.
 */
export function ListingButton({ item, row, link }) {
  const title = item?.title || row?.item_id || "Publicación";
  const body = (
    <>
      {item?.thumbnail ? <img src={item.thumbnail} alt="" width="56" height="56" loading="lazy" /> : <span className="ml-q-noimg" aria-hidden="true"><MessageCircleQuestion size={22} /></span>}
      <span className="ml-q-item-text">
        <strong>{title}</strong>
        <span className="ml-q-go-line">
          {item?.sku ? <span className="ml-q-sku">SKU {item.sku}</span> : item ? <span className="badge warn">Sin SKU</span> : null}
          {link && <span className="ml-q-open"><ExternalLink size={13} /> Ir a la publicación</span>}
        </span>
      </span>
    </>
  );
  return link
    ? <a className="ml-q-item ml-q-go" href={link} target="_blank" rel="noreferrer" aria-label={`Ir a la publicación: ${title}${item?.sku ? `, SKU ${item.sku}` : ""} (abre Mercado Libre)`}>{body}</a>
    : <div className="ml-q-item">{body}</div>;
}

export function QuestionCard({ row, item, nickname, supabase, session, onAnswered, blocked = [], onBlocked, permission = null, rules = [] }) {
  const [text, setText] = useState("");
  const [suggestion, setSuggestion] = useState(null);
  const [skipRepeated, setSkipRepeated] = useState(false);
  const [rejected, setRejected] = useState([]);
  const [used, setUsed] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const problems = text.trim() ? answerProblems(text) : [];
  const late = isLate(row.asked_at);
  const link = listingUrl(item, row.item_id);

  async function suggest() {
    setBusy("sugerir");
    setError("");
    try {
      setSuggestion(await buildSuggestion({ supabase, session, row, item, skipRepeated, rejected, nickname: nickname[row.seller_id] || "", blocked, rules }));
    } catch (suggestError) {
      setError(suggestError.message || "No se pudo sugerir una respuesta.");
    }
    setBusy("");
  }

  function applySuggestion() {
    setText(suggestion.text);
    setUsed(suggestion);
    setSuggestion(null);
    setError("");
  }

  // «No usar»: queda anotado y el próximo «Sugerir» no la repite (si era una «ya usada», le pide a Poli una nueva).
  function discardSuggestion() {
    if (suggestion?.source === "repetida") setSkipRepeated(true);
    if (suggestion?.text) setRejected((list) => [...list, suggestion.text].slice(-3));
    recordFeedback(supabase, { question: row.question, item, suggestion, vote: "no-usada" });
    setSuggestion(null);
  }

  // 6/12: «Esta respuesta está mal: no usarla». Se bloquea en el servidor (para todos) y se anota para Poli.
  async function markWrong() {
    const current = suggestion;
    if (!current) return;
    const original = current.original || current.text;
    try {
      const response = await adminFetch({ action: "ml-preguntas", op: "block-answer", text: original, itemId: row.item_id, question: row.question, source: current.source }, session?.access_token);
      const result = await readJson(response);
      if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo marcar.");
      onBlocked?.(result.blocked || [answerKey(original)]);
      recordFeedback(supabase, { question: row.question, item, suggestion: current, vote: "mal" });
      if (current.source === "repetida") setSkipRepeated(true);
      setRejected((list) => [...list, original].slice(-3));
      const hint = (current.taught || []).length && isChannelAdmin(session?.user?.email) ? " Si lo enseñado de arriba está mal, borralo." : "";
      setSuggestion({ ...current, wrongDone: true, wrongNote: `Listo: esta respuesta no se va a sugerir más.${hint}` });
    } catch (markError) {
      setError(markError.message || "No se pudo marcar la respuesta.");
    }
  }

  async function deleteTaught(entry) {
    if (!supabase?.from || !entry?.id) return;
    try {
      const { error: deleteError } = await supabase.from("assistant_knowledge").delete().eq("id", entry.id);
      if (deleteError) throw deleteError;
      setSuggestion((current) => (current ? { ...current, taught: (current.taught || []).filter((other) => other.id !== entry.id), wrongNote: "Borrado de lo enseñado." } : current));
    } catch (deleteError) {
      setError(`No se pudo borrar lo enseñado (solo administradores): ${deleteError.message || deleteError}`);
    }
  }

  // 7/12 (Felipe): «esa pregunta está respondida». Mercado Libre la sigue dando como sin responder; se saca a mano.
  async function dismiss() {
    if (typeof window !== "undefined" && !window.confirm("¿Sacarla de la lista? No se manda nada a Mercado Libre: usalo solo si ya la respondieron por otro lado.")) return;
    setBusy("sacar");
    setError("");
    try {
      const response = await adminFetch({ action: "ml-preguntas", op: "dismiss", questionId: row.id }, session?.access_token);
      const result = await readJson(response);
      if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo sacar de la lista.");
      onAnswered(row.id, "Sacada de la lista (ya estaba respondida).");
    } catch (dismissError) {
      setError(dismissError.message || "No se pudo sacar de la lista.");
      setBusy("");
    }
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
      // Aprendizaje: la sugerencia se usó tal cual (+1) o se cambió bastante antes de mandarla (−1, con las dos).
      if (used) recordFeedback(supabase, { question: row.question, item, suggestion: used, vote: editedMuch(used.text, text) ? "editada" : "usada", sent: text.trim() });
      onAnswered(row.id, "");
    } catch (sendError) {
      setError(sendError.message || "No se pudo responder.");
      setBusy("");
    }
  }

  const counterClass = text.trim().length > MAX_ANSWER ? "ml-q-count over" : "ml-q-count";
  return (
    <li className={`ml-q-card${late ? " late" : ""}`}>
      <ListingButton item={item} row={row} link={link} />
      <span className="ml-q-meta">
        <AccountTag name={nickname[row.seller_id] || row.seller_id} />
        {typeof item?.available_quantity === "number" && <span>Stock {item.available_quantity}</span>}
        {item?.status && item.status !== "active" && <span className="badge warn">{item.status === "paused" ? "Pausada" : item.status}</span>}
      </span>
      <div className="ml-q-question">
        <p>{row.question}</p>
        <small className={late ? "ml-q-late" : "muted"}>{ago(row.asked_at) || "sin fecha"}{late ? " · más de 24 h sin respuesta" : ""}</small>
        {isVeryOld(row.asked_at) && <small className="badge warn" title="Mercado Libre la sigue dando como sin responder. Si ya la atendieron por otro lado, tocá «Ya está respondida».">Vieja: revisala en la publicación</small>}
      </div>
      <label className="ml-q-answer">
        <textarea aria-label={`Respuesta a: ${row.question.slice(0, 80)}`} rows={3} value={text} maxLength={MAX_ANSWER + 200} placeholder="Escribí la respuesta o tocá «Sugerir»" onChange={(event) => { setText(event.target.value); setError(""); }} disabled={busy === "responder"} />
      </label>
      {permission?.answer === false && <p className="ml-q-review" role="note">{answerPermissionMessage(nickname[row.seller_id] || row.seller_id, permission)}</p>}
      {suggestion && <SuggestionBox suggestion={suggestion} onUse={applySuggestion} onDiscard={discardSuggestion} onWrong={markWrong} canDeleteTaught={isChannelAdmin(session?.user?.email)} onDeleteTaught={deleteTaught} />}
      {problems.length > 0 && <ul className="ml-q-problems">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {error && <p className="ml-q-error" role="alert">{error}</p>}
      <div className="ml-q-actions">
        <span className={counterClass}>{text.trim().length} / {MAX_ANSWER}</span>
        <button type="button" className="ghost" disabled={Boolean(busy)} onClick={dismiss} title="Si ya la respondieron por otro lado (posventa, WhatsApp, Administrado)"><Check size={15} /> {busy === "sacar" ? "Sacando…" : "Ya está respondida"}</button>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={suggest}><Sparkles size={15} /> {busy === "sugerir" ? "Buscando…" : skipRepeated ? "Pedir a Poli" : "Sugerir"}</button>
        <button type="button" className="primary" disabled={Boolean(busy) || !text.trim() || problems.length > 0} onClick={send}><Send size={15} /> {busy === "responder" ? "Enviando…" : "Responder"}</button>
      </div>
    </li>
  );
}

/** 6/12: aviso de solo lectura con los pasos para habilitar responder (no es un componente interno: va suelto). */
export function ReadOnlyBanner({ abilities, nicknames }) {
  const notice = readOnlyNotice(abilities || {}, nicknames || {});
  if (!notice) return null;
  return (
    <details className="system-message ml-q-notice ml-q-readonly" open={notice.all}>
      <summary><strong>{notice.title}</strong></summary>
      <ol className="small">{notice.steps.map((step) => <li key={step}>{step}</li>)}</ol>
    </details>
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
  const [view, setView] = useState("pendientes");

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

  const tabs = (
    <div className="ml-q-tabs" role="tablist" aria-label="Preguntas">
      <button type="button" role="tab" aria-selected={view === "pendientes"} className={view === "pendientes" ? "active" : ""} onClick={() => setView("pendientes")}>Sin responder{data?.rows?.length ? ` (${total.length})` : ""}</button>
      <button type="button" role="tab" aria-selected={view === "historial"} className={view === "historial" ? "active" : ""} onClick={() => setView("historial")}>Historial</button>
    </div>
  );
  if (view === "historial") return <section className="panel ml-questions">{tabs}<MlQuestionsHistory session={session} seller={seller} nickname={nickname} /></section>;
  // 4/12 (QA por rol): sin sesión no se leyó nada; antes decía «No hay preguntas sin responder 👌».
  if (!session) return <section className="panel ml-questions">{tabs}<OfflineNotice what="Las preguntas de Mercado Libre" /></section>;
  if (data === null) return <div className="ml-skeleton" role="status" aria-label="Cargando preguntas"><i /><i /><i /></div>;
  return (
    <section className="panel ml-questions">
      {tabs}
      <div className="panel-head">
        <div>
          <h2>Preguntas sin responder</h2>
          <p className="muted small">{total.length ? `${total.length} ${total.length === 1 ? "pregunta" : "preguntas"}${lateCount ? ` · ${lateCount} con más de 24 h` : ""}.` : "Todas respondidas."} Responder rápido sube las ventas y cuida la reputación. La lista se relee de Mercado Libre al abrir (si pasaron 3 min), cada 2 h sola y al instante cuando llegan avisos de Mercado Libre.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => load("refresh")}><RefreshCw size={15} /> {busy ? "Actualizando…" : "Actualizar"}</button>
        </div>
      </div>
      <ReadOnlyBanner abilities={data.abilities} nicknames={nickname} />
      {data.canEditRules && <KeywordRulesEditor session={session} rules={data.keywordRules || []} onSaved={(keywordRules) => setData((current) => (current ? { ...current, keywordRules } : current))} />}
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
          {rows.map((row) => <QuestionCard key={row.id} row={row} item={data.items?.[row.item_id]} nickname={nickname} supabase={supabase} session={session} onAnswered={answered} blocked={data.blocked || []} onBlocked={(keys) => setData((current) => (current ? { ...current, blocked: keys } : current))} permission={data.abilities?.[row.seller_id] || null} rules={data.keywordRules || []} />)}
        </ul>
      )}
    </section>
  );
}
