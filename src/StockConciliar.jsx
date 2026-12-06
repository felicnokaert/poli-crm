// Stock → Conciliar (7/12, Felipe: «los stocks los vamos a hacer coincidir»). Por SKU y depósito: app contra Contabilium,
// diferencia en unidades y en USD al costo, causa probable y qué hacer. Lógica en src/stock-reconcile.mjs; decisiones,
// reconteo y exactitud semanal en lib/stock-conciliar.mjs (action 'stock-conciliar'). Nada se escribe en Contabilium.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { CAUSES, CAUSE_IDS, DEPOTS, accuracySnapshot, adjustmentsCsv, buildReconcile, causeCounts, filterReconcile, formulaText } from "./stock-reconcile.mjs";

const qty = (value) => (value == null ? "—" : Number(value).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
const usdTxt = (value) => (value == null ? "—" : `USD ${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`);
const shortDate = (at) => (at ? `${at.slice(8, 10)}/${at.slice(5, 7)}` : "—");
const STATE_LABEL = { pendiente: "Pendiente", reconteo: "Reconteo pedido", "decidido-app": "Vale la app", "decidido-contabilium": "Vale Contabilium" };

async function call(body) {
  const response = await adminFetch({ action: "stock-conciliar", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function downloadCsv(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

// Una fila: números, fórmula, causa y acciones (decidir con nota y pedir reconteo).
function ReconcileRow({ row, canDecide, busy, onDecide, onReconteo, showUsd }) {
  const [note, setNote] = useState(row.decision?.note || "");
  const [open, setOpen] = useState(false);
  const cause = CAUSES[row.cause] || CAUSES["sin-explicar"];
  const others = row.causes.filter((id) => id !== row.cause).map((id) => CAUSES[id]?.label).filter(Boolean);
  return (
    <div className="stock-row stock-row-conciliar" role="row">
      <span>
        <strong>{row.name}</strong><br /><span className="muted small">{row.sku} · {row.depot}</span>
        {row.evidence?.twin ? <><br /><span className="small">Mismo producto que <strong>{row.evidence.twin}</strong></span></> : null}
      </span>
      <span data-label="App">{qty(row.app)}</span>
      <span data-label="Contabilium" className={row.cb < 0 ? "stock-negativo" : ""}>{qty(row.cb)}</span>
      <span data-label="Diferencia"><span className={`badge ${row.diff == null || Math.abs(row.diff) >= 5 ? "danger" : "warn"}`}>{row.diff == null ? "sin conteo" : `${row.diff > 0 ? "+" : ""}${qty(row.diff)}`}</span></span>
      <span data-label="USD en juego">{showUsd ? usdTxt(row.usd) : "—"}</span>
      <span data-label="Causa probable" className="small"><strong>{cause.label}</strong>{others.length ? <span className="muted"><br />también: {others.join(", ")}</span> : null}</span>
      <span data-label="Estado" className="small">{STATE_LABEL[row.state] || row.state}{row.decision?.by && row.state.startsWith("decidido") ? <span className="muted"><br />{row.decision.by.split("@")[0]}</span> : null}</span>
      <span className="stock-conciliar-more">
        <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Cerrar" : "Ver y decidir"}</button>
      </span>
      {open ? (
        <div className="stock-conciliar-detail">
          <p className="small"><strong>Stock de la app:</strong> {formulaText(row)}.{row.countAt ? ` Último conteo físico: ${row.countBy || "sin nombre"}, el ${shortDate(row.countAt)}${row.countDays != null ? ` (hace ${row.countDays} días)` : ""}.` : ""}{row.parts?.remitoNums?.length ? ` Remitos: ${row.parts.remitoNums.slice(0, 5).map((n) => `#${n}`).join(", ")}.` : ""}{row.evidence?.facturado != null ? ` Facturado en Contabilium desde el conteo: ${qty(row.evidence.facturado)}.` : ""}</p>
          <p className="small"><strong>{cause.label}:</strong> {cause.help} <em>Qué hacer: {cause.fix}</em></p>
          {row.decision?.note ? <p className="small muted">Nota: {row.decision.note}</p> : null}
          {row.decision?.reconteoAt ? <p className="small muted">Reconteo pedido el {shortDate(row.decision.reconteoAt)}{row.decision.reconteoBy ? ` por ${row.decision.reconteoBy.split("@")[0]}` : ""}.</p> : null}
          <div className="stock-conciliar-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => onReconteo(row, note)}>Pedir reconteo</button>
            {canDecide ? <>
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nota (opcional): por qué" aria-label={`Nota para ${row.sku}`} maxLength={300} />
              <button type="button" className="secondary" disabled={busy} onClick={() => onDecide(row, "app", note)}>Es correcto el de la app</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => onDecide(row, "contabilium", note)}>Es correcto Contabilium</button>
              {row.decision?.choice ? <button type="button" className="ghost" disabled={busy} onClick={() => onDecide(row, "", note)}>Volver a pendiente</button> : null}
            </> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// 6/12 (Stock → Productos → Diferencias): onlySkus = los SKU que dejan los filtros de arriba (búsqueda, empresa,
// familia) y exclude = los ocultos; hideQuery saca el buscador propio (se usa el de arriba).
export function StockConciliar({ counts, cb, moves, invoiced, costs, names, companies, esQuimico, showUsd = false, today, onlySkus = null, exclude = null, hideQuery = false }) {
  const [store, setStore] = useState({ decisions: {}, accuracy: {}, canDecide: false, loaded: false, error: "" });
  const [filters, setFilters] = useState({ depot: "", cause: "", state: "pendiente", query: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const savedWeek = useRef("");

  const load = useCallback(async () => {
    try { const data = await call({ op: "list" }); setStore({ decisions: data.decisions || {}, accuracy: data.accuracy || {}, canDecide: Boolean(data.canDecide), loaded: true, error: "" }); }
    catch (error) { setStore((current) => ({ ...current, loaded: true, error: error.message || String(error) })); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const resultAll = useMemo(() => buildReconcile({ counts, cb, moves, invoiced, costs, names, companies, esQuimico, decisions: store.decisions, today }), [counts, cb, moves, invoiced, costs, names, companies, esQuimico, store.decisions, today]);
  const result = useMemo(() => {
    const norm = (sku) => String(sku || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!onlySkus && !exclude?.size) return resultAll;
    return { ...resultAll, rows: resultAll.rows.filter((row) => (!onlySkus || onlySkus.has(norm(row.sku))) && !exclude?.has(norm(row.sku))) };
  }, [resultAll, onlySkus, exclude]);
  const byCause = useMemo(() => causeCounts(result.rows.filter((row) => !row.state.startsWith("decidido"))), [result.rows]);
  const filtered = useMemo(() => filterReconcile(result.rows, filters), [result.rows, filters]);
  const paged = usePaged(filtered, 50, `${JSON.stringify(filters)}|${onlySkus?.size ?? ""}`);

  // Foto semanal de la exactitud (la guarda quien puede decidir, una vez por visita y solo con datos completos).
  useEffect(() => {
    if (!store.loaded || !store.canDecide || resultAll.pct == null || !invoiced || savedWeek.current) return;
    savedWeek.current = "yes";
    call({ op: "accuracy", snapshot: accuracySnapshot(resultAll, today) }).then((data) => { if (data.accuracy) setStore((current) => ({ ...current, accuracy: data.accuracy })); }).catch(() => {});
  }, [store.loaded, store.canDecide, resultAll, invoiced, today]);

  const decide = async (row, choice, note) => {
    setBusy(true); setMsg("");
    try {
      const data = await call({ op: "decide", sku: row.sku, slot: row.slot, choice, note, app: row.app, cb: row.cb });
      setStore((current) => ({ ...current, decisions: data.decisions || current.decisions }));
      setMsg(choice ? `${row.sku} en ${row.depot}: ${choice === "app" ? "vale la app (va al CSV de ajustes)" : "vale Contabilium (hay que corregir el conteo)"}.` : `${row.sku} volvió a pendiente.`);
    } catch (error) { setMsg(`No se pudo guardar: ${error.message}`); }
    setBusy(false);
  };
  const reconteo = async (row, note) => {
    setBusy(true); setMsg("");
    try {
      const data = await call({ op: "reconteo", sku: row.sku, slot: row.slot, name: row.name, app: row.app, cb: row.cb, diff: row.diff, usd: row.usd, cause: CAUSES[row.cause]?.label, note });
      setStore((current) => ({ ...current, decisions: data.decisions || current.decisions }));
      setMsg(data.wasNew ? `Listo: le quedó a ${data.to.split("@")[0]} la tarea «Recontar ${row.sku}» en Tareas.` : `Ya había un reconteo pedido de ${row.sku} esta quincena.`);
    } catch (error) { setMsg(`No se pudo pedir el reconteo: ${error.message}`); }
    setBusy(false);
  };
  const setFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const weeks = Object.values(store.accuracy || {}).sort((a, b) => String(a.week).localeCompare(String(b.week))).slice(-8);
  const decidedApp = result.rows.filter((row) => row.state === "decidido-app").length;

  return (
    <div className="stock-adjust stock-conciliar">
      <div className="stock-conciliar-kpis">
        <div><span className="muted small">Exactitud de inventario</span><strong>{result.pct == null ? "—" : `${result.pct} %`}</strong><span className="muted small">{result.matching} de {result.checked} SKU por depósito coinciden</span></div>
        <div><span className="muted small">Para conciliar</span><strong>{result.rows.filter((row) => !row.state.startsWith("decidido")).length}</strong><span className="muted small">{result.rows.length} con diferencia</span></div>
        {showUsd ? <div><span className="muted small">USD en juego (al costo)</span><strong>{usdTxt(result.usdAtStake)}</strong><span className="muted small">{result.withoutCost ? `${result.withoutCost} sin costo cargado` : "todas con costo"}</span></div> : null}
        {weeks.length ? <div><span className="muted small">Por semana</span><span className="stock-conciliar-weeks">{weeks.map((week) => <span key={week.week} title={`Semana del ${shortDate(week.week)}: ${week.pct} %`}>{shortDate(week.week)} <strong>{week.pct} %</strong></span>)}</span></div> : null}
      </div>
      <details className="stock-conciliar-help">
        <summary>Cómo se calcula</summary>
        <p className="small">Stock de la app = último conteo físico + compras recibidas después − remitos de Entregas que salieron después − etiquetas de Mercado Libre preparadas después + devoluciones de ML en buen estado. Se pasa a la unidad de Contabilium (tambor × 220 kg, por ejemplo); lo contado en kilos no resta remitos ni etiquetas. Coincide si la diferencia es de 1 unidad o del 2 % como mucho. La causa probable se elige sola en este orden: {CAUSE_IDS.filter((id) => id !== "sin-conteo").map((id) => CAUSES[id].label).join(" · ")}.</p>
        <p className="small">La app no escribe en Contabilium: lo que se decide «es correcto el de la app» va al CSV para cargar el ajuste a mano; «es correcto Contabilium» quiere decir que hay que corregir el conteo.</p>
      </details>
      {store.error ? <p className="form-notice small">No se pudieron leer las decisiones ({store.error}). La lista igual se ve.</p> : null}
      {!invoiced ? <p className="muted small">Leyendo lo facturado en Contabilium desde cada conteo…</p> : null}
      {msg ? <p className="form-notice" role="status">{msg}</p> : null}
      <div className="list-toolbar stock-filters">
        {hideQuery ? null : <label className="search"><Search size={16} /><input value={filters.query} onChange={(event) => setFilter("query", event.target.value)} placeholder="Buscar producto o SKU" aria-label="Buscar en la conciliación" /></label>}
        <select value={filters.depot} onChange={(event) => setFilter("depot", event.target.value)} aria-label="Depósito"><option value="">Los dos depósitos</option>{DEPOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={filters.cause} onChange={(event) => setFilter("cause", event.target.value)} aria-label="Causa probable"><option value="">Todas las causas</option>{CAUSE_IDS.map((id) => <option key={id} value={id}>{CAUSES[id].label}{byCause[id] ? ` (${byCause[id]})` : ""}</option>)}</select>
        <select value={filters.state} onChange={(event) => setFilter("state", event.target.value)} aria-label="Estado"><option value="pendiente">Pendientes</option><option value="decidido">Decididos</option><option value="">Todos</option></select>
        <button type="button" className="secondary" disabled={!result.rows.length} onClick={() => downloadCsv(adjustmentsCsv(result.rows), `ajustes-contabilium-${today}.csv`)}>Ajustes para cargar en Contabilium{decidedApp ? ` (${decidedApp})` : ""}</button>
      </div>
      {!decidedApp && result.rows.length ? <p className="muted small">Todavía no hay nada decidido «es correcto el de la app»: el CSV lleva todas las pendientes para revisar.</p> : null}
      {filtered.length === 0 ? <p className="muted">{result.rows.length ? "Nada con estos filtros." : "Todo coincide con Contabilium."}</p> : (
        <div className="stock-table" role="table">
          <div className="stock-row stock-row-conciliar stock-head" role="row"><span>Producto</span><span>App</span><span>Contabilium</span><span>Diferencia</span><span>USD en juego</span><span>Causa probable</span><span>Estado</span><span /></div>
          {paged.rows.map((row) => <ReconcileRow key={row.key} row={row} canDecide={store.canDecide} busy={busy} onDecide={decide} onReconteo={reconteo} showUsd={showUsd} />)}
          <Pager paged={paged} label="diferencias" />
        </div>
      )}
    </div>
  );
}
