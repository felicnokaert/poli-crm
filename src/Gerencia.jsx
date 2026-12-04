// Gerencia (02/12; v2 el mismo día, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Una sola pantalla con pestañas. Cada parte se dibuja (y lee sus datos) recién cuando se abre su pestaña. Qué pestañas
// ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»). La lógica de los números: src/gerencia-model.mjs.
import { Fragment, useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GERENCIA_TAB_KEY } from "./gerencia-tabs.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { CANALES, PERIOD_TYPES, SELLER_NOTES, companyName, defaultPick, monthSeries, pctChange, periodGaps, periodOptions, previousPeriod, resolvePeriod, saldosResumen, sellerDirectory, summarizeSalesRows, tesoreria } from "./gerencia-model.mjs";
import { GOAL_DIMS, RAZONES, assignmentsMap, attributeRows, boardTotals, canalesPorRazon, complianceLines, dimValues, goalKey, sellerBoard, sellerGoals } from "./gerencia-vendedores.mjs";
import { loadCoverage, loadDollarRate, loadGerenciaConfig, loadHistorico, loadSaldos, loadTeamUsers, loadVendedoresBoard, loadVentasMensual, loadVentasResumen, saveGerenciaConfig } from "./gerencia-data.js";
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
  const cajas = useRecibos("cajas", {}, Boolean(supabase) && show.tesoreria !== false);
  // 04/12: la plata de las cajas en pesos se muestra en dólares al dólar BNA de hoy (es plata de hoy, no un comprobante).
  const dollar = useLoad(supabase && show.tesoreria !== false ? () => loadDollarRate() : null, [supabase]);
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
                <div className="ger-stat-sub"><Delta value={change(a.usd, b?.usd)} against={prevShort} /><span className="muted">{a.comprobantes.toLocaleString("es-AR")} comprobantes</span></div>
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
          <StatCard label="Nos deben hoy" loading={saldos.loading} tone={s && s.debenUsd.mas > 0 ? "warn" : ""} value={s ? money(s.debenUsd.total, "USD") : ""}
            sub={s ? <><span className="muted">{s.clientesDeben} {s.clientesDeben === 1 ? "cliente" : "clientes"}</span>{s.debenUsd.mas > 0 ? <span className="ger-pill is-warn">Más de 60 días: {usdShort(s.debenUsd.mas)}</span> : null}</> : null} />
        )}
        {show.tesoreria !== false && (cajas.loading && !cajas.data ? <StatCard label="Plata en cuentas y cajas" loading /> : plata ? (
          <StatCard label="Plata en cuentas y cajas" value={dollar.data ? usdShort((Number(plata.USD) || 0) + (Number(plata.ARS) || 0) / dollar.data) : pesosShort(plata.ARS)} sub={<span className="muted">{dollar.data ? `pesos al dólar BNA de hoy ($ ${dollar.data.toLocaleString("es-AR")}) · ` : ""}sin MASTIN ni SERCOB</span>} />
        ) : null)}
        {show.stock !== false && bajosMinimo != null && (
          <StatCard label="Bajo el stock mínimo" tone={bajosMinimo.length ? "bad" : "ok"} value={bajosMinimo.length ? `${bajosMinimo.length} ${bajosMinimo.length === 1 ? "producto" : "productos"}` : "Todo en orden"}
            sub={bajosMinimo.length ? <span className="muted">{`${bajosMinimo.slice(0, 3).map((row) => row.nombre || row.sku).join(" · ")}${bajosMinimo.length > 3 ? "…" : ""}`}</span> : null} />
        )}
      </div>
      {gaps.length > 0 && (() => {
        const uniq = [...new Map(gaps.map((gap) => [gap.company, gap])).values()];
        return <p className="muted small ger-gap-note" title={uniq.map((gap) => `${gap.name}: ${gap.text}`).join(" · ")}>Faltan datos de {uniq.map((gap) => gap.name).join(", ")}: por eso no se ve el % de cambio.</p>;
      })()}
      <footer className="ger-res-foot">
        <HistoryBadge data={historico.data} />
        {notes.map((note) => <p key={note} className="muted small">{note}</p>)}
        <p className="muted small">Todo en dólares sin IVA: cada factura en pesos al dólar de esa factura; no suman impuesto interno, envíos, fletes ni intereses. Saldos, plata y stock son de hoy.</p>
      </footer>
    </section>
  );
}

