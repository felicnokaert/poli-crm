// Gerencia (02/12; v2 el mismo día, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Una sola pantalla con pestañas. Cada parte se dibuja (y lee sus datos) recién cuando se abre su pestaña. Qué pestañas
// ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»). La lógica de los números: src/gerencia-model.mjs.
import { Fragment, useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GERENCIA_TAB_KEY } from "./gerencia-tabs.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { CANALES, PERIOD_TYPES, companyName, compareCanal, compareMaps, coverageText, defaultPick, goalFor, goalProgress, groupSellerRows, monthSeries, pctChange, periodGaps, periodOptions, previousPeriod, resolvePeriod, salesBreakdown, saldosResumen, sellerDirectory, sellerMap, summarizeSalesRows, tesoreria } from "./gerencia-model.mjs";
import { loadCoverage, loadGerenciaConfig, loadHistorico, loadNonProductMarks, loadPeriodSales, loadReclamos, loadSaldos, loadComparacionFast, loadSellersFast, loadTeamUsers, loadVentasMensual, loadVentasResumen, saveGerenciaConfig } from "./gerencia-data.js";
import { useRecibos } from "./RecibosNativo.jsx";

export const GERENCIA_GO = "poliplast:gerencia-ir";
export const goToGerencia = (path) => { try { window.dispatchEvent(new CustomEvent(GERENCIA_GO, { detail: path })); } catch { /* sin ventana */ } };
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
  // 03/12: un enlace de una pestaña a otra (Equipo → «Ver el detalle en Ventas → Por vendedor»).
  useEffect(() => {
    const go = (event) => {
      const [nextTab, nextPart] = String(event?.detail || "").split("/");
      if (!nextTab) return;
      setTabId(nextTab);
      if (nextPart) setParts((current) => ({ ...current, [nextTab]: nextPart }));
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* sin scroll */ }
    };
    window.addEventListener(GERENCIA_GO, go);
    return () => window.removeEventListener(GERENCIA_GO, go);
  }, []);
  if (!tab) return <section className="panel"><p className="muted">Todavía no tenés pestañas de Gerencia habilitadas. Pedíselas a Felipe.</p></section>;
  const render = renderers[part.id];
  return (
    <div className="content-stack gerencia">
      <section className="panel gerencia-head">
        <div className="segmented gerencia-tabs" role="tablist" aria-label="Gerencia">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === tab.id} className={item.id === tab.id ? "selected" : ""} onClick={() => setTabId(item.id)}>{item.titulo || item.label}</button>)}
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
      <strong>{loading ? <span className="ger-skel" style={{ width: "60%", height: 20 }} aria-hidden="true" /> : value}</strong>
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
// 03/12 (velocidad): la configuración pasa por una función de Vercel (a veces tarda 1 o 2 s en despertar). Se guarda la
// última en este navegador (sessionStorage) y se muestra enseguida; cuando llega la nueva, se actualiza.
const CONFIG_KEY = "poliplast-gerencia-config";
const readConfigCache = () => { try { const value = JSON.parse(sessionStorage.getItem(CONFIG_KEY) || "null"); return value && typeof value === "object" ? value : null; } catch { return null; } };
const saveConfigCache = (data) => { try { sessionStorage.setItem(CONFIG_KEY, JSON.stringify(data)); } catch { /* sin almacenamiento */ } };
let configPromise = null; let configAt = 0;
const fetchConfig = () => {
  if (!configPromise || Date.now() - configAt > 5 * 60 * 1000) {
    configAt = Date.now();
    configPromise = loadGerenciaConfig().then((data) => { saveConfigCache(data); return data; });
    configPromise.catch(() => { configPromise = null; });
  }
  return configPromise;
};
function useGerenciaConfig(enabled) {
  const [state, setState] = useState(() => {
    const cached = enabled ? readConfigCache() : null;
    return { loading: Boolean(enabled) && !cached, data: cached, error: "" };
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    if (tick) configPromise = null;
    fetchConfig().then((data) => { if (alive) setState({ loading: false, data, error: "" }); }).catch((failure) => { if (alive) setState((current) => ({ loading: false, data: current.data, error: current.data ? "" : failure?.message || String(failure) })); });
    return () => { alive = false; };
  }, [enabled, tick]);
  return { ...state, reload: () => setTick((n) => n + 1), set: (data) => { saveConfigCache(data); configPromise = Promise.resolve(data); setState({ loading: false, data, error: "" }); } };
}

