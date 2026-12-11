// Gerencia (02/12; v2 el mismo día, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Una sola pantalla con pestañas. Cada parte se dibuja (y lee sus datos) recién cuando se abre su pestaña. Qué pestañas
// ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»). La lógica de los números: src/gerencia-model.mjs.
import { Fragment, useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GERENCIA_TAB_KEY } from "./gerencia-tabs.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { CANALES, PERIOD_TYPES, SELLER_NOTES, companyGoal, defaultPick, monthSeries, pctChange, periodGaps, periodOptions, previousPeriod, resolvePeriod, saldosResumen, sellerDirectory, summarizeSalesRows, tesoreria, vencidosResumen } from "./gerencia-model.mjs";
import { GOAL_DIMS, RAZONES, assignmentsMap, attributeRows, boardTotals, canalesPorRazon, complianceLines, dimValues, goalKey, goalTone, goalTree, sellerBoard, sellerGoals } from "./gerencia-vendedores.mjs";
import { OPCIONES_BASE, proyectarCaja } from "./caja-proyeccion.mjs";
import { adminFetch } from "./admin-api.mjs";
import { loadCoverage, loadDollarRate, loadGerenciaConfig, loadSaldos, loadTeamUsers, loadVendedoresBoard, loadVentasMensual, loadVentasResumen, saveGerenciaConfig } from "./gerencia-data.js";
import { useRecibos } from "./RecibosNativo.jsx";
import { BreakdownList, CompanyUnitTree, ComplianceCell, usdShort } from "./GerenciaParts.jsx";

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
        {tab.id !== "resumen" ? <p className="muted small gerencia-hint">{tab.hint}</p> : null}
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

// ── Resumen (6/12 v5, Felipe: «feo, no me gusta»): en el primer pantallazo lo que le importa al gerente. Cuatro números
// grandes con su cambio (ventas contra el objetivo y el período anterior, plata disponible hoy, lo vencido que nos deben
// y cómo queda la caja en 13 semanas), el gráfico de ventas de 12 meses por canal y, al costado, los canales y quién
// nos debe vencido. Sin notas de relleno: «USD sin IVA ⓘ» explica la cuenta al tocarlo. Todo se pide a la vez.
const RESUMEN_TYPES = [["mes", "Mes"], ["trimestre", "Trimestre"], ["semestre", "Semestre"], ["anio", "Año"], ["rango", "Rango"]];
const VENCIDO_DIAS = 30;

