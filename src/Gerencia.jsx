// Gerencia (02/12; v2 el mismo día, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Una sola pantalla con pestañas. Cada parte se dibuja (y lee sus datos) recién cuando se abre su pestaña. Qué pestañas
// ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»). La lógica de los números: src/gerencia-model.mjs.
import { useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GERENCIA_TAB_KEY } from "./gerencia-tabs.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { CANALES, PERIOD_TYPES, compareCanal, compareMaps, coverageText, defaultPick, goalFor, goalProgress, groupSellerRows, pctChange, periodGaps, periodOptions, previousPeriod, resolvePeriod, salesBreakdown, saldosResumen, sellerDirectory, sellerMap, tesoreria } from "./gerencia-model.mjs";
import { loadCoverage, loadGerenciaConfig, loadPeriodSales, loadReclamos, loadSaldos, loadTeamUsers, saveGerenciaConfig } from "./gerencia-data.js";
import { useRecibos } from "./RecibosNativo.jsx";

const readTab = () => { try { return sessionStorage.getItem(GERENCIA_TAB_KEY) || ""; } catch { return ""; } };
const saveTab = (value) => { try { sessionStorage.setItem(GERENCIA_TAB_KEY, value); } catch { /* sin almacenamiento */ } };

// tabs: gerenciaTabsFor(...) · renderers: { [parte]: () => nodo }
export function Gerencia({ tabs = [], renderers = {} }) {
  const saved = useMemo(() => readTab().split("/"), []);
  const [tabId, setTabId] = useState(saved[0] || "");
  const [parts, setParts] = useState(() => (saved[0] && saved[1] ? { [saved[0]]: saved[1] } : {}));
  const tab = tabs.find((item) => item.id === tabId) || tabs[0];
  const part = tab ? (tab.parts.find((item) => item.id === parts[tab.id]) || tab.parts[0]) : null;
  useEffect(() => { if (tab && part) saveTab(`${tab.id}/${part.id}`); }, [tab, part]);
  if (!tab) return <section className="panel"><p className="muted">Todavía no tenés pestañas de Gerencia habilitadas. Pedíselas a Felipe.</p></section>;
  const render = renderers[part.id];
  return (
    <div className="content-stack gerencia">
      <section className="panel gerencia-head">
        <div className="segmented gerencia-tabs" role="tablist" aria-label="Gerencia">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === tab.id} className={item.id === tab.id ? "selected" : ""} onClick={() => setTabId(item.id)}>{item.label}</button>)}
        </div>
        <p className="muted small gerencia-hint">{tab.hint}</p>
        {tab.parts.length > 1 && (
          <div className="segmented small gerencia-parts" role="tablist" aria-label={tab.label}>
            {tab.parts.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === part.id} className={item.id === part.id ? "selected" : ""} onClick={() => setParts((current) => ({ ...current, [tab.id]: item.id }))}>{item.label}</button>)}
          </div>
        )}
      </section>
      <div key={`${tab.id}/${part.id}`} className="gerencia-body">{render ? render() : <p className="muted">Sin datos.</p>}</div>
    </div>
  );
}

// ── Piezas comunes ──────────────────────────────────────────────────────────────────────────────────────────────
export function Change({ value, suffix = "" }) {
  if (value == null) return <small className="muted">sin dato para comparar</small>;
  return <small className={value < 0 ? "gerencia-down" : value > 0 ? "gerencia-up" : "muted"}>{value > 0 ? "▲ +" : value < 0 ? "▼ " : ""}{value} %{suffix}</small>;
}

export function Kpi({ label, value, sub = null, tone = "", loading = false }) {
  return (
    <article className={`gerencia-kpi${tone ? ` is-${tone}` : ""}${loading ? " is-loading" : ""}`} aria-busy={loading || undefined}>
      <span>{label}</span>
      <strong>{loading ? "…" : value}</strong>
      {sub && !loading ? <div className="gerencia-kpi-sub">{sub}</div> : null}
    </article>
  );
}