// Ventas de un período agrupadas por vendedor (02/12 v3: con canal y la lista de vendedores configurable).
// 03/12: las ventas se piden a la vez que la lista de vendedores (antes esperaban a que llegara la configuración).
// fast: «Por vendedor» usa las filas ya agrupadas de la base (gerencia_ventas) si la migración está aplicada.
function useGroupedSales(supabase, period, config = null, configReady = true, { fast = false } = {}) {
  const raw = useLoad(supabase && period ? async () => {
    if (fast === "comparacion") {
      const [quick, team] = await Promise.all([loadComparacionFast(supabase, period), loadTeamUsers(supabase)]);
      if (quick) return { sales: quick, team, breakdown: quick.breakdown };
    } else if (fast) {
      const [quick, team] = await Promise.all([loadSellersFast(supabase, period), loadTeamUsers(supabase)]);
      if (quick) return { sales: quick, team, breakdown: { sellers: quick.sellers, pv: quick.pv, total: quick.total } };
    }
    const [sales, team, marked] = await Promise.all([loadPeriodSales(supabase, period), loadTeamUsers(supabase), loadNonProductMarks(supabase)]);
    return { sales, team, breakdown: salesBreakdown(sales, { marked }) };
  } : null, [supabase, period?.from, period?.to, fast]);
  const data = useMemo(() => {
    if (!raw.data || !configReady) return null;
    const { sales, team, breakdown } = raw.data;
    const users = team.complete ? team.users : [];
    const directory = sellerDirectory({ names: sales.names, emails: sales.emails, users, roles: config?.roles && Object.keys(config.roles).length ? config.roles : null, overrides: config?.overrides || {} });
    return { ...sales, directory, grouped: groupSellerRows(sales.rows, directory, breakdown.sellers, breakdown.pv), breakdown, teamComplete: team.complete };
  }, [raw.data, config, configReady]);
  return { loading: raw.loading || (Boolean(raw.data) && !configReady), error: raw.error, data };
}

function useCoverage(supabase) {
  return useLoad(supabase ? () => loadCoverage(supabase) : null, [supabase]);
}