const pesosShort = (value) => {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1e6) return `$ ${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  return money(n);
};
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
// Dólares del Resumen sin centavos («USD 9.620», «USD 18 mil»): son números para mirar de un vistazo.
const usdNice = (value) => (Math.abs(Number(value) || 0) >= 1e4 ? usdShort(value) : `USD ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`);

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

function SkeletonLine({ width = "60%" }) { return <span className="ger-skel" style={{ width }} aria-hidden="true" />; }

/** Número grande del Resumen: rótulo, valor y una o dos líneas abajo. */
function Tile({ label, value, sub = null, tone = "", loading = false, title = undefined, children = null }) {
  return (
    <article className={`grs-tile${tone ? ` is-${tone}` : ""}`} aria-busy={loading || undefined}>
      <span className="grs-label">{label}</span>
      {loading ? <><SkeletonLine width="70%" /><SkeletonLine width="45%" /></> : (
        <>
          <strong className="grs-value" title={title}>{value}</strong>
          {sub ? <div className="grs-sub">{sub}</div> : null}
          {children}
        </>
      )}
    </article>
  );
}

/** «USD sin IVA ⓘ»: un toque abre la explicación de cómo se cuenta todo. */
function UsdInfo() {
  return (
    <details className="grs-info">
      <summary aria-label="USD sin IVA: cómo se cuentan los números">USD sin IVA <span aria-hidden="true">ⓘ</span></summary>
      <p>Ventas en dólares sin IVA: cada factura en pesos al dólar de esa factura. No suman impuesto interno, envíos, fletes ni intereses. Lo que nos deben y la plata son de hoy; la plata en pesos va al dólar BNA del día. «Vencido» = comprobantes de más de {VENCIDO_DIAS} días.</p>
    </details>
  );
}

/** Ventas de 12 meses apiladas por canal. Se toca una barra para ver su detalle (en el celular no hay «pasar el mouse»). */
function SalesChart({ series = [], loading = false }) {
  const [picked, setPicked] = useState(-1);
  if (loading) return <div className="grs-chart is-loading" aria-hidden="true"><div className="grs-bars">{Array.from({ length: 12 }, (_, i) => <span key={i} className="grs-col"><span className="grs-area"><span className="grs-stack" style={{ height: `${30 + ((i * 37) % 60)}%` }} /></span><small>&nbsp;</small></span>)}</div></div>;
  if (!series.length || !series.some((point) => point.usd > 0)) return <p className="muted small">Todavía no hay ventas en dólares para dibujar.</p>;
  const max = Math.max(...series.map((point) => point.usd), 1);
  const bestIndex = series.reduce((top, point, index) => (point.usd > series[top].usd ? index : top), 0);
  const index = picked >= 0 && picked < series.length ? picked : series.length - 1;
  const point = series[index];
  const total = Math.max(0, point.usd);
  const shares = CANALES.map(([id, text]) => ({ id, text, usd: Math.max(0, point.byCanal?.[id] || 0) })).filter((part) => part.usd >= 0.5);
  return (
    <figure className="grs-chart">
      <figcaption className="grs-readout" aria-live="polite">
        <strong>{point.label}{index === series.length - 1 ? " (en curso)" : ""}</strong>
        <span className="grs-readout-value">{usdNice(point.usd)}</span>
        {shares.map((part) => <span key={part.id} className="grs-readout-part"><i className={`ger-canal-dot is-${part.id}`} />{part.text} {total ? Math.round((part.usd / total) * 100) : 0} %</span>)}
      </figcaption>
      <div className="grs-bars" role="group" aria-label={`Ventas por mes en dólares, últimos ${series.length} meses. El mejor: ${series[bestIndex].label} con ${usdNice(series[bestIndex].usd)}.`}>
        {series.map((item, i) => {
          const h = Math.max(2, (Math.max(0, item.usd) / max) * 100);
          const sum = Math.max(0, item.usd) || 1;
          return (
            <button key={item.mes} type="button" className={`grs-col${i === index ? " is-picked" : ""}${i === series.length - 1 ? " is-now" : ""}`} aria-pressed={i === index} aria-label={`${item.label}: ${usdNice(item.usd)}`} onClick={() => setPicked(i)}>
              <span className="grs-area">
                <span className="grs-stack" style={{ height: `${h}%` }}>
                  {i === bestIndex ? <span className="grs-max">{usdNice(item.usd).replace("USD ", "")}</span> : null}
                  {CANALES.map(([id]) => { const part = Math.max(0, item.byCanal?.[id] || 0); return part > 0 ? <i key={id} className={`is-${id}`} style={{ height: `${(part / sum) * 100}%` }} /> : null; })}
                </span>
              </span>
              <small>{item.label.split(" ")[0]}</small>
            </button>
          );
        })}
      </div>
    </figure>
  );
}

// Caja a 13 semanas (Tesorería): solo administradores y Gerencia; si el servidor dice que no (o falla), no se muestra.
function useCajaProyeccion(fetcher, enabled) {
  return useLoad(enabled && fetcher ? async () => {
    const response = await fetcher({ action: "caja-proyeccion", op: "read" });
    if (!response || response.status !== 200) return null;
    const json = await response.json().catch(() => null);
    return json ? proyectarCaja(json, OPCIONES_BASE) : null;
  } : null, [fetcher, enabled]);
}

export function GerenciaResumen({ supabase = null, today = arToday(), show = {}, cajaFetcher = adminFetch }) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  const period = useMemo(() => resolvePeriod(pick, today), [pick, today]);
  const prev = useMemo(() => previousPeriod(pick, today), [pick, today]);
  const ventasOn = show.ventas !== false;
  const saldosOn = show.saldos !== false;
  const plataOn = show.tesoreria !== false;
  const now = useLoad(supabase && period && ventasOn ? async () => summarizeSalesRows((await loadVentasResumen(supabase, period)).rows) : null, [supabase, period?.from, period?.to]);
  const before = useLoad(supabase && prev && ventasOn ? async () => summarizeSalesRows((await loadVentasResumen(supabase, prev)).rows) : null, [supabase, prev?.from, prev?.to]);
  const monthFrom = (back) => { const [y, m] = today.slice(0, 7).split("-").map(Number); const idx = y * 12 + (m - 1) - back; return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`; };
  // Sin la función de la base se dibujan los últimos 6 meses: un año entero de renglones tardaba varios segundos.
  const monthly = useLoad(supabase && ventasOn ? async () => {
    const rows = await loadVentasMensual(supabase, { from: monthFrom(11), to: today, fallbackFrom: monthFrom(5) });
    return monthSeries(rows, today.slice(0, 7), rows.partial ? 6 : 12);
  } : null, [supabase, ventasOn, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const coverage = useCoverage(ventasOn ? supabase : null);
  const config = useGerenciaConfig(Boolean(supabase) && ventasOn);
  const saldos = useLoad(supabase && saldosOn ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const cajas = useRecibos("cajas", {}, Boolean(supabase) && plataOn, supabase || undefined);
  const dollar = useLoad(supabase && plataOn ? () => loadDollarRate() : null, [supabase]);
  const caja13 = useCajaProyeccion(cajaFetcher, Boolean(supabase) && plataOn);
  const vencidos = useMemo(() => (saldos.data ? vencidosResumen(saldos.data.deudores, { minDays: VENCIDO_DIAS, top: 5 }) : null), [saldos.data]);
  if (!supabase) return <OfflineNotice what="El resumen de Gerencia" />;
  if (!ventasOn && !saldosOn && !plataOn) return <section className="panel"><p className="muted">Tu perfil no incluye ventas, saldos ni cajas, así que el Resumen no tiene números para mostrarte.</p></section>;

  const a = now.data; const b = before.data;
  const gaps = [...periodGaps(coverage.data, period), ...periodGaps(coverage.data, prev)];
  const comparable = !gaps.length;
  const prevShort = prev ? `${prev.partial ? "mismos días de " : ""}${prev.label}` : "";
  const change = (x, y) => (comparable && b ? pctChange(x, y) : null);
  const goal = pick.type !== "rango" && period ? companyGoal(config.data?.meses || {}, period.from, period.to) : null;
  const directa = a ? a.byCanal.directo.usd : 0;
  const goalPct = goal ? Math.round((directa / goal) * 100) : null;
  const canalTotal = a ? CANALES.reduce((sum, [id]) => sum + Math.max(0, a.byCanal[id].usd), 0) : 0;
  const cajasList = cajas.data?.cajas || [];
  const plata = cajasList.length ? tesoreria(cajasList).total : null;
  const hayPlata = Boolean(plata && (Number(plata.ARS) || Number(plata.USD)));
  const plataUsd = hayPlata && dollar.data ? (Number(plata.USD) || 0) + (Number(plata.ARS) || 0) / dollar.data : null;
  const p13 = caja13.data;
  const rojo13 = p13 ? ["ARS", "USD"].map((moneda) => (p13[moneda]?.rojo ? { moneda, ...p13[moneda].rojo } : null)).filter(Boolean)[0] || null : null;
  const s = saldos.data;
  const gapNames = [...new Set(gaps.map((gap) => gap.name))];

  return (
    <section className="panel gerencia-resumen grs">
      <header className="grs-head">
        <div className="grs-title"><h2>Resumen</h2><span className="muted small">{period?.label}</span><UsdInfo /></div>
        <PeriodPicker label="Período" value={pick} onChange={setPick} today={today} types={RESUMEN_TYPES} />
      </header>

      <div className="grs-tiles">
        {ventasOn && (
          <Tile label="Ventas" loading={!now.error && (now.loading || !a)} tone="main"
            value={now.error ? "—" : a ? usdNice(a.usd) : ""} title={a ? money(a.usd, "USD") : undefined}
            sub={now.error ? <span className="muted">No se pudieron leer las ventas.</span> : a ? <Delta value={change(a.usd, b?.usd)} against={prevShort} /> : null}>
            {goalPct != null ? (
              <div className="grs-goal">
                <div className="gerencia-goal-bar" role="progressbar" aria-valuenow={Math.min(100, goalPct)} aria-valuemin={0} aria-valuemax={100} aria-label="Cumplimiento del objetivo de venta directa"><i className={goalTone(goalPct)} style={{ width: `${Math.min(100, goalPct)}%` }} /></div>
                <small><strong>{goalPct} %</strong> del objetivo de venta directa ({usdNice(goal)})</small>
              </div>
            ) : null}
          </Tile>
        )}
        {plataOn && (
          <Tile label="Plata disponible hoy" loading={cajas.loading && !cajas.data}
            value={hayPlata ? (plataUsd != null ? usdNice(plataUsd) : pesosShort(plata.ARS)) : "—"}
            sub={hayPlata ? <span className="muted">{[Number(plata.ARS) ? pesosShort(plata.ARS) : "", Number(plata.USD) ? usdNice(plata.USD) : ""].filter(Boolean).join(" + ")}</span>
              : <span className="muted">{cajas.code === "sin_permiso" ? "Tu usuario no ve Cobros." : cajas.error && cajas.code !== "sin_clave" ? "No se pudo leer Cobros." : "Sin saldos cargados en Cobros."}</span>} />
        )}
        {saldosOn && (
          <Tile label={`Nos deben vencido (+${VENCIDO_DIAS} días)`} loading={saldos.loading} tone={vencidos?.total > 0 ? "warn" : ""}
            value={saldos.error ? "—" : vencidos ? usdNice(vencidos.total) : ""}
            sub={saldos.error ? <span className="muted">No se pudieron leer los saldos.</span> : s ? <span className="muted">de {usdNice(s.debenUsd.total)} en total · {vencidos.clientes} {vencidos.clientes === 1 ? "cliente" : "clientes"}</span> : null} />
        )}
        {plataOn && (caja13.loading || p13) ? (
          <Tile label="Caja en 13 semanas" loading={caja13.loading} tone={rojo13 ? "bad" : ""}
            value={p13 ? pesosShort(p13.ARS.final) : ""}
            sub={p13 ? (
              <>
                {p13.USD.final ? <span className="muted">+ {usdNice(p13.USD.final)}</span> : null}
                {rojo13 ? <span className="grs-flag is-bad">Semana {rojo13.n} ({shortDate(rojo13.desde)}) en rojo{rojo13.moneda === "USD" ? " en dólares" : ""}</span> : <span className="grs-flag is-ok">No queda en rojo</span>}
              </>
            ) : null}>
            {p13 ? <button type="button" className="link-button small grs-link" onClick={() => goToGerencia("administracion/tesoreria")}>Ver la proyección</button> : null}
          </Tile>
        ) : null}
      </div>

      {(ventasOn || saldosOn) && (
        <div className={`grs-main${ventasOn ? "" : " is-solo"}`}>
          {ventasOn && (
            <article className="grs-card grs-card-chart">
              <div className="grs-card-head">
                <h3>Ventas por mes</h3>
                <span className="grs-legend">{CANALES.map(([id, text]) => <span key={id}><i className={`ger-canal-dot is-${id}`} />{text}</span>)}</span>
              </div>
              <SalesChart series={monthly.data || []} loading={monthly.loading && !monthly.data} />
            </article>
          )}
          <div className="grs-side">
            {ventasOn && (
              <article className="grs-card" aria-busy={now.loading || undefined}>
                <h3>Por canal</h3>
                {now.loading || !a ? <><SkeletonLine width="100%" /><SkeletonLine width="80%" /><SkeletonLine width="70%" /></> : !canalTotal ? <p className="muted small">Sin ventas en el período.</p> : (
                  <>
                    <div className="ger-canal-bar grs-share" aria-hidden="true">{CANALES.map(([id]) => { const share = Math.max(0, a.byCanal[id].usd) / canalTotal * 100; return share > 0 ? <span key={id} className={`ger-canal-seg is-${id}`} style={{ width: `${share}%` }} /> : null; })}</div>
                    <ul className="grs-rows">
                      {CANALES.map(([id, text]) => (
                        <li key={id}>
                          <span className="grs-row-name"><i className={`ger-canal-dot is-${id}`} />{text}</span>
                          <span className="grs-row-pct muted">{Math.round(Math.max(0, a.byCanal[id].usd) / canalTotal * 100)} %</span>
                          <strong className="grs-row-value">{usdNice(a.byCanal[id].usd)}</strong>
                          <span className="grs-row-delta"><Delta value={change(a.byCanal[id].usd, b?.byCanal?.[id]?.usd)} /></span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </article>
            )}
            {saldosOn && !saldos.error && (
              <article className="grs-card" aria-busy={saldos.loading || undefined}>
                <h3>Quién nos debe vencido</h3>
                {saldos.loading || !vencidos ? <><SkeletonLine width="100%" /><SkeletonLine width="80%" /></> : !vencidos.top.length ? <p className="muted small">Nadie nos debe vencido.</p> : (
                  <>
                    <ol className="grs-rows grs-debtors">
                      {vencidos.top.map((row) => (
                        <li key={row.key}>
                          <span className="grs-row-name" title={row.name}>{row.name}</span>
                          <span className="grs-row-pct muted">{row.days} días</span>
                          <strong className="grs-row-value">{usdNice(row.usd)}</strong>
                        </li>
                      ))}
                    </ol>
                    <button type="button" className="link-button small grs-link" onClick={() => goToGerencia("administracion/saldos")}>{vencidos.clientes > vencidos.top.length ? `Ver los ${vencidos.clientes}` : "Ver el detalle"}</button>
                  </>
                )}
              </article>
            )}
          </div>
        </div>
      )}
      {gapNames.length ? <p className="muted small grs-gap">Sin % de cambio: faltan datos de {gapNames.join(", ")}.</p> : null}
    </section>
  );
}

// ── Ventas → Por vendedor (04/12, Felipe: «la respuesta clara y acotada») ───────────────────────────────────────────
// Dólares netos (cada factura en pesos al dólar de esa factura; sin impuesto interno, envíos, fletes ni intereses),
// por razón social, con el % de cumplimiento del objetivo. Sin canal ni pesos. Lógica: src/gerencia-vendedores.mjs.
const SELLER_PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];
const usdCell = (value) => (Math.abs(Number(value) || 0) < 0.5 ? "—" : usdShort(value));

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
  const [seccion, setSeccion] = useState("vendedores");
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
          <p className="small"><strong>Total venta directa:</strong> {money(board.totals.usd, "USD")}{board.mlUsd ? <span className="muted"> · Mercado Libre aparte: {money(board.mlUsd, "USD")}</span> : null}</p>
          <div className="segmented small ven-secciones" role="tablist" aria-label="Secciones de ventas por vendedor">
            {[["vendedores", "Por vendedor"], ["razon", "Por razón social y canal"], ...(config.data?.canGoals ? [["objetivos", "Objetivos"]] : [])].map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={seccion === id} className={seccion === id ? "selected" : ""} onClick={() => setSeccion(id)}>{text}</button>)}
          </div>
          {seccion === "razon" ? <CanalesPorRazon rows={board.canales} /> : null}
          {seccion === "objetivos" && config.data?.canGoals ? <GoalsSetup config={config} board={board.list} today={today} open /> : null}
          {seccion === "vendedores" ? (<>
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
                          <CompanyUnitTree byCompanyUnidad={row.byCompanyUnidad} />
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
          <p className="muted small">Dólares sin IVA: cada factura en pesos al dólar de esa factura; no suman impuesto interno, envíos, fletes ni intereses. Mercado Libre va aparte (no es de un vendedor). Tocá un vendedor para verlo por razón social → unidad, y por familia.{board.source === "app" ? " Unidad y familia aparecen cuando se aplique la función nueva de la base." : ""}</p>
          </>) : null}
        </>
      )}
      {config.error ? <p className="muted small">No se pudo leer quién es vendedor ({config.error}): se muestran todos los usuarios de la app.</p> : null}
    </section>
  );
}

// Objetivos del mes (administrador o gerencia). «Medir por»: total del vendedor, razón social, unidad o familia. Al ver
// un trimestre o un año, los objetivos de cada mes se suman.
function GoalsSetup({ config, board, today, open = false }) {
  const data = config.data;
  const sellers = board.filter((row) => row.id !== "otros");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [dim, setDim] = useState("total");
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  const months = useMemo(() => { const out = []; const [y, m] = today.slice(0, 7).split("-").map(Number); for (let i = -1; i < 4; i += 1) { const idx = y * 12 + (m - 1) + i; out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`); } return out; }, [today]);
  const saved = data.meses?.[month] || {};
  const tree = dim === "ru" ? goalTree(board) : [];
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
      <details className="gerencia-setup-block" open={open || undefined}>
        <summary>Objetivos (USD sin IVA)</summary>
        <div className="gerencia-goal-pick">
          <label className="small">Mes <select value={month} onChange={(event) => { setMonth(event.target.value); setDraft(null); }}>{months.map((value) => <option key={value} value={value}>{value.slice(5, 7)}/{value.slice(0, 4)}</option>)}</select></label>
          <label className="small">Medir por <select value={dim} onChange={(event) => setDim(event.target.value)}>{GOAL_DIMS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        </div>
        {!values.length ? <p className="muted small">Todavía no hay ventas clasificadas por {dim === "fa" ? "familia" : "unidad"} (falta aplicar la función nueva de la base).</p> : (
          <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-goal-table">
            <thead>
              {dim === "ru" ? <tr className="ger-goal-groups"><th scope="col" aria-hidden="true" />{tree.map((branch) => <th key={branch.id} scope="colgroup" colSpan={branch.units.length}>{branch.label}</th>)}</tr> : null}
              <tr><th scope="col">Vendedor</th>{values.map(([id, label]) => <th key={id || "total"} scope="col" className="num">{label}</th>)}</tr>
            </thead>
            <tbody>{sellers.map((row) => (
              <tr key={row.key}>
                <td data-label="Vendedor"><strong>{row.name}</strong></td>
                {values.map(([id, label]) => { const key = goalKey(row.key, dim, id); return <td key={id || "total"} data-label={dim === "ru" ? `${values.find((value) => value[0] === id)?.[2] || ""} · ${label}` : label} className="num"><input inputMode="decimal" aria-label={`Objetivo de ${row.name}${id ? ` · ${dim === "ru" ? `${values.find((value) => value[0] === id)?.[2] || ""} · ` : ""}${label}` : ""}`} value={current[key] ?? ""} placeholder="—" onChange={(event) => set(key, event.target.value)} /></td>; })}
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="muted small">Se puede cargar el total y además por razón social, por unidad dentro de cada razón social o por familia: cada uno se mide aparte. Al elegir un trimestre o un año arriba, se suman los objetivos de sus meses.</p>
        <button type="button" className="primary" onClick={save} disabled={!draft}>Guardar objetivos</button>
      </details>
      {status && <p className="form-notice">{status}</p>}
    </div>
  );
}