// Hook chico para lecturas con promesa: { loading, data, error }.
export function useLoad(load, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  useEffect(() => {
    let alive = true;
    if (!load) { setState({ loading: false, data: null, error: "" }); return undefined; }
    setState((current) => ({ ...current, loading: true, error: "" }));
    Promise.resolve().then(load)
      .then((data) => { if (alive) setState({ loading: false, data, error: "" }); })
      .catch((failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** Selector de período: tipo (mes, trimestre, semestre, año, rango) + cuál. value = { type, value, from, to }. */
export function PeriodPicker({ value, onChange, today = arToday(), label = "Período", types = PERIOD_TYPES }) {
  const options = value.type === "rango" ? [] : periodOptions(value.type, today);
  return (
    <div className="gerencia-period" role="group" aria-label={label}>
      <span className="gerencia-period-label">{label}</span>
      <select aria-label={`${label}: tipo`} value={value.type} onChange={(event) => onChange(event.target.value === "rango" ? { type: "rango", value: "", from: `${today.slice(0, 7)}-01`, to: today } : defaultPick(event.target.value, today))}>
        {types.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      {value.type === "rango" ? (
        <>
          <input type="date" aria-label={`${label}: desde`} value={value.from} max={today} onChange={(event) => onChange({ ...value, from: event.target.value })} />
          <input type="date" aria-label={`${label}: hasta`} value={value.to} max={today} onChange={(event) => onChange({ ...value, to: event.target.value })} />
        </>
      ) : (
        <select aria-label={`${label}: cuál`} value={value.value} onChange={(event) => onChange({ ...value, value: event.target.value })}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      )}
    </div>
  );
}

// Vendedores marcados, objetivos y perfiles (servidor). Si falla (sin permiso, sin conexión), sigue con lo de antes.
function useGerenciaConfig(enabled) {
  const [state, setState] = useState({ loading: Boolean(enabled), data: null, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    loadGerenciaConfig().then((data) => { if (alive) setState({ loading: false, data, error: "" }); }).catch((failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [enabled, tick]);
  return { ...state, reload: () => setTick((n) => n + 1), set: (data) => setState({ loading: false, data, error: "" }) };
}

// Ventas de un período agrupadas por vendedor (02/12 v3: con canal y la lista de vendedores configurable).
function useGroupedSales(supabase, period, config = null) {
  return useLoad(supabase && period ? async () => {
    const [sales, team] = await Promise.all([loadPeriodSales(supabase, period), loadTeamUsers(supabase)]);
    const users = team.complete ? team.users : [];
    const directory = sellerDirectory({ names: sales.names, emails: sales.emails, users, roles: config?.roles && Object.keys(config.roles).length ? config.roles : null, overrides: config?.overrides || {} });
    const breakdown = salesBreakdown(sales);
    return { ...sales, directory, grouped: groupSellerRows(sales.rows, directory, breakdown.sellers), breakdown, teamComplete: team.complete };
  } : null, [supabase, period?.from, period?.to, config]);
}

function useCoverage(supabase) {
  return useLoad(supabase ? () => loadCoverage(supabase) : null, [supabase]);
}

// ── Resumen: solo números de la empresa, con período (02/12 v3) ─────────────────────────────────────────────────
const RESUMEN_TYPES = [["mes", "Mes"], ["trimestre", "Trimestre"], ["semestre", "Semestre"], ["anio", "Año"], ["rango", "Rango"]];

export function GerenciaResumen({ supabase = null, today = arToday(), bajosMinimo = null, show = {} }) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  const period = useMemo(() => resolvePeriod(pick, today), [pick, today]);
  const prev = useMemo(() => previousPeriod(pick, today), [pick, today]);
  const now = useLoad(supabase && period && show.ventas !== false ? () => loadPeriodSales(supabase, period) : null, [supabase, period?.from, period?.to]);
  const before = useLoad(supabase && prev && show.ventas !== false ? () => loadPeriodSales(supabase, prev) : null, [supabase, prev?.from, prev?.to]);
  const coverage = useCoverage(show.ventas !== false ? supabase : null);
  const saldos = useLoad(supabase && show.saldos !== false ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const reclamos = useLoad(supabase && period && show.reclamos !== false ? async () => {
    const from = prev && prev.from < period.from ? prev.from : period.from;
    const rows = await loadReclamos(supabase, from);
    const inRange = (range) => rows.filter((row) => { const d = String(row.fecha).slice(0, 10); return range && d >= range.from && d <= range.to; }).length;
    return { now: inRange(period), before: prev ? inRange(prev) : null };
  } : null, [supabase, period?.from, period?.to, prev?.from, prev?.to]);
  const cajas = useRecibos("cajas", {}, Boolean(supabase) && show.tesoreria !== false);
  if (!supabase) return <OfflineNotice what="El resumen de Gerencia" />;
  const a = now.data ? salesBreakdown(now.data) : null;
  const b = before.data ? salesBreakdown(before.data) : null;
  const gaps = [...periodGaps(coverage.data, period), ...periodGaps(coverage.data, prev)];
  const comparable = !gaps.length;
  const s = saldos.data;
  const plata = cajas.data ? tesoreria(cajas.data.cajas || []).total : null;
  const prevText = prev ? `${prev.partial ? "mismos días de " : ""}${prev.label}` : "";
  return (
    <section className="panel gerencia-resumen">
      <div className="panel-head"><div><span className="eyebrow">{period?.label || "—"}</span><h2>Resumen de la empresa</h2></div></div>
      <PeriodPicker label="Período" value={pick} onChange={setPick} today={today} types={RESUMEN_TYPES} />
      <div className="gerencia-kpi-grid">
        {show.ventas !== false && <Kpi label="Ventas sin IVA" loading={now.loading} value={a ? money(a.total.ars) : "—"} sub={a ? <><Change value={comparable && b ? pctChange(a.total.ars, b.total.ars) : null} /> <small className="muted">contra {prevText} · {money(a.total.usd, "USD")}</small></> : null} />}
        {show.ventas !== false && a && <Kpi label="Por canal (USD)" value={money(a.byCanal.directo.usd + a.byCanal.shopify.usd + a.byCanal.ml.usd, "USD")} sub={<small className="muted">{CANALES.map(([id, text]) => `${text} ${money(a.byCanal[id].usd, "USD")}`).join(" · ")}</small>} />}
        {show.saldos !== false && <Kpi label="Nos deben hoy" loading={saldos.loading} tone={s && (s.deben.ARS.mas > 0 || s.deben.USD.mas > 0) ? "warn" : ""} value={s ? money(s.deben.USD.total, "USD") : "—"} sub={s ? <small className="muted">más {money(s.deben.ARS.total)} en pesos · {s.clientesDeben} clientes · con más de 60 días: {money(s.deben.USD.mas, "USD")} y {money(s.deben.ARS.mas)}</small> : null} />}
        {show.saldos !== false && <Kpi label="A favor de clientes hoy" loading={saldos.loading} value={s ? (s.favor.USD.total ? money(s.favor.USD.total, "USD") : money(s.favor.ARS.total)) : "—"} sub={s ? <small className="muted">{s.clientesFavor} clientes{s.favor.USD.total && s.favor.ARS.total ? ` · ${money(s.favor.ARS.total)}` : ""}</small> : null} />}
        {show.saldos !== false && <Kpi label="A pagar a proveedores" value="Sin datos" tone="muted" sub={<small className="muted">Contabilium no comparte las compras por API</small>} />}
        {show.tesoreria !== false && <Kpi label="Plata en cuentas y cajas hoy" loading={cajas.loading && !cajas.data} value={plata ? money(plata.ARS) : cajas.code === "sin_permiso" ? "Sin permiso" : "—"} sub={plata ? <small className="muted">{plata.USD ? `${money(plata.USD, "USD")} · ` : ""}sin MASTIN ni SERCOB</small> : <small className="muted">{cajas.error && cajas.code !== "sin_permiso" ? "No se pudo leer Recibos" : "Recibos"}</small>} />}
        {show.stock !== false && <Kpi label="Bajo el stock mínimo" loading={bajosMinimo == null} tone={bajosMinimo?.length ? "bad" : "ok"} value={bajosMinimo == null ? "—" : `${bajosMinimo.length} productos`} sub={bajosMinimo?.length ? <small className="muted">{bajosMinimo.slice(0, 3).map((row) => row.nombre || row.sku).join(" · ")}{bajosMinimo.length > 3 ? "…" : ""}</small> : <small className="muted">de los que tienen mínimo cargado</small>} />}
        {show.reclamos !== false && <Kpi label="Reclamos de ML" loading={reclamos.loading} tone={reclamos.data?.now ? "warn" : ""} value={reclamos.data ? String(reclamos.data.now) : reclamos.error ? "—" : "0"} sub={reclamos.data && reclamos.data.before != null ? (reclamos.data.before ? <><Change value={pctChange(reclamos.data.now, reclamos.data.before)} /> <small className="muted">contra {reclamos.data.before} en {prevText}</small></> : <small className="muted">{prevText}: 0</small>) : null} />}
      </div>
      {gaps.length > 0 && <p className="quote-warn small">Datos incompletos: {[...new Map(gaps.map((gap) => [gap.company, gap])).values()].map((gap) => `${gap.name} (${gap.text})`).join(" · ")}. El % no se muestra.</p>}
      <p className="muted small">Saldos, plata y stock son de hoy; ventas y reclamos, del período. Pesos y dólares nunca se suman.</p>
    </section>
  );
}

// ── Ventas → Por vendedor (con canal y objetivo) ─────────────────────────────────────────────────────────────────
const SELLER_PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];

function CanalSplit({ row }) {
  const total = CANALES.reduce((sum, [id]) => sum + Math.max(0, row.canal?.[id]?.usd || 0), 0);
  if (!total) return <span className="muted small">—</span>;
  return (
    <div className="gerencia-canal">
      <div className="gerencia-canal-bar" aria-hidden="true">{CANALES.map(([id]) => { const pct = Math.max(0, row.canal[id].usd) / total * 100; return pct > 0 ? <i key={id} className={`is-${id}`} style={{ width: `${pct}%` }} /> : null; })}</div>
      <small className="gerencia-canal-text">{CANALES.filter(([id]) => Math.abs(row.canal[id].usd) > 0.004).map(([id, text]) => `${text} ${Math.round(Math.max(0, row.canal[id].usd) / total * 100)} %`).join(" · ")}</small>
    </div>
  );
}

function GoalCell({ usd, goal }) {
  if (!(goal > 0)) return <span className="muted small">sin objetivo</span>;
  const pct = goalProgress(usd, goal);
  return (
    <div className="gerencia-goal">
      <div className="gerencia-goal-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avance del objetivo"><i className={pct >= 100 ? "is-done" : pct >= 70 ? "is-near" : ""} style={{ width: `${Math.min(100, pct)}%` }} /></div>
      <small>{pct} % de {money(goal, "USD")}</small>
    </div>
  );
}

export function GerenciaVendedores({ supabase = null, today = arToday() }) {
  const [pick, setPick] = useState(0);
  const period = useMemo(() => { const [type, index] = SELLER_PICKS[pick]; return resolvePeriod(defaultPick(type, today, index), today); }, [pick, today]);
  const config = useGerenciaConfig(Boolean(supabase));
  const state = useGroupedSales(supabase, config.loading ? null : period, config.data);
  const coverage = useCoverage(supabase);
  if (!supabase) return <OfflineNotice what="El reporte de ventas por vendedor" />;
  const rows = state.data?.grouped || [];
  const total = rows.reduce((acc, row) => ({ usd: acc.usd + row.usd, ars: acc.ars + row.ars, comprobantes: acc.comprobantes + row.comprobantes }), { usd: 0, ars: 0, comprobantes: 0 });
  const others = rows.find((row) => row.id === "otros");
  const meses = config.data?.meses || {};
  const gaps = periodGaps(coverage.data, period);
  return (
    <section className="panel gerencia-vendedores">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · sin IVA · {period?.label}</span><h2>Ventas por vendedor</h2></div></div>
      <div className="segmented small gerencia-wrap" role="tablist" aria-label="Período">
        {SELLER_PICKS.map(([, , text], index) => <button key={text} type="button" role="tab" aria-selected={pick === index} className={pick === index ? "selected" : ""} onClick={() => setPick(index)}>{text}</button>)}
      </div>
      {state.error ? <p className="form-notice">No se pudieron leer las ventas: {state.error}</p> : state.loading || config.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !rows.length ? <p className="muted small">Sin ventas en el período.</p> : (
        <>
          <p className="small"><strong>Total:</strong> {money(total.usd, "USD")} · {money(total.ars)} · {total.comprobantes.toLocaleString("es-AR")} comprobantes</p>
          <div className="gerencia-canal-legend small" aria-hidden="true">{CANALES.map(([id, text]) => <span key={id}><i className={`is-${id}`} /> {text}</span>)}</div>
          <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-sellers">
            <thead><tr><th scope="col">Vendedor</th><th scope="col" className="num">Dólares</th><th scope="col">Canal</th><th scope="col">Objetivo</th><th scope="col" className="num">Pesos</th><th scope="col" className="num">Comprob.</th><th scope="col" className="num">Clientes</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.id === "otros" || row.channel ? "is-otros" : ""}>
                  <td data-label="Vendedor"><strong>{row.name}</strong></td>
                  <td data-label="Dólares" className="num">{money(row.usd, "USD")}</td>
                  <td data-label="Canal"><CanalSplit row={row} /></td>
                  <td data-label="Objetivo">{row.id === "otros" || row.channel ? <span className="muted small">—</span> : <GoalCell usd={row.usd} goal={goalFor(meses, row.id, period?.from, period?.to)} />}</td>
                  <td data-label="Pesos" className="num">{money(row.ars)}</td>
                  <td data-label="Comprobantes" className="num">{row.comprobantes}</td>
                  <td data-label="Clientes" className="num">{row.channel ? "—" : row.clients}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {gaps.length ? <p className="quote-warn small">Datos incompletos en el período: {gaps.map((gap) => `${gap.name} (${gap.text})`).join(" · ")}.</p> : null}
          {others ? <p className="muted small">«Otros» junta a quien no está marcado como vendedor y lo que no tiene vendedor ({[...new Set(others.others)].slice(0, 6).join(", ")}).</p> : null}
          <p className="muted small">Canal: Mercado Libre = facturas de ML; Shopify = facturas que vienen de la tienda; Directa = el resto.</p>
        </>
      )}
      {config.data && state.data?.directory ? <SellersSetup config={config} directory={state.data.directory} today={today} /> : null}
      {config.error ? <p className="muted small">No se pudo leer quién es vendedor ({config.error}): se muestran todos los usuarios de la app.</p> : null}
    </section>
  );
}

// Quién es vendedor (administrador) y objetivos del mes (administrador o gerencia).
function SellersSetup({ config, directory, today }) {
  const data = config.data;
  const list = [...directory.values()].sort((x, y) => Number(y.isSeller) - Number(x.isSeller) || x.name.localeCompare(y.name, "es"));
  const sellers = list.filter((row) => row.isSeller);
  const [draft, setDraft] = useState(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [goals, setGoals] = useState(null);
  const [status, setStatus] = useState("");
  const months = useMemo(() => { const out = []; const [y, m] = today.slice(0, 7).split("-").map(Number); for (let i = -1; i < 4; i += 1) { const idx = y * 12 + (m - 1) + i; out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`); } return out; }, [today]);
  const marks = draft || Object.fromEntries(list.map((row) => [row.id, row.isSeller]));
  const goalDraft = goals || data.meses?.[month] || {};
  async function saveSellers() {
    const overrides = {};
    for (const row of list) if (marks[row.id] !== row.byDefault || row.marked) overrides[row.id] = Boolean(marks[row.id]);
    try {
      const saved = await saveGerenciaConfig({ op: "save-sellers", overrides });
      config.set({ ...data, overrides: saved.overrides });
      setDraft(null); setStatus("Guardado: la lista de vendedores ya cambió.");
    } catch (error) { setStatus(`No se pudo guardar: ${error.message}`); }
  }
  async function saveGoals() {
    const clean = Object.fromEntries(Object.entries(goalDraft).map(([key, value]) => [key, Number(String(value).replace(",", "."))]).filter(([, value]) => value > 0));
    try {
      const saved = await saveGerenciaConfig({ op: "save-goals", month, goals: clean });
      config.set({ ...data, meses: saved.meses });
      setGoals(null); setStatus(`Objetivos de ${month.slice(5, 7)}/${month.slice(0, 4)} guardados.`);
    } catch (error) { setStatus(`No se pudo guardar: ${error.message}`); }
  }
  return (
    <div className="gerencia-setup">
      {data.canGoals && (
        <details className="gerencia-setup-block">
          <summary>Objetivos del mes (USD sin IVA)</summary>
          <label className="small">Mes <select value={month} onChange={(event) => { setMonth(event.target.value); setGoals(null); }}>{months.map((value) => <option key={value} value={value}>{value.slice(5, 7)}/{value.slice(0, 4)}</option>)}</select></label>
          <div className="gerencia-goal-form">
            {sellers.map((row) => (
              <label key={row.key} className="small">{row.name}<input inputMode="decimal" value={goalDraft[row.key] ?? ""} placeholder="Sin objetivo" onChange={(event) => setGoals({ ...goalDraft, [row.key]: event.target.value })} /></label>
            ))}
          </div>
          <button type="button" className="primary" onClick={saveGoals} disabled={!goals}>Guardar objetivos</button>
        </details>
      )}
      {data.canSellers && (
        <details className="gerencia-setup-block">
          <summary>Quién es vendedor</summary>
          <p className="muted small">Por defecto: perfil comercial, jefe de ventas, gerencia o administrador.</p>
          <ul className="gerencia-seller-marks">
            {list.map((row) => (
              <li key={row.id}>
                <label><input type="checkbox" checked={Boolean(marks[row.id])} onChange={(event) => setDraft({ ...marks, [row.id]: event.target.checked })} /> <strong>{row.name}</strong></label>
                <small className="muted">{row.email ? `${row.email.split("@")[0]}${row.role ? ` · ${row.role}` : ""}` : "sin cuenta en la app"} · n.º {row.id}</small>
              </li>
            ))}
          </ul>
          <button type="button" className="primary" onClick={saveSellers} disabled={!draft}>Guardar</button>
        </details>
      )}
      {status && <p className="form-notice">{status}</p>}
    </div>
  );
}

// ── Ventas → Comparación de dos períodos ─────────────────────────────────────────────────────────────────────────
function Side({ value, status }) {
  if (status && status.kind !== "parcial") return <span className="muted small">{status.text}</span>;
  return <>{money(value, "USD")}{status ? <><br /><small className="muted">{status.text}</small></> : null}</>;
}

function CompareTable({ title, rows, la, lb, empty = "Sin ventas en los dos períodos." }) {
  return (
    <div className="gerencia-compare-block">
      <h3>{title}</h3>
      {!rows.length ? <p className="muted small">{empty}</p> : (
        <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-compare">
          <thead><tr><th scope="col">{title}</th><th scope="col" className="num">A · {la}</th><th scope="col" className="num">B · {lb}</th><th scope="col" className="num">Diferencia</th><th scope="col" className="num">%</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.key} className={row.last ? "is-otros" : ""}>
              <td data-label={title}>{row.label}</td>
              <td data-label={`A · ${la}`} className="num"><Side value={row.a} status={row.statusA} /></td>
              <td data-label={`B · ${lb}`} className="num"><Side value={row.b} status={row.statusB} /></td>
              <td data-label="Diferencia" className={`num ${row.diff == null ? "" : row.diff < 0 ? "gerencia-down" : row.diff > 0 ? "gerencia-up" : ""}`}>{row.diff == null ? "—" : `${row.diff > 0 ? "+" : ""}${money(row.diff, "USD")}`}</td>
              <td data-label="%" className="num">{row.pct == null && (row.statusA || row.statusB || row.noPct) ? <small className="muted">no comparable</small> : <Change value={row.pct} />}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

const canalMap = (byCanal) => new Map(CANALES.map(([id, text]) => [id, { label: text, usd: byCanal[id].usd, ars: byCanal[id].ars }]));

export function GerenciaComparacion({ supabase = null, today = arToday() }) {
  const [pickA, setPickA] = useState(() => defaultPick("mes", today, 0));
  const [pickB, setPickB] = useState(() => defaultPick("mes", today, 1));
  const periodA = useMemo(() => resolvePeriod(pickA, today), [pickA, today]);
  const periodB = useMemo(() => resolvePeriod(pickB, today), [pickB, today]);
  const config = useGerenciaConfig(Boolean(supabase));
  const a = useGroupedSales(supabase, config.loading ? null : periodA, config.data);
  const b = useGroupedSales(supabase, config.loading ? null : periodB, config.data);
  const coverage = useCoverage(supabase);
  if (!supabase) return <OfflineNotice what="La comparación de ventas" />;
  const ready = a.data && b.data;
  const la = periodA?.label || "A"; const lb = periodB?.label || "B";
  const gapsA = periodGaps(coverage.data, periodA); const gapsB = periodGaps(coverage.data, periodB);
  const comparable = !gapsA.length && !gapsB.length;
  const noPct = (rows) => (comparable ? rows : rows.map((row) => ({ ...row, pct: null, noPct: true })));
  const totalRows = ready ? [{ key: "total", label: "Total", a: a.data.breakdown.total.usd, b: b.data.breakdown.total.usd }].map((row) => ({ ...row, diff: row.a - row.b, pct: comparable ? pctChange(row.a, row.b) : null })) : [];
  const totalArs = ready ? { a: a.data.breakdown.total.ars, b: b.data.breakdown.total.ars } : null;
  return (
    <section className="panel gerencia-comparacion">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · dólares sin IVA (al dólar de cada factura)</span><h2>Comparar dos períodos</h2></div></div>
      <div className="gerencia-pickers">
        <PeriodPicker label="A" value={pickA} onChange={setPickA} today={today} />
        <PeriodPicker label="B (contra)" value={pickB} onChange={setPickB} today={today} />
      </div>
      {a.error || b.error ? <p className="form-notice">No se pudieron leer las ventas: {a.error || b.error}</p> : !ready ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
        <>
          <div className="gerencia-kpi-grid">
            <Kpi label={`A · ${la}`} value={money(totalRows[0].a, "USD")} sub={<small className="muted">{money(totalArs.a)}</small>} />
            <Kpi label={`B · ${lb}`} value={money(totalRows[0].b, "USD")} sub={<small className="muted">{money(totalArs.b)}</small>} />
            <Kpi label="Diferencia" tone={!comparable ? "muted" : totalRows[0].diff < 0 ? "bad" : "ok"} value={`${totalRows[0].diff > 0 ? "+" : ""}${money(totalRows[0].diff, "USD")}`} sub={comparable ? <Change value={totalRows[0].pct} /> : <small className="muted">no comparable: faltan datos</small>} />
          </div>
          {!comparable && <p className="quote-warn small">{[...gapsA.map((gap) => `A: ${gap.name} ${gap.text}`), ...gapsB.map((gap) => `B: ${gap.name} ${gap.text}`)].join(" · ")}. Los % de esas partes no se muestran.</p>}
          <CompareTable title="Canal" rows={noPct(compareMaps(canalMap(a.data.breakdown.byCanal), canalMap(b.data.breakdown.byCanal)))} la={la} lb={lb} />
          <CompareTable title="Vendedor" rows={noPct(compareMaps(sellerMap(a.data.grouped), sellerMap(b.data.grouped)))} la={la} lb={lb} />
          <CompareTable title="Empresa y canal" rows={compareCanal(a.data.breakdown.canal, b.data.breakdown.canal, coverage.data, periodA, periodB)} la={la} lb={lb} />
          <CompareTable title="Producto (los 15 que más venden)" rows={noPct(compareMaps(a.data.breakdown.product, b.data.breakdown.product, { top: 15 }))} la={la} lb={lb} />
          <p className="muted small">Verde = A vendió más que B; rojo = menos. «Sin detalle»: comprobantes sin renglones (van en pesos, no en dólares).</p>
          {coverage.data ? <p className="muted small">Hay datos en dólares desde: {coverageText(coverage.data)}.</p> : null}
        </>
      )}
    </section>
  );
}
