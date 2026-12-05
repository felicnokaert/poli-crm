// Gerencia → Explorar (07/12, Felipe: «mejor que Power BI»): el gerente arma su propia vista sin código. Lógica en
// src/explore.mjs, lecturas en src/explore-data.js, envío de los lunes en lib/explore-schedule.mjs.
import { useEffect, useMemo, useRef, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { adminFetch } from "./admin-api.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { Change, Kpi } from "./Gerencia.jsx";
import {
  CANAL_LABEL, CHARTS, COMPARES, DEFAULT_SPEC, DIMENSION, DIMENSIONS, MEASURE, MEASURES, OTROS, PERIODS, RAZON_LABEL,
  SAVED_KEY, TIME_DIMS, addSavedView, buildView, comparePeriod, describeSpec, dimsFor, encodeSpec, formatValue, guessSpec,
  niceScale, normalizeSpec, pctDelta, removeSavedView, resolvePeriod, shortValue, specFromHash, viewCsv,
} from "./explore.mjs";
import { loadExploreDirectory, loadExploreOptions, loadExploreRows } from "./explore-data.js";

const readSaved = () => { try { const list = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
const writeSaved = (list) => { try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch { /* sin almacenamiento: queda en la pestaña */ } };
const LAST_KEY = "poliplast-explorar-ultima";
const initialSpec = () => {
  const shared = typeof window !== "undefined" ? specFromHash(window.location.hash) : null;
  if (shared) return shared;
  try { const last = JSON.parse(sessionStorage.getItem(LAST_KEY) || "null"); if (last) return normalizeSpec(last).spec; } catch { /* sigue */ }
  return { ...DEFAULT_SPEC, filters: {} };
};
const serieColor = (key, index) => (key === OTROS ? "var(--xp-otros)" : `var(--xp-${(index % 6) + 1})`);

export function GerenciaExplorar({ supabase = null, sees = () => true, today = arToday() }) {
  const [spec, setSpecRaw] = useState(initialSpec);
  const [notes, setNotes] = useState([]);
  const [state, setState] = useState({ loading: true, rows: null, compareRows: null, error: "", note: "", source: "" });
  const [saved, setSaved] = useState(readSaved);
  const [status, setStatus] = useState("");
  const [meta, setMeta] = useState({ names: {}, noVendedores: [], unidades: [], familias: [] });
  const setSpec = (next) => { const clean = normalizeSpec(typeof next === "function" ? next(spec) : next); setSpecRaw(clean.spec); return clean; };
  // Fuentes que este perfil ve: deuda sale de Facturación, cobros de Cobros.
  const measures = MEASURES.filter((m) => m.source === "ventas" || (m.source === "deuda" ? sees("facturacion") : sees("recibos")));
  const period = useMemo(() => resolvePeriod(spec, today), [spec, today]);
  const cmp = useMemo(() => comparePeriod(period, spec.compare), [period, spec.compare]);

  useEffect(() => { try { sessionStorage.setItem(LAST_KEY, JSON.stringify(spec)); } catch { /* sin almacenamiento */ } }, [spec]);
  // El link compartido ya se leyó: se saca de la dirección para que no pise lo que se cambie después.
  useEffect(() => { try { if (/explorar=/.test(window.location.hash)) window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* sin historial */ } }, []);
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    Promise.all([loadExploreDirectory(supabase).catch(() => ({ names: {}, noVendedores: [] })), loadExploreOptions(supabase)]).then(([dir, opts]) => { if (alive) setMeta({ ...dir, ...opts }); });
    return () => { alive = false; };
  }, [supabase]);
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      try {
        const options = { noVendedores: meta.noVendedores.length ? meta.noVendedores : undefined, today };
        const [main, other] = await Promise.all([loadExploreRows(supabase, spec, period, options), cmp ? loadExploreRows(supabase, spec, cmp, options) : null]);
        if (alive) setState({ loading: false, rows: main.rows, compareRows: other?.rows || null, error: "", note: main.note || "", source: main.source });
      } catch (error) {
        if (alive) setState({ loading: false, rows: null, compareRows: null, error: error?.message || String(error), note: "", source: "" });
      }
    })();
    return () => { alive = false; };
  }, [supabase, JSON.stringify(spec), period.from, period.to, cmp?.from, meta.noVendedores.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = useMemo(() => (state.rows ? buildView(state.rows, spec, { compareRows: state.compareRows, period, comparePeriod: cmp, names: meta.names }) : null), [state.rows, state.compareRows, spec, period, cmp, meta.names]);
  if (!supabase) return <OfflineNotice what="Explorar" />;
  const measure = MEASURE[spec.measure];
  const allowedDims = dimsFor(spec.measure);
  const chart = view ? (spec.chart === "auto" ? view.chart : spec.chart) : "bar";
  const title = describeSpec(spec, period);
  const delta = view && view.compareTotal !== null ? pctDelta(view.total, view.compareTotal) : null;

  function downloadCsv() {
    if (!view) return;
    const blob = new Blob([viewCsv(view, spec)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `explorar-${spec.measure}-${spec.dim}${spec.dim2 ? `-${spec.dim2}` : ""}-${today}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function copyLink() {
    const url = `${window.location.origin}${window.location.pathname}#explorar=${encodeSpec(spec)}`;
    try { await navigator.clipboard.writeText(url); setStatus("Link copiado: quien lo abra (con permiso de Gerencia) ve esta misma vista."); }
    catch { setStatus(`Copiá este link: ${url}`); }
  }
  function saveView(name) {
    const next = addSavedView(saved, name, spec);
    setSaved(next); writeSaved(next); setStatus(`Vista «${next[0].name}» guardada en este navegador.`);
  }

  return (
    <section className="panel xp-root">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · dólares sin IVA · cada comprobante a su dólar</span><h2>Explorar</h2></div></div>
      <AskBox today={today} onSpec={(next, extra) => { const clean = setSpec(next); setNotes([...(extra || []), ...clean.notes]); }} />
      {notes.length ? <p className="muted small xp-notes">{notes.join(" ")}</p> : null}

      <div className="xp-builder" role="group" aria-label="Armá tu vista">
        <label>Medida
          <select value={spec.measure} onChange={(event) => { setNotes([]); setSpec({ ...spec, measure: event.target.value }); }}>
            {measures.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <label>Abrir por
          <select value={spec.dim} onChange={(event) => setSpec({ ...spec, dim: event.target.value })}>
            {DIMENSIONS.filter((d) => allowedDims.includes(d.id)).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <label>Y además por
          <select value={spec.dim2} onChange={(event) => setSpec({ ...spec, dim2: event.target.value })}>
            <option value="">— nada —</option>
            {DIMENSIONS.filter((d) => allowedDims.includes(d.id) && d.id !== spec.dim).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        {measure.snapshot ? <p className="muted small xp-snap">La deuda es la de hoy (sin período).</p> : (
          <>
            <label>Período
              <select value={spec.period} onChange={(event) => setSpec({ ...spec, period: event.target.value, from: event.target.value === "custom" ? period.from : "", to: event.target.value === "custom" ? period.to : "" })}>
                {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {spec.period === "custom" ? (
              <span className="xp-dates">
                <input type="date" aria-label="Desde" value={spec.from} max={today} onChange={(event) => setSpec({ ...spec, from: event.target.value })} />
                <input type="date" aria-label="Hasta" value={spec.to} max={today} onChange={(event) => setSpec({ ...spec, to: event.target.value })} />
              </span>
            ) : null}
            <label>Comparar con
              <select value={spec.compare} onChange={(event) => setSpec({ ...spec, compare: event.target.value })}>
                {COMPARES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      <Filters spec={spec} setSpec={setSpec} meta={meta} />

      <div className="xp-head">
        <div>
          <h3>{spec.name || title}</h3>
          {cmp ? <p className="muted small">Contra {cmp.label.toLowerCase()} ({cmp.from.split("-").reverse().join("/")} al {cmp.to.split("-").reverse().join("/")})</p> : null}
        </div>
        <div className="xp-chart-switch" role="group" aria-label="Tipo de gráfico">
          {CHARTS.map(([id, label]) => <button key={id} type="button" className={spec.chart === id ? "is-on" : ""} aria-pressed={spec.chart === id} onClick={() => setSpec({ ...spec, chart: id })}>{label}</button>)}
        </div>
      </div>

      {state.error ? <p className="state-notice is-error">No se pudo armar: {state.error}</p> : null}
      {state.note ? <p className="muted small">{state.note}</p> : null}
      <div className="gerencia-kpi-grid">
        <Kpi label={measure.short} value={view ? formatValue(view.total, measure.format) : "—"} loading={state.loading} sub={delta !== null && view ? <><Change value={delta} /> <small className="muted">antes {formatValue(view.compareTotal, measure.format)}</small></> : null} />
        {measure.lines && spec.measure.startsWith("margen") && view ? <Kpi label="Lo vendido con costo cargado" value={`${view.coverage} %`} sub={<small className="muted">El margen se calcula solo sobre eso.</small>} /> : null}
      </div>

      {state.loading && !view ? <div className="xp-skel" aria-hidden="true" /> : view && view.empty ? <p className="muted">No hay datos para esta vista. Probá otro período o sacá algún filtro.</p> : view ? (
        <div className={`xp-chart-wrap${state.loading ? " is-loading" : ""}`}>
          {chart === "line" ? <LineChart view={view} spec={spec} /> : chart === "table" ? null : TIME_DIMS.has(spec.dim) ? <ColumnChart view={view} spec={spec} /> : <BarChart view={view} spec={spec} />}
          {view.series.length > 1 && chart !== "table" ? <Legend series={view.series} /> : null}
          {view.folded ? <p className="muted small">{view.folded} más quedaron en «Otros» en el gráfico; la tabla y el CSV traen todo.</p> : null}
          <DataTable view={view} spec={spec} open={chart === "table"} />
        </div>
      ) : null}

      <div className="xp-actions">
        <SaveBox onSave={saveView} />
        <button type="button" className="secondary" onClick={downloadCsv} disabled={!view}>Descargar CSV</button>
        <button type="button" className="secondary" onClick={copyLink}>Copiar link</button>
      </div>
      {status ? <p className="form-notice" role="status">{status}</p> : null}
      {saved.length ? (
        <div className="xp-saved">
          <h4>Mis vistas</h4>
          <ul>{saved.map((item) => (
            <li key={item.id}>
              <button type="button" className="link-button" onClick={() => { setNotes([]); setSpec({ ...item.spec, name: item.name }); }}>{item.name}</button>
              <button type="button" className="danger-link" aria-label={`Borrar la vista ${item.name}`} onClick={() => { const next = removeSavedView(saved, item.id); setSaved(next); writeSaved(next); }}>Borrar</button>
            </li>
          ))}</ul>
        </div>
      ) : null}
      <Weekly spec={spec} title={spec.name || title} />
      <p className="muted small">Mismas reglas que el resto de Gerencia: sin IVA, sin impuesto interno, envíos, fletes ni intereses; las notas de crédito restan; lo que factura quien no es vendedor (POLIOCHO 0003) se reparte entre los vendedores del cliente. Margen: solo productos con costo cargado (Stock → Costos); los servicios (mano de obra, inyección) y los costos que parecen errores no cuentan.</p>
    </section>
  );
}

// «Preguntá en palabras»: Poli traduce la pregunta a la vista; sin IA (o si falla), se entiende por palabras clave.
function AskBox({ today, onSpec }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function ask(event) {
    event.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    try {
      const response = await adminFetch({ action: "assistant", mode: "explorar", question, today });
      const body = await response.json().catch(() => null);
      if (body?.ok && body.spec) { onSpec(body.spec, ["Lo armó Poli. Revisá abajo y cambiá lo que quieras."]); return; }
      const guess = guessSpec(question);
      onSpec(guess.spec, ["Lo entendí sin IA (por palabras): revisá abajo."]);
    } catch {
      const guess = guessSpec(question);
      onSpec(guess.spec, ["Sin conexión con Poli: lo entendí por palabras, revisá abajo."]);
    } finally { setBusy(false); }
  }
  return (
    <form className="xp-ask" onSubmit={ask}>
      <label htmlFor="xp-ask-input">Preguntá en palabras</label>
      <div>
        <input id="xp-ask-input" type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ej.: ventas por mes de Resinplast contra el año pasado" maxLength={300} />
        <button type="submit" className="primary" disabled={busy || !text.trim()}>{busy ? "Armando…" : "Armar"}</button>
      </div>
    </form>
  );
}

function Filters({ spec, setSpec, meta }) {
  const filters = spec.filters || {};
  const toggle = (key, value) => {
    const list = filters[key] || [];
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    setSpec({ ...spec, filters: { ...filters, [key]: next } });
  };
  const add = (key, value) => { if (value && !(filters[key] || []).includes(value)) setSpec({ ...spec, filters: { ...filters, [key]: [...(filters[key] || []), value] } }); };
  const vendedores = Object.entries(meta.names || {}).sort((a, b) => a[1].localeCompare(b[1], "es"));
  const isSales = MEASURE[spec.measure].source === "ventas";
  const active = Object.values(filters).reduce((sum, list) => sum + (list?.length || 0), 0);
  return (
    <details className="xp-filters" open={active > 0}>
      <summary>Filtros{active ? ` (${active})` : ""}</summary>
      <div className="xp-filter-row">
        <span className="xp-filter-label">Razón social</span>
        {Object.entries(RAZON_LABEL).map(([id, label]) => <button key={id} type="button" className={`xp-chip${(filters.razon || []).includes(id) ? " is-on" : ""}`} aria-pressed={(filters.razon || []).includes(id)} onClick={() => toggle("razon", id)}>{label}</button>)}
      </div>
      {isSales ? (
        <>
          <div className="xp-filter-row">
            <span className="xp-filter-label">Canal</span>
            {Object.entries(CANAL_LABEL).map(([id, label]) => <button key={id} type="button" className={`xp-chip${(filters.canal || []).includes(id) ? " is-on" : ""}`} aria-pressed={(filters.canal || []).includes(id)} onClick={() => toggle("canal", id)}>{label}</button>)}
          </div>
          <div className="xp-filter-row">
            <PickList label="Vendedor" options={vendedores} value={filters.vendedor} onAdd={(v) => add("vendedor", v)} onRemove={(v) => toggle("vendedor", v)} names={meta.names} />
            <PickList label="Unidad" options={meta.unidades.map((u) => [u, u])} value={filters.unidad} onAdd={(v) => add("unidad", v)} onRemove={(v) => toggle("unidad", v)} />
            <PickList label="Familia" options={meta.familias.map((f) => [f, f])} value={filters.familia} onAdd={(v) => add("familia", v)} onRemove={(v) => toggle("familia", v)} />
          </div>
        </>
      ) : null}
      {active ? <button type="button" className="link-button" onClick={() => setSpec({ ...spec, filters: {} })}>Sacar todos los filtros</button> : null}
    </details>
  );
}

function PickList({ label, options = [], value = [], onAdd, onRemove, names = null }) {
  return (
    <span className="xp-pick">
      <select aria-label={`Filtrar por ${label.toLowerCase()}`} value="" onChange={(event) => onAdd(event.target.value)}>
        <option value="">{label}: todos</option>
        {options.filter(([id]) => !(value || []).includes(id)).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      {(value || []).map((id) => <button key={id} type="button" className="xp-chip is-on" onClick={() => onRemove(id)} aria-label={`Quitar ${names?.[id] || id}`}>{names?.[id] || id} ×</button>)}
    </span>
  );
}

function SaveBox({ onSave }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!open) return <button type="button" className="primary" onClick={() => setOpen(true)}>Guardar vista</button>;
  return (
    <form className="xp-save" onSubmit={(event) => { event.preventDefault(); onSave(name); setName(""); setOpen(false); }}>
      <input aria-label="Nombre de la vista" value={name} onChange={(event) => setName(event.target.value)} placeholder="Nombre (opcional)" maxLength={80} />
      <button type="submit" className="primary">Guardar</button>
      <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancelar</button>
    </form>
  );
}

// «Mandame esto cada lunes»: queda en el servidor; sale el primer día hábil de cada semana a tu propio mail.
function Weekly({ spec, title }) {
  const [items, setItems] = useState(null);
  const [msg, setMsg] = useState("");
  const call = async (body) => { const response = await adminFetch({ action: "explorar", ...body }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`); return data; };
  useEffect(() => { let alive = true; call({ op: "list" }).then((data) => { if (alive) setItems(data.items || []); }).catch(() => { if (alive) setItems([]); }); return () => { alive = false; }; }, []);
  const sales = MEASURE[spec.measure].source === "ventas";
  return (
    <div className="xp-weekly">
      <h4>Mandame esto cada lunes</h4>
      <p className="muted small">Te llega a tu mail desde info@ el lunes (o el primer día hábil de la semana si el lunes es feriado), con los números de ese momento.</p>
      <div className="xp-actions">
        <button type="button" className="secondary" disabled={!sales} onClick={async () => { try { const data = await call({ op: "save", spec, name: title }); setItems(data.items); setMsg("Listo: te llega cada lunes."); } catch (error) { setMsg(error.message); } }}>Mandame esto cada lunes</button>
        <button type="button" className="secondary" disabled={!sales} onClick={async () => { setMsg("Mandando…"); try { const data = await call({ op: "send-now", spec, name: title }); setMsg(data.ok ? `Mandado a ${data.para}.` : data.error); } catch (error) { setMsg(error.message); } }}>Mandármelo ahora (prueba)</button>
      </div>
      {!sales ? <p className="muted small">Por mail van solo las vistas de ventas (deuda y cobros se miran acá).</p> : null}
      {msg ? <p className="form-notice" role="status">{msg}</p> : null}
      {items?.length ? (
        <ul className="xp-weekly-list">{items.map((item) => (
          <li key={item.id}>
            <span>{item.name || describeSpec(item.spec)}{item.lastError ? <small className="gerencia-down"> · no salió: {item.lastError}</small> : item.lastAt ? <small className="muted"> · último envío {item.lastAt.slice(0, 10).split("-").reverse().join("/")}</small> : null}</span>
            <button type="button" className="danger-link" onClick={async () => { try { const data = await call({ op: "delete", id: item.id }); setItems(data.items); } catch (error) { setMsg(error.message); } }}>Dejar de mandar</button>
          </li>
        ))}</ul>
      ) : null}
    </div>
  );
}

function Legend({ series }) {
  return <ul className="xp-legend" aria-label="Referencias">{series.map((s, index) => <li key={s.key}><i style={{ background: serieColor(s.key, index) }} aria-hidden="true" />{s.label}</li>)}</ul>;
}

// Barras horizontales (categorías): el valor a la derecha; con comparación, una barra fina gris abajo.
function BarChart({ view, spec }) {
  const fmt = MEASURE[spec.measure].format;
  const values = view.categories.flatMap((c) => [c.value, c.compare || 0]);
  const max = Math.max(...values.map((v) => Math.abs(v)), 0) || 1;
  const stacked = view.series.length > 0 && !MEASURE[spec.measure].ratio && !MEASURE[spec.measure].distinct;
  return (
    <ul className="xp-bars" aria-label={describeSpec(spec)}>
      {view.categories.map((c) => {
        const tip = `${c.label}: ${formatValue(c.value, fmt)}${c.compare !== null ? ` · antes ${formatValue(c.compare, fmt)} (${pctDelta(c.value, c.compare) ?? "—"} %)` : ""}${view.series.map((s) => (c.parts[s.key] ? `\n${s.label}: ${formatValue(c.parts[s.key], fmt)}` : "")).join("")}`;
        return (
          <li key={c.key} title={tip}>
            <span className="xp-bar-label">{c.label}</span>
            <span className="xp-bar-track">
              {stacked ? (
                <span className="xp-bar-stack" style={{ width: `${Math.max(0, c.value) / max * 100}%` }}>
                  {view.series.map((s, index) => (c.parts[s.key] > 0 ? <i key={s.key} style={{ flexGrow: c.parts[s.key], background: serieColor(s.key, index) }} /> : null))}
                </span>
              ) : <span className="xp-bar" style={{ width: `${Math.max(0, c.value) / max * 100}%` }} />}
              {c.compare !== null ? <span className="xp-bar-cmp" style={{ width: `${Math.max(0, c.compare) / max * 100}%` }} /> : null}
            </span>
            <span className="xp-bar-value">{formatValue(c.value, fmt)}{c.compare !== null ? <small className={pctDelta(c.value, c.compare) < 0 ? "gerencia-down" : "gerencia-up"}> {pctDelta(c.value, c.compare) === null ? "" : `${pctDelta(c.value, c.compare) > 0 ? "+" : ""}${pctDelta(c.value, c.compare)} %`}</small> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Columnas (tiempo como barras): apiladas por serie; la comparación, como columna gris fina al lado.
function ColumnChart({ view, spec }) {
  const fmt = MEASURE[spec.measure].format;
  const scale = niceScale(Math.max(...view.categories.flatMap((c) => [c.value, c.compare || 0]), 0));
  const best = view.categories.reduce((top, c) => (c.value > (top?.value ?? -Infinity) ? c : top), null);
  const stacked = view.series.length > 0 && !MEASURE[spec.measure].ratio && !MEASURE[spec.measure].distinct;
  return (
    <div className="xp-cols" role="img" aria-label={`${describeSpec(spec)}. Mayor: ${best?.label} ${formatValue(best?.value, fmt)}`}>
      <div className="xp-cols-axis" aria-hidden="true">{[...scale.ticks].reverse().map((t) => <span key={t}>{shortValue(t, fmt)}</span>)}</div>
      <div className="xp-cols-plot">
        {view.categories.map((c) => (
          <div key={c.key} className="xp-col" title={`${c.label}: ${formatValue(c.value, fmt)}${c.compare !== null ? ` · antes ${formatValue(c.compare, fmt)}` : ""}`}>
            <div className="xp-col-bars">
              {stacked ? (
                <span className="xp-col-stack" style={{ height: `${Math.max(0, c.value) / scale.max * 100}%` }}>
                  {view.series.map((s, index) => (c.parts[s.key] > 0 ? <i key={s.key} style={{ flexGrow: c.parts[s.key], background: serieColor(s.key, index) }} /> : null))}
                </span>
              ) : <span className="xp-col-bar" style={{ height: `${Math.max(0, c.value) / scale.max * 100}%` }} />}
              {c.compare !== null ? <span className="xp-col-cmp" style={{ height: `${Math.max(0, c.compare) / scale.max * 100}%` }} /> : null}
            </div>
            {c === best ? <b className="xp-col-best">{shortValue(c.value, fmt)}</b> : null}
            <span className="xp-col-label">{c.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Línea (tiempo): una línea por serie (o el total) y la comparación punteada en gris. Pasar el mouse muestra los valores.
function LineChart({ view, spec }) {
  const fmt = MEASURE[spec.measure].format;
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  const W = 720; const H = 240; const L = 8; const R = 8; const T = 12; const B = 26;
  const lines = view.series.length ? view.series.map((s, index) => ({ key: s.key, label: s.label, color: serieColor(s.key, index), values: view.categories.map((c) => c.parts[s.key] || 0) })) : [{ key: "total", label: MEASURE[spec.measure].short, color: "var(--xp-1)", values: view.categories.map((c) => c.value) }];
  const cmpValues = view.compareTotal !== null ? view.categories.map((c) => c.compare || 0) : null;
  const all = [...lines.flatMap((l) => l.values), ...(cmpValues || [])];
  const scale = niceScale(Math.max(...all, 0));
  const min = Math.min(0, ...all);
  const span = scale.max - min || 1;
  const n = view.categories.length;
  const x = (i) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (1 - (v - min) / span) * (H - T - B);
  const path = (values) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const every = Math.max(1, Math.ceil(n / 8));
  const move = (event) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !n) return;
    const rel = ((event.clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((rel - L) / (W - L - R)) * (n - 1)))));
  };
  const h = hover !== null ? view.categories[hover] : null;
  return (
    <div className="xp-line" onMouseMove={move} onMouseLeave={() => setHover(null)}>
      <div className="xp-line-axis" aria-hidden="true">{[...scale.ticks].reverse().map((t) => <span key={t}>{shortValue(t, fmt)}</span>)}</div>
      <div className="xp-line-plot">
        <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={describeSpec(spec)}>
          {scale.ticks.map((t) => <line key={t} x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="xp-grid" />)}
          {cmpValues ? <path d={path(cmpValues)} className="xp-line-cmp" fill="none" vectorEffect="non-scaling-stroke" /> : null}
          {lines.map((l) => <path key={l.key} d={path(l.values)} fill="none" stroke={l.color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {h ? <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="xp-cross" vectorEffect="non-scaling-stroke" /> : null}
          {h ? lines.map((l) => <circle key={l.key} cx={x(hover)} cy={y(l.values[hover])} r="4" fill={l.color} className="xp-dot" vectorEffect="non-scaling-stroke" />) : null}
        </svg>
        <div className="xp-line-x" aria-hidden="true">{view.categories.map((c, i) => <span key={c.key} style={{ left: `${(x(i) / W) * 100}%` }}>{i % every === 0 || i === n - 1 ? c.label : ""}</span>)}</div>
        {h ? (
          <div className="xp-tip" style={{ left: `${Math.min(80, Math.max(0, (x(hover) / W) * 100 - 10))}%` }} role="status">
            <strong>{h.label}</strong>
            {lines.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}: {formatValue(l.values[hover], fmt)}</span>)}
            {cmpValues ? <span><i className="is-cmp" />Antes: {formatValue(h.compare || 0, fmt)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function DataTable({ view, spec, open }) {
  const fmt = MEASURE[spec.measure].format;
  const rows = view.all || view.categories;
  const hasCmp = view.compareTotal !== null;
  return (
    <details className="xp-table" open={open || undefined}>
      <summary>Ver la tabla ({rows.length} filas)</summary>
      <div className="table-scroll">
        <table className="sales-history-table gerencia-table">
          <thead><tr>
            <th scope="col">{DIMENSION[spec.dim]?.label}</th>
            <th scope="col" className="num">{MEASURE[spec.measure].short}</th>
            {hasCmp ? <><th scope="col" className="num">Antes</th><th scope="col" className="num">Variación</th></> : null}
            {view.series.map((s) => <th key={s.key} scope="col" className="num">{s.label}</th>)}
          </tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.key}>
              <td data-label={DIMENSION[spec.dim]?.label}>{c.label}</td>
              <td className="num" data-label={MEASURE[spec.measure].short}>{formatValue(c.value, fmt)}</td>
              {hasCmp ? <><td className="num" data-label="Antes">{formatValue(c.compare || 0, fmt)}</td><td className="num" data-label="Variación"><Change value={pctDelta(c.value, c.compare)} /></td></> : null}
              {view.series.map((s) => <td key={s.key} className="num" data-label={s.label}>{c.parts[s.key] ? formatValue(c.parts[s.key], fmt) : "—"}</td>)}
            </tr>
          ))}</tbody>
          <tfoot><tr><th scope="row">Total</th><td className="num">{formatValue(view.total, fmt)}</td>{hasCmp ? <><td className="num">{formatValue(view.compareTotal, fmt)}</td><td className="num"><Change value={pctDelta(view.total, view.compareTotal)} /></td></> : null}{view.series.map((s) => <td key={s.key} />)}</tr></tfoot>
        </table>
      </div>
    </details>
  );
}
