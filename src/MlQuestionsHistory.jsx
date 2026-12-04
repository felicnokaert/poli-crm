import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Search } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { AccountTag } from "./MlAccountTag.jsx";
import { Empty } from "./ui-primitives";
import { listingUrl } from "./ml-question-rules.mjs";
import { HISTORY_MAX_PAGES, RANGES, STATUSES, rangeDates, responderLabel, shortDate } from "./ml-question-history.mjs";

// Mercado Libre → Preguntas → Historial (04/12, pedido de Felipe): todas las preguntas (respondidas en Mercado Libre, en
// Administrado o desde la app, y las que siguen sin responder) con filtros por fecha, cuenta, publicación o SKU,
// estado, quién respondió y texto. Paginado de a 25 (op 'history' de lib/ml-questions.mjs). Solo lee.

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

function HistoryRow({ row, item, nickname }) {
  const link = listingUrl(item, row.item_id);
  const pending = row.status === "pendiente";
  return (
    <li className={`ml-qh-row${pending ? " pending" : ""}`}>
      <div className="ml-qh-top">
        <AccountTag name={nickname[row.seller_id] || row.seller_id} />
        {link ? <a href={link} target="_blank" rel="noreferrer" className="ml-qh-title">{item?.title || row.item_id} <ExternalLink size={12} /></a> : <span className="ml-qh-title">{item?.title || row.item_id || "Publicación"}</span>}
        {item?.sku && <span className="ml-q-sku">SKU {item.sku}</span>}
      </div>
      <p className="ml-qh-question"><strong>P:</strong> {row.question}</p>
      {row.answer ? <p className="ml-qh-answer"><strong>R:</strong> {row.answer}</p> : null}
      <p className="ml-qh-meta muted small">
        <span>Preguntó {shortDate(row.asked_at) || "sin fecha"}</span>
        {row.answered_at && <span>Respondida {shortDate(row.answered_at)}</span>}
        <span className={`badge${pending ? " warn" : row.via === "app" ? " ok" : ""}`}>{pending ? "Sin responder" : row.via === "app" ? `Desde la app · ${responderLabel(row)}` : "En Mercado Libre"}</span>
      </p>
    </li>
  );
}

export function MlQuestionsHistory({ session, seller: boardSeller = "", nickname = {} }) {
  const [range, setRange] = useState("7dias");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [seller, setSeller] = useState(boardSeller || "");
  const [item, setItem] = useState("");
  const [status, setStatus] = useState("todas");
  const [by, setBy] = useState("");
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Lo que se escribe (publicación/SKU y texto) se busca un rato después de dejar de tipear.
  const [typed, setTyped] = useState({ item: "", text: "" });
  useEffect(() => {
    const timer = setTimeout(() => setTyped((current) => (current.item === item && current.text === text ? current : { item, text })), 450);
    return () => clearTimeout(timer);
  }, [item, text]);
  useEffect(() => { setSeller(boardSeller || ""); }, [boardSeller]);
  // La página vuelve a la 1 cuando cambia cualquier filtro (sin una lectura de más).
  const filterKey = JSON.stringify([range, fromDay, toDay, seller, status, by, typed.item, typed.text]);
  const [paging, setPaging] = useState({ key: filterKey, page: 0 });
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (update) => setPaging({ key: filterKey, page: typeof update === "function" ? update(page) : update });

  const filters = useMemo(() => ({ ...rangeDates(range, Date.now(), { from: fromDay, to: toDay }), seller, item: typed.item, status, by, text: typed.text, page }), [range, fromDay, toDay, seller, typed, status, by, page]);

  const load = useCallback(async () => {
    if (!session) { setResult({ rows: [], total: 0, items: {}, responders: [], pageSize: 25 }); return; }
    setBusy(true);
    try {
      const response = await adminFetch({ action: "ml-preguntas", op: "history", filters }, session?.access_token);
      const body = await readJson(response);
      if (!response.ok || !body.ok) throw new Error(body.error || "No se pudo leer el historial.");
      setResult(body);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "No se pudo leer el historial.");
    }
    setBusy(false);
  }, [session, filters]);
  useEffect(() => { load(); }, [load]);

  const accounts = Object.entries(nickname).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const responders = result?.responders || [];
  const pageSize = result?.pageSize || 25;
  const pages = Math.min(HISTORY_MAX_PAGES, Math.max(1, Math.ceil((result?.total || 0) / pageSize)));
  const rows = result?.rows || [];

  return (
    <div className="ml-qh">
      <div className="panel-head">
        <div>
          <h2>Historial de preguntas</h2>
          <p className="muted small">{result ? `${(result.total || 0).toLocaleString("es-AR")} ${result.total === 1 ? "pregunta" : "preguntas"} con estos filtros.` : "Buscando…"} Incluye lo respondido en Mercado Libre, en Administrado y desde la app.</p>
        </div>
      </div>
      <div className="ml-qh-filters">
        <label>Fecha
          <select value={range} onChange={(event) => setRange(event.target.value)}>
            {RANGES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        {range === "fechas" && <>
          <label>Desde<input type="date" value={fromDay} onChange={(event) => setFromDay(event.target.value)} /></label>
          <label>Hasta<input type="date" value={toDay} onChange={(event) => setToDay(event.target.value)} /></label>
        </>}
        <label>Cuenta
          <select value={seller} onChange={(event) => setSeller(event.target.value)}>
            <option value="">Todas</option>
            {accounts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>Estado
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            {STATUSES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <label>Quién respondió
          <select value={by} onChange={(event) => setBy(event.target.value)}>
            <option value="">Cualquiera</option>
            <option value="app">Desde la app (todos)</option>
            {responders.map((email) => <option key={email} value={email}>{responderLabel({ by: email })}</option>)}
            <option value="ml">En Mercado Libre / Administrado</option>
          </select>
        </label>
        <label>Publicación o SKU<input type="search" value={item} onChange={(event) => setItem(event.target.value)} placeholder="MLA…, SKU o título" /></label>
        <label className="search ml-qh-text"><Search size={15} /><input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar en preguntas y respuestas" aria-label="Buscar en preguntas y respuestas" /></label>
      </div>
      {result?.needsTable && <div className="system-message ml-q-notice">Falta activar el guardado de preguntas en la base: las «sin responder» y «quién respondió desde la app» aparecen cuando se active.</div>}
      {error && <div className="system-message error" role="alert">{error}</div>}
      {result === null ? <div className="ml-skeleton" role="status" aria-label="Cargando historial"><i /><i /><i /></div>
        : rows.length === 0 ? <Empty text="No hay preguntas con estos filtros." />
          : <ul className={`ml-qh-list${busy ? " loading" : ""}`}>{rows.map((row) => <HistoryRow key={row.id} row={row} item={result.items?.[row.item_id]} nickname={nickname} />)}</ul>}
      {result && result.total > pageSize && (
        <div className="ml-qh-pager">
          <button type="button" className="secondary" disabled={busy || page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft size={15} /> Anterior</button>
          <span className="muted small">Página {page + 1} de {pages}{(result.total || 0) > pages * pageSize ? " (achicá el rango para ver más)" : ""}</span>
          <button type="button" className="secondary" disabled={busy || page + 1 >= pages} onClick={() => setPage((value) => value + 1)}>Siguiente <ChevronRight size={15} /></button>
        </div>
      )}
    </div>
  );
}