// ── Ventas → Por vendedor (04/12, Felipe: «la respuesta clara y acotada») ───────────────────────────────────────────
// Dólares netos (cada factura en pesos al dólar de esa factura; sin impuesto interno, envíos, fletes ni intereses),
// por razón social, con el % de cumplimiento del objetivo. Sin canal ni pesos. Lógica: src/gerencia-vendedores.mjs.
const SELLER_PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];
const usdCell = (value) => (Math.abs(Number(value) || 0) < 0.5 ? "—" : usdShort(value));

function ComplianceCell({ lines = [] }) {
  if (!lines.length) return <span className="muted small">sin objetivo</span>;
  return (
    <div className="gerencia-goal-list">
      {lines.map((line) => (
        <div key={`${line.dim}|${line.label}`} className="gerencia-goal">
          <div className="gerencia-goal-bar" role="progressbar" aria-valuenow={Math.min(100, line.pct ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={`Cumplimiento del objetivo ${line.label}`}><i className={line.pct >= 100 ? "is-done" : line.pct >= 70 ? "is-near" : ""} style={{ width: `${Math.min(100, line.pct ?? 0)}%` }} /></div>
          <small><strong>{line.pct} %</strong> {line.dim === "total" ? "" : `${line.label} · `}de {usdShort(line.goal)}</small>
        </div>
      ))}
    </div>
  );
}

function BreakdownList({ title, map }) {
  const entries = Object.entries(map || {}).filter(([, usd]) => Math.abs(usd) >= 0.5).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return null;
  return (
    <div className="ger-breakdown">
      <strong className="small">{title}</strong>
      <ul className="ger-detail-list">{entries.map(([key, usd]) => <li key={key}><span>{key}</span><span className="num">{money(usd, "USD")}</span></li>)}</ul>
    </div>
  );
}

// 04/12 (Felipe): por razón social, la venta directa y la de Mercado Libre (amarillo) y Shopify, en USD y %.
function CanalesPorRazon({ rows = [] }) {
  if (!rows.length) return null;
  return (
    <div className="ger-canal-razon">
      <h3 className="small">Por razón social: venta directa y Mercado Libre</h3>
      {rows.map((row) => (
        <div key={row.id} className="ger-canal-row">
          <div className="ger-canal-head"><strong>{row.label}</strong><span className="num">{money(row.total, "USD")}</span></div>
          <div className="ger-canal-bar" role="img" aria-label={row.parts.map((part) => `${part.name} ${part.pct} %`).join(", ")}>
            {row.parts.filter((part) => part.pct > 0).map((part) => <span key={part.canal} className={`ger-canal-seg is-${part.canal}`} style={{ width: `${Math.max(part.pct, 1.5)}%` }} />)}
          </div>
          <div className="ger-canal-legend small">
            {row.parts.map((part) => <span key={part.canal}><i className={`ger-canal-dot is-${part.canal}`} />{part.name}: {money(part.usd, "USD")} ({part.pct.toLocaleString("es-AR")} %)</span>)}
          </div>
        </div>
      ))}
    </div>
  );
}

export function GerenciaVendedores({ supabase = null, today = arToday() }) {
  const [pick, setPick] = useState(0);
  const period = useMemo(() => { const [type, index] = SELLER_PICKS[pick]; return resolvePeriod(defaultPick(type, today, index), today); }, [pick, today]);
  const config = useGerenciaConfig(Boolean(supabase));
  const raw = useLoad(supabase && period ? () => Promise.all([loadVendedoresBoard(supabase, period), loadTeamUsers(supabase)]) : null, [supabase, period?.from, period?.to]);
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const board = useMemo(() => {
    if (!raw.data || config.loading) return null;
    const [data, team] = raw.data;
    const directory = sellerDirectory({ names: data.names, emails: data.emails, users: team.complete ? team.users : [], roles: config.data?.roles && Object.keys(config.data.roles).length ? config.data.roles : null, overrides: config.data?.overrides || {} });
    const isSeller = (id) => directory.get(String(id))?.isSeller === true;
    const rows = attributeRows(data.rows, { isSeller, assignments: assignmentsMap(data.assignments.rows) });
    const list = sellerBoard(rows, directory);
    return { list, totals: boardTotals(list), directory, mlUsd: data.mlUsd, canales: canalesPorRazon(data.canalRows || []), assignmentsMissing: data.assignments.missing, source: data.source };
  }, [raw.data, config.data, config.loading]);
  if (!supabase) return <OfflineNotice what="El reporte de ventas por vendedor" />;
  const meses = config.data?.meses || {};
  const companies = RAZONES.filter(([id]) => board?.list.some((row) => Math.abs(row.byCompany[id] || 0) >= 0.5));
  return (
    <section className="panel gerencia-vendedores">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · dólares sin IVA · {period?.label}</span><h2>Ventas por vendedor</h2></div></div>
      <div className="segmented small gerencia-wrap" role="tablist" aria-label="Período">
        {SELLER_PICKS.map(([, , text], index) => <button key={text} type="button" role="tab" aria-selected={pick === index} className={pick === index ? "selected" : ""} onClick={() => setPick(index)}>{text}</button>)}
      </div>
      {raw.error ? <p className="form-notice">No se pudieron leer las ventas: {raw.error}</p> : raw.loading || !board ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !board.list.length ? <p className="muted small">Sin ventas en el período.</p> : (
        <>
          <CanalesPorRazon rows={board.canales} />
          <p className="small"><strong>Total venta directa:</strong> {money(board.totals.usd, "USD")}{board.mlUsd ? <span className="muted"> · Mercado Libre aparte: {money(board.mlUsd, "USD")}</span> : null}</p>
          <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-sellers">
            <thead><tr><th scope="col">Vendedor</th><th scope="col" className="num">Total</th>{companies.map(([id, label]) => <th key={id} scope="col" className="num">{label}</th>)}<th scope="col">Cumplimiento del objetivo</th><th scope="col" className="num">Clientes</th></tr></thead>
            <tbody>
              {board.list.map((row) => {
                const expanded = open.has(row.id);
                const goals = row.id === "otros" ? null : sellerGoals(meses, row.key, period?.from, period?.to);
                const lines = goals ? complianceLines(row, goals) : [];
                return (
                  <Fragment key={row.id}>
                    <tr className={`${row.id === "otros" ? "is-otros" : ""}${expanded ? " is-open" : ""}`}>
                      <td data-label="Vendedor">
                        <button type="button" className="ger-row-toggle" aria-expanded={expanded} onClick={() => toggle(row.id)}>
                          <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 1.5 7 5l-4 3.5z" fill="currentColor" /></svg>
                          <strong>{row.name}</strong>
                        </button>
                        {row.atribuido >= 0.5 ? <small className="muted ger-attr">incluye {usdShort(row.atribuido)} de clientes suyos facturados por otro</small> : null}
                      </td>
                      <td data-label="Total" className="num"><strong>{money(row.usd, "USD")}</strong></td>
                      {companies.map(([id, label]) => <td key={id} data-label={label} className="num">{usdCell(row.byCompany[id])}</td>)}
                      <td data-label="Cumplimiento del objetivo">{row.id === "otros" ? <span className="muted small">—</span> : <ComplianceCell lines={lines} />}</td>
                      <td data-label="Clientes" className="num">{row.clients}</td>
                    </tr>
                    {expanded ? (
                      <tr className="ger-detail-row"><td colSpan={4 + companies.length} data-label="">
                        {row.parts?.length ? (
                          <ul className="ger-detail-list">
                            {row.parts.map((part) => (
                              <li key={part.id}><span><strong>{part.name}</strong> <span className="muted small">{SELLER_NOTES[part.id] || (part.id === "sin-vendedor" ? "sin vendedor en la factura" : "no se cuenta como vendedor")}</span></span><span className="num">{money(part.usd, "USD")}</span></li>
                            ))}
                          </ul>
                        ) : null}
                        <div className="ger-breakdowns">
                          <BreakdownList title="Por unidad" map={row.byUnidad} />
                          <BreakdownList title="Por familia" map={row.byFamilia} />
                        </div>
                      </td></tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table></div>
          {board.list.some((row) => row.id === "otros") ? <p className="muted small">«Otros» junta lo facturado sin vendedor o por quien no es vendedor (POLIOCHO 0003 lo factura Francisco). Para repartirlo, cargá el vendedor en la ficha del cliente (Clientes → la empresa → «Vendedor»).{board.assignmentsMissing ? " Falta aplicar la tabla de vendedores por cliente en la base (lo aprueba Felipe)." : ""}</p> : null}
          <p className="muted small">Dólares sin IVA: cada factura en pesos al dólar de esa factura; no suman impuesto interno, envíos, fletes ni intereses. Mercado Libre va aparte (no es de un vendedor). Tocá un vendedor para verlo por unidad y familia.{board.source === "app" ? " Unidad y familia aparecen cuando se aplique la función nueva de la base." : ""}</p>
        </>
      )}
      {config.data?.canGoals && board ? <GoalsSetup config={config} board={board.list} today={today} /> : null}
      {config.error ? <p className="muted small">No se pudo leer quién es vendedor ({config.error}): se muestran todos los usuarios de la app.</p> : null}
    </section>
  );
}

// Objetivos del mes (administrador o gerencia). «Medir por»: total del vendedor, razón social, unidad o familia. Al ver
// un trimestre o un año, los objetivos de cada mes se suman.
function GoalsSetup({ config, board, today }) {
  const data = config.data;
  const sellers = board.filter((row) => row.id !== "otros");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [dim, setDim] = useState("total");
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  const months = useMemo(() => { const out = []; const [y, m] = today.slice(0, 7).split("-").map(Number); for (let i = -1; i < 4; i += 1) { const idx = y * 12 + (m - 1) + i; out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`); } return out; }, [today]);
  const saved = data.meses?.[month] || {};
  const values = dim === "total" ? [["", "Total"]] : dimValues(dim, board);
  const current = draft || saved;
  const set = (key, value) => setDraft({ ...current, [key]: value });
  async function save() {
    // El servidor entiende «12.500,50» y «12500» (lib/gerencia-config.mjs cleanGoals); vacío = sin objetivo.
    const clean = Object.fromEntries(Object.entries(current).filter(([, value]) => String(value ?? "").trim() !== ""));
    try {
      const result = await saveGerenciaConfig({ op: "save-goals", month, goals: clean });
      config.set({ ...data, meses: result.meses });
      setDraft(null); setStatus(`Objetivos de ${month.slice(5, 7)}/${month.slice(0, 4)} guardados.`);
    } catch (error) { setStatus(`No se pudo guardar: ${error.message}`); }
  }
  return (
    <div className="gerencia-setup">
      <details className="gerencia-setup-block">
        <summary>Objetivos (USD sin IVA)</summary>
        <div className="gerencia-goal-pick">
          <label className="small">Mes <select value={month} onChange={(event) => { setMonth(event.target.value); setDraft(null); }}>{months.map((value) => <option key={value} value={value}>{value.slice(5, 7)}/{value.slice(0, 4)}</option>)}</select></label>
          <label className="small">Medir por <select value={dim} onChange={(event) => setDim(event.target.value)}>{GOAL_DIMS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        </div>
        {!values.length ? <p className="muted small">Todavía no hay ventas clasificadas por {dim === "un" ? "unidad" : "familia"} (falta aplicar la función nueva de la base).</p> : (
          <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-goal-table">
            <thead><tr><th scope="col">Vendedor</th>{values.map(([id, label]) => <th key={id || "total"} scope="col" className="num">{label}</th>)}</tr></thead>
            <tbody>{sellers.map((row) => (
              <tr key={row.key}>
                <td data-label="Vendedor"><strong>{row.name}</strong></td>
                {values.map(([id, label]) => { const key = goalKey(row.key, dim, id); return <td key={id || "total"} data-label={label} className="num"><input inputMode="decimal" aria-label={`Objetivo de ${row.name}${id ? ` · ${label}` : ""}`} value={current[key] ?? ""} placeholder="—" onChange={(event) => set(key, event.target.value)} /></td>; })}
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="muted small">Se puede cargar el total y además por razón social, unidad o familia: cada uno se mide aparte. Al elegir un trimestre o un año arriba, se suman los objetivos de sus meses.</p>
        <button type="button" className="primary" onClick={save} disabled={!draft}>Guardar objetivos</button>
      </details>
      {status && <p className="form-notice">{status}</p>}
    </div>
  );
}