// ── Resumen (03/12 v4, Felipe: «¿vos creés que dan ganas de verlo?»): números grandes con flecha contra el período
// anterior, ventas de 12 meses en barras, canales, empresas. Lo que no tiene dato no se muestra (se explica en una
// línea abajo). Velocidad: ventas agrupadas en la base (gerencia_ventas) y todo se pide a la vez.
const RESUMEN_TYPES = [["mes", "Mes"], ["trimestre", "Trimestre"], ["semestre", "Semestre"], ["anio", "Año"], ["rango", "Rango"]];
const usdShort = (value) => {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  if (abs >= 1e6) return `USD ${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 2 })} M`;
  if (abs >= 1e4) return `USD ${Math.round(n / 1e3).toLocaleString("es-AR")} mil`;
  return money(n, "USD");
};
const pesosShort = (value) => {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1e6) return `$ ${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  return money(n);
};
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "");

function Arrow({ down = false }) {
  return <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" className="ger-arrow"><path d={down ? "M5 9 1 4h8z" : "M5 1 9 6H1z"} fill="currentColor" /></svg>;
}
/** Cambio contra el período anterior. good = 'up' (más es mejor) o 'down' (menos es mejor, ej. reclamos). */
export function Delta({ value, against = "", good = "up" }) {
  if (value == null) return against ? <span className="ger-delta is-flat">sin dato de {against}</span> : null;
  const better = good === "up" ? value > 0 : value < 0;
  const tone = value === 0 ? "is-flat" : better ? "is-good" : "is-bad";
  return (
    <span className={`ger-delta ${tone}`} title={against ? `Contra ${against}` : undefined}>
      {value !== 0 ? <Arrow down={value < 0} /> : null}
      {value > 0 ? "+" : ""}{value} %{against ? <small> vs {against}</small> : null}
    </span>
  );
}

/** Barras de los últimos 12 meses (el último es el período en curso). */
function MonthBars({ series = [], loading = false }) {
  if (loading) return <div className="ger-bars is-loading" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ height: `${30 + ((i * 37) % 60)}%` }} />)}</div>;
  if (!series.length || !series.some((point) => point.usd > 0)) return null;
  const max = Math.max(...series.map((point) => point.usd), 1);
  const best = series.reduce((top, point) => (point.usd > top.usd ? point : top), series[0]);
  return (
    <figure className="ger-bars-wrap">
      <div className="ger-bars" role="img" aria-label={`Ventas por mes en dólares, últimos ${series.length} meses. El mejor: ${best.label} con ${usdShort(best.usd)}.`}>
        {series.map((point, index) => (
          <i key={point.mes} className={index === series.length - 1 ? "is-now" : point === best ? "is-best" : ""} style={{ height: `${Math.max(3, (Math.max(0, point.usd) / max) * 100)}%` }} title={`${point.label}: ${usdShort(point.usd)}`} />
        ))}
      </div>
      <figcaption><span>{series[0].label}</span><span>Mejor: {best.label} · {usdShort(best.usd)}</span><span>{series[series.length - 1].label}</span></figcaption>
    </figure>
  );
}

function SkeletonLine({ width = "60%" }) { return <span className="ger-skel" style={{ width }} aria-hidden="true" />; }

function StatCard({ label, value, sub = null, tone = "", loading = false, children = null }) {
  return (
    <article className={`ger-stat${tone ? ` is-${tone}` : ""}`} aria-busy={loading || undefined}>
      <span className="ger-stat-label">{label}</span>
      {loading ? <><SkeletonLine width="70%" /><SkeletonLine width="45%" /></> : (
        <>
          <strong className="ger-stat-value">{value}</strong>
          {sub ? <div className="ger-stat-sub">{sub}</div> : null}
          {children}
        </>
      )}
    </article>
  );
}

function HistoryBadge({ data }) {
  if (!data) return null;
  const empresas = Object.entries(data.empresas || {});
  if (!empresas.length && data.enabled !== false) return <p className="ger-history muted small">Histórico de productos: arranca esta noche (lee los renglones desde la primera factura).</p>;
  if (data.enabled === false) return <p className="ger-history muted small">Histórico de productos: pausado.</p>;
  const pct = Number(data.pct);
  const desde = empresas.map(([company, value]) => `${companyName(company)} ${shortDate(value.desde) || "—"}`).join(" · ");
  return (
    <div className="ger-history" title={desde}>
      <span className="small"><strong>Histórico de productos:</strong> {data.terminado ? "completo" : `${Number.isFinite(pct) ? pct : 0} %`}{desde ? <span className="muted"> · desde {desde}</span> : null}</span>
      {!data.terminado ? <span className="ger-history-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number.isFinite(pct) ? pct : 0} aria-label="Avance del histórico"><i style={{ width: `${Number.isFinite(pct) ? pct : 0}%` }} /></span> : null}
    </div>
  );
}

export function GerenciaResumen({ supabase = null, today = arToday(), bajosMinimo = null, show = {} }) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  const period = useMemo(() => resolvePeriod(pick, today), [pick, today]);
  const prev = useMemo(() => previousPeriod(pick, today), [pick, today]);
  const ventasOn = show.ventas !== false;
  const now = useLoad(supabase && period && ventasOn ? async () => summarizeSalesRows((await loadVentasResumen(supabase, period)).rows) : null, [supabase, period?.from, period?.to]);
  const before = useLoad(supabase && prev && ventasOn ? async () => summarizeSalesRows((await loadVentasResumen(supabase, prev)).rows) : null, [supabase, prev?.from, prev?.to]);
  const yearFrom = useMemo(() => { const [y, m] = today.slice(0, 7).split("-").map(Number); const idx = y * 12 + (m - 1) - 11; return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`; }, [today]);
  // Barras de 12 meses (a la vez que lo demás). Sin la función de la base se dibujan los últimos 6 meses: un año entero
  // de renglones tardaba varios segundos.
  const monthsReady = Boolean(supabase && ventasOn);
  const sixFrom = useMemo(() => { const [y, m] = today.slice(0, 7).split("-").map(Number); const idx = y * 12 + (m - 1) - 5; return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`; }, [today]);
  const monthly = useLoad(monthsReady ? async () => {
    const rows = await loadVentasMensual(supabase, { from: yearFrom, to: today, fallbackFrom: sixFrom });
    const months = rows.partial ? 6 : 12;
    return monthSeries(rows, today.slice(0, 7), months);
  } : null, [monthsReady, supabase, yearFrom, sixFrom, today]);
  const coverage = useCoverage(ventasOn ? supabase : null);
  const historico = useLoad(supabase && ventasOn ? () => loadHistorico(supabase) : null, [supabase]);
  const saldos = useLoad(supabase && show.saldos !== false ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const reclamos = useLoad(supabase && period && show.reclamos !== false ? async () => {
    const from = prev && prev.from < period.from ? prev.from : period.from;
    const rows = await loadReclamos(supabase, from);
    const inRange = (range) => rows.filter((row) => { const d = String(row.fecha).slice(0, 10); return range && d >= range.from && d <= range.to; }).length;
    return { now: inRange(period), before: prev ? inRange(prev) : null };
  } : null, [supabase, period?.from, period?.to, prev?.from, prev?.to]);
  const cajas = useRecibos("cajas", {}, Boolean(supabase) && show.tesoreria !== false);
  if (!supabase) return <OfflineNotice what="El resumen de Gerencia" />;
  const a = now.data; const b = before.data;
  const gaps = [...periodGaps(coverage.data, period), ...periodGaps(coverage.data, prev)];
  const comparable = !gaps.length;
  const prevText = prev ? `${prev.partial ? "mismos días de " : ""}${prev.label}` : "";
  const prevShort = prev ? prev.label : "";
  const change = (x, y) => (comparable && b ? pctChange(x, y) : null);
  const s = saldos.data;
  const cajasList = cajas.data?.cajas || [];
  const plataRaw = cajasList.length ? tesoreria(cajasList).total : null;
  // Sin saldo en ninguna caja no se muestra «$ 0» (sería un dato vacío): se explica abajo.
  const plata = plataRaw && (Number(plataRaw.ARS) || Number(plataRaw.USD)) ? plataRaw : null;
  const canalTotal = a ? CANALES.reduce((sum, [id]) => sum + Math.max(0, a.byCanal[id].usd), 0) : 0;
  const notes = [];
  if (show.tesoreria !== false && !cajas.loading && !plata) notes.push(cajas.code === "sin_permiso" ? "Plata en cajas: tu usuario no ve Cobros." : cajas.error && cajas.code !== "sin_clave" ? "Plata en cajas: no se pudo leer Cobros." : cajasList.length ? "Plata en cajas: todas las cajas de Cobros están en cero." : "Plata en cajas: todavía no hay cajas cargadas en Cobros.");
  if (saldos.error) notes.push(`Saldos: no se pudieron leer (${saldos.error}).`);
  if (reclamos.error) notes.push("Reclamos: no se pudieron leer.");
  return (
    <section className="panel gerencia-resumen ger-res">
      <header className="ger-res-head">
        <div><h2>Resumen de la empresa</h2><p className="muted small">{period?.label}{prev ? ` · comparado con ${prevText}` : ""}</p></div>
        <PeriodPicker label="Período" value={pick} onChange={setPick} today={today} types={RESUMEN_TYPES} />
      </header>
      {ventasOn && (
        <div className="ger-res-hero">
          <article className="ger-hero" aria-busy={now.loading || undefined}>
            <span className="ger-stat-label">Ventas sin IVA</span>
            {now.error ? <p className="form-notice">No se pudieron leer las ventas: {now.error}</p> : now.loading || !a ? <><SkeletonLine width="55%" /><SkeletonLine width="35%" /></> : !a.comprobantes ? <p className="muted">Sin ventas cargadas en el período.</p> : (
              <>
                <strong className="ger-hero-value">{money(a.usd, "USD")}</strong>
                <div className="ger-stat-sub"><Delta value={change(a.usd, b?.usd)} against={prevShort} /><span className="muted">{money(a.ars)} · {a.comprobantes.toLocaleString("es-AR")} comprobantes</span></div>
              </>
            )}
            <MonthBars series={monthly.data || []} loading={(monthly.loading || !monthsReady) && !monthly.data} />
          </article>
          <article className="ger-hero ger-hero-canal" aria-busy={now.loading || undefined}>
            <span className="ger-stat-label">Por canal</span>
            {now.loading || !a ? <><SkeletonLine width="100%" /><SkeletonLine width="80%" /><SkeletonLine width="70%" /></> : !canalTotal ? <p className="muted small">Sin ventas en dólares para repartir por canal.</p> : (
              <>
                <div className="gerencia-canal-bar is-big" aria-hidden="true">{CANALES.map(([id]) => { const pct = canalTotal ? Math.max(0, a.byCanal[id].usd) / canalTotal * 100 : 0; return pct > 0 ? <i key={id} className={`is-${id}`} style={{ width: `${pct}%` }} /> : null; })}</div>
                <ul className="ger-canal-list">
                  {CANALES.map(([id, text]) => (
                    <li key={id}>
                      <span className="ger-dot"><i className={`is-${id}`} />{text}</span>
                      <strong>{usdShort(a.byCanal[id].usd)}</strong>
                      <span className="muted small">{canalTotal ? `${Math.round(Math.max(0, a.byCanal[id].usd) / canalTotal * 100)} %` : "—"}</span>
                      <Delta value={change(a.byCanal[id].usd, b?.byCanal?.[id]?.usd)} />
                    </li>
                  ))}
                </ul>
                {a.byCompany.length > 1 ? (
                  <div className="ger-companies" aria-label="Por empresa">
                    {a.byCompany.map((row) => { const max = Math.max(...a.byCompany.map((x) => x.usd), 1); return (
                      <div key={row.company} className="ger-company"><span>{row.name}</span><span className="ger-company-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.max(0, row.usd) / max * 100)}%` }} /></span><strong>{usdShort(row.usd)}</strong></div>
                    ); })}
                  </div>
                ) : null}
              </>
            )}
          </article>
        </div>
      )}
      <div className="ger-res-grid">
        {show.saldos !== false && !saldos.error && (
          <StatCard label="Nos deben hoy" loading={saldos.loading} tone={s && (s.deben.USD.mas > 0 || s.deben.ARS.mas > 0) ? "warn" : ""} value={s ? (s.deben.USD.total || !s.deben.ARS.total ? money(s.deben.USD.total, "USD") : pesosShort(s.deben.ARS.total)) : ""}
            sub={s ? <><span className="muted">{s.deben.USD.total && s.deben.ARS.total ? `y ${pesosShort(s.deben.ARS.total)} en pesos · ` : ""}{s.clientesDeben} {s.clientesDeben === 1 ? "cliente" : "clientes"}</span>{s.deben.USD.mas > 0 || s.deben.ARS.mas > 0 ? <span className="ger-pill is-warn">Más de 60 días: {[s.deben.USD.mas ? usdShort(s.deben.USD.mas) : "", s.deben.ARS.mas ? pesosShort(s.deben.ARS.mas) : ""].filter(Boolean).join(" y ")}</span> : null}</> : null} />
        )}
        {show.saldos !== false && !saldos.error && (saldos.loading || (s && (s.favor.USD.total || s.favor.ARS.total))) ? (
          <StatCard label="A favor de clientes" loading={saldos.loading} value={s ? (s.favor.USD.total ? money(s.favor.USD.total, "USD") : pesosShort(s.favor.ARS.total)) : ""} sub={s ? <span className="muted">{s.clientesFavor} clientes{s.favor.USD.total && s.favor.ARS.total ? ` · y ${pesosShort(s.favor.ARS.total)}` : ""}</span> : null} />
        ) : null}
        {show.tesoreria !== false && (cajas.loading && !cajas.data ? <StatCard label="Plata en cuentas y cajas" loading /> : plata ? (
          <StatCard label="Plata en cuentas y cajas" value={pesosShort(plata.ARS)} sub={<span className="muted">{plata.USD ? `${money(plata.USD, "USD")} · ` : ""}sin MASTIN ni SERCOB</span>} />
        ) : null)}
        {show.stock !== false && bajosMinimo != null && (
          <StatCard label="Bajo el stock mínimo" tone={bajosMinimo.length ? "bad" : "ok"} value={bajosMinimo.length ? `${bajosMinimo.length} ${bajosMinimo.length === 1 ? "producto" : "productos"}` : "Todo en orden"}
            sub={<span className="muted">{bajosMinimo.length ? `${bajosMinimo.slice(0, 3).map((row) => row.nombre || row.sku).join(" · ")}${bajosMinimo.length > 3 ? "…" : ""}` : "de los que tienen mínimo cargado"}</span>} />
        )}
        {show.reclamos !== false && !reclamos.error && (
          <StatCard label="Reclamos de Mercado Libre" loading={reclamos.loading} tone={reclamos.data?.now ? "warn" : ""} value={reclamos.data ? String(reclamos.data.now) : ""}
            sub={reclamos.data ? <Delta value={reclamos.data.before ? pctChange(reclamos.data.now, reclamos.data.before) : null} against={reclamos.data.before ? prevShort : ""} good="down" /> : null}>
            {reclamos.data && !reclamos.data.before ? <span className="muted small">{prevShort}: 0</span> : null}
          </StatCard>
        )}
      </div>
      {gaps.length > 0 && (() => {
        const uniq = [...new Map(gaps.map((gap) => [gap.company, gap])).values()];
        return <p className="muted small ger-gap-note" title={uniq.map((gap) => `${gap.name}: ${gap.text}`).join(" · ")}>Faltan datos de {uniq.map((gap) => gap.name).join(", ")}: por eso no se ve el % de cambio.</p>;
      })()}
      <footer className="ger-res-foot">
        <HistoryBadge data={historico.data} />
        {notes.map((note) => <p key={note} className="muted small">{note}</p>)}
        <p className="muted small">Ventas sin IVA, sin ajustes ni impuesto interno. Saldos, plata y stock son de hoy. Pesos y dólares nunca se suman.</p>
      </footer>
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
  const state = useGroupedSales(supabase, period, config.data, !config.loading, { fast: true });
  const coverage = useCoverage(supabase);
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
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
              {rows.map((row) => {
                const expanded = open.has(row.id);
                const hasDetail = (row.detail?.length || 0) > 0 || (row.parts?.length || 0) > 0;
                return (
                  <Fragment key={row.id}>
                    <tr className={`${row.id === "otros" || row.channel ? "is-otros" : ""}${expanded ? " is-open" : ""}`}>
                      <td data-label="Vendedor">
                        {hasDetail ? (
                          <button type="button" className="ger-row-toggle" aria-expanded={expanded} onClick={() => toggle(row.id)}>
                            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 1.5 7 5l-4 3.5z" fill="currentColor" /></svg>
                            <strong>{row.name}</strong>
                          </button>
                        ) : <strong>{row.name}</strong>}
                      </td>
                      <td data-label="Dólares" className="num">{money(row.usd, "USD")}</td>
                      <td data-label="Canal"><CanalSplit row={row} /></td>
                      <td data-label="Objetivo">{row.id === "otros" || row.channel ? <span className="muted small">—</span> : <GoalCell usd={row.usd} goal={goalFor(meses, row.id, period?.from, period?.to)} />}</td>
                      <td data-label="Pesos" className="num">{money(row.ars)}</td>
                      <td data-label="Comprobantes" className="num">{row.comprobantes}</td>
                      <td data-label="Clientes" className="num">{row.channel ? "—" : row.clients}</td>
                    </tr>
                    {expanded ? (
                      <tr className="ger-detail-row"><td colSpan={7} data-label="">
                        {row.parts?.length ? (
                          <ul className="ger-detail-list">
                            {row.parts.map((part) => (
                              <li key={part.id}><span><strong>{part.name}</strong> <span className="muted small">{part.why}{part.id !== "sin-vendedor" && /^\d+$/.test(part.id) ? ` · n.º ${part.id}` : ""}</span></span><span className="num">{money(part.usd, "USD")}</span><span className="muted small num">{part.comprobantes} comp.</span></li>
                            ))}
                          </ul>
                        ) : null}
                        {row.detail?.length ? (
                          <ul className="ger-detail-list">
                            {row.detail.map((item) => (
                              <li key={`${item.company}|${item.pv}|${item.canal}`}>
                                <span><strong>{companyName(item.company)}</strong> <span className="muted small">PV {item.pv} · <span className="ger-dot"><i className={`is-${item.canal}`} />{CANAL_TEXT[item.canal] || item.canal}</span></span></span>
                                <span className="num">{money(item.usd, "USD")}</span>
                                <span className="muted small num">{item.pct == null ? "—" : `${item.pct} %`} · {item.comprobantes} comp.</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </td></tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table></div>
          {gaps.length ? <p className="quote-warn small">Datos incompletos en el período: {gaps.map((gap) => `${gap.name} (${gap.text})`).join(" · ")}.</p> : null}
          {others ? <p className="muted small">«Otros» junta a quien no está marcado como vendedor y las facturas sin vendedor: tocá «Otros» para ver quiénes son.</p> : null}
          <p className="muted small">Tocá un vendedor para ver en qué empresa y punto de venta vendió. Canal: Mercado Libre = toda factura de ML, la haga quien la haga; Shopify = la tienda; Directa = el resto.</p>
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

const CANAL_TEXT = Object.fromEntries(CANALES);
const canalMap = (byCanal) => new Map(CANALES.map(([id, text]) => [id, { label: text, usd: byCanal[id].usd, ars: byCanal[id].ars }]));

export function GerenciaComparacion({ supabase = null, today = arToday() }) {
  const [pickA, setPickA] = useState(() => defaultPick("mes", today, 0));
  const [pickB, setPickB] = useState(() => defaultPick("mes", today, 1));
  const periodA = useMemo(() => resolvePeriod(pickA, today), [pickA, today]);
  const periodB = useMemo(() => resolvePeriod(pickB, today), [pickB, today]);
  const config = useGerenciaConfig(Boolean(supabase));
  const a = useGroupedSales(supabase, periodA, config.data, !config.loading, { fast: "comparacion" });
  const b = useGroupedSales(supabase, periodB, config.data, !config.loading, { fast: "comparacion" });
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
