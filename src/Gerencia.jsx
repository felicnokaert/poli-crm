// Gerencia (02/12; v2 el mismo día, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Una sola pantalla con pestañas. Cada parte se dibuja (y lee sus datos) recién cuando se abre su pestaña. Qué pestañas
// ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»). La lógica de los números: src/gerencia-model.mjs.
import { useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GERENCIA_TAB_KEY } from "./gerencia-tabs.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { PERIOD_TYPES, compareMaps, defaultPick, groupSellerRows, pctChange, periodOptions, resolvePeriod, salesBreakdown, saldosResumen, sellerMap, sellerUsers, tesoreria } from "./gerencia-model.mjs";
import { loadPeriodSales, loadReclamos, loadSaldos, loadTeamUsers } from "./gerencia-data.js";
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

// Ventas de un período ya agrupadas por usuario de la app (con «Otros»).
function useGroupedSales(supabase, period) {
  return useLoad(supabase && period ? async () => {
    const [sales, team] = await Promise.all([loadPeriodSales(supabase, period), loadTeamUsers(supabase)]);
    const users = sellerUsers({ names: sales.names, emails: sales.emails, users: team.complete ? team.users : [] });
    return { ...sales, grouped: groupSellerRows(sales.rows, users), breakdown: salesBreakdown(sales), teamComplete: team.complete };
  } : null, [supabase, period?.from, period?.to]);
}

const sameDayPrevMonth = (today) => {
  const [y, m, d] = today.split("-").map(Number);
  const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const pmm = String(pm).padStart(2, "0");
  return { from: `${py}-${pmm}-01`, to: `${py}-${pmm}-${String(Math.min(d, last)).padStart(2, "0")}` };
};

// ── Resumen: solo números de la empresa ──────────────────────────────────────────────────────────────────────────
export function GerenciaResumen({ supabase = null, today = arToday(), bajosMinimo = null, show = {} }) {
  const thisMonth = useMemo(() => ({ from: `${today.slice(0, 7)}-01`, to: today }), [today]);
  const prevMonth = useMemo(() => sameDayPrevMonth(today), [today]);
  const now = useLoad(supabase && show.ventas !== false ? () => loadPeriodSales(supabase, thisMonth) : null, [supabase, thisMonth.from, thisMonth.to]);
  const before = useLoad(supabase && show.ventas !== false ? () => loadPeriodSales(supabase, prevMonth) : null, [supabase, prevMonth.from, prevMonth.to]);
  const saldos = useLoad(supabase && show.saldos !== false ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const reclamos = useLoad(supabase && show.reclamos !== false ? async () => {
    const rows = await loadReclamos(supabase, prevMonth.from);
    return { now: rows.filter((row) => String(row.fecha).slice(0, 10) >= thisMonth.from).length, before: rows.filter((row) => String(row.fecha).slice(0, 10) <= prevMonth.to).length };
  } : null, [supabase, thisMonth.from]);
  const cajas = useRecibos("cajas", {}, Boolean(supabase) && show.tesoreria !== false);
  if (!supabase) return <OfflineNotice what="El resumen de Gerencia" />;
  const total = (state) => (state.data?.rows || []).reduce((acc, row) => ({ ars: acc.ars + (Number(row.ars) || 0), usd: acc.usd + (Number(row.usd) || 0) }), { ars: 0, usd: 0 });
  const a = total(now); const b = total(before);
  const s = saldos.data;
  const plata = cajas.data ? tesoreria(cajas.data.cajas || []).total : null;
  const day = Number(today.slice(8, 10));
  return (
    <section className="panel gerencia-resumen">
      <div className="panel-head"><div><span className="eyebrow">Al {today.slice(8, 10)}/{today.slice(5, 7)}</span><h2>Resumen de la empresa</h2></div></div>
      <div className="gerencia-kpi-grid">
        {show.ventas !== false && <Kpi label="Ventas del mes (sin IVA)" loading={now.loading} value={money(a.ars)} sub={<><Change value={before.loading ? null : pctChange(a.ars, b.ars)} /> <small className="muted">contra el 1 al {day} del mes anterior · {money(a.usd, "USD")}</small></>} />}
        {show.saldos !== false && <Kpi label="Nos deben" loading={saldos.loading} tone={s && (s.deben.ARS.mas > 0 || s.deben.USD.mas > 0) ? "warn" : ""} value={s ? money(s.deben.USD.total, "USD") : "—"} sub={s ? <small className="muted">más {money(s.deben.ARS.total)} en pesos · {s.clientesDeben} clientes · con más de 60 días: {money(s.deben.USD.mas, "USD")} y {money(s.deben.ARS.mas)}</small> : null} />}
        {show.saldos !== false && <Kpi label="A favor de clientes" loading={saldos.loading} value={s ? (s.favor.USD.total ? money(s.favor.USD.total, "USD") : money(s.favor.ARS.total)) : "—"} sub={s ? <small className="muted">{s.clientesFavor} clientes{s.favor.USD.total && s.favor.ARS.total ? ` · ${money(s.favor.ARS.total)}` : ""}</small> : null} />}
        {show.saldos !== false && <Kpi label="A pagar a proveedores" value="Sin datos" tone="muted" sub={<small className="muted">Contabilium no comparte las compras por API</small>} />}
        {show.tesoreria !== false && <Kpi label="Plata en cuentas y cajas" loading={cajas.loading && !cajas.data} value={plata ? money(plata.ARS) : cajas.code === "sin_clave" ? "Sin conectar" : "—"} sub={plata ? <small className="muted">{plata.USD ? `${money(plata.USD, "USD")} · ` : ""}sin MASTIN ni SERCOB</small> : <small className="muted">{cajas.error && cajas.code !== "sin_clave" ? "No se pudo leer PoliRecibos" : "PoliRecibos"}</small>} />}
        {show.stock !== false && <Kpi label="Bajo el stock mínimo" loading={bajosMinimo == null} tone={bajosMinimo?.length ? "bad" : "ok"} value={bajosMinimo == null ? "—" : `${bajosMinimo.length} productos`} sub={bajosMinimo?.length ? <small className="muted">{bajosMinimo.slice(0, 3).map((row) => row.nombre || row.sku).join(" · ")}{bajosMinimo.length > 3 ? "…" : ""}</small> : <small className="muted">de los que tienen mínimo cargado</small>} />}
        {show.reclamos !== false && <Kpi label="Reclamos de ML este mes" loading={reclamos.loading} tone={reclamos.data?.now ? "warn" : ""} value={reclamos.data ? String(reclamos.data.now) : reclamos.error ? "—" : "0"} sub={reclamos.data ? (reclamos.data.before ? <><Change value={pctChange(reclamos.data.now, reclamos.data.before)} /> <small className="muted">contra {reclamos.data.before} del 1 al {day} del mes anterior</small></> : <small className="muted">del 1 al {day} del mes anterior: 0</small>) : null} />}
      </div>
      <p className="muted small">El detalle de cada número está en su pestaña. Pesos y dólares nunca se suman entre sí.</p>
    </section>
  );
}

// ── Ventas → Por vendedor (solo usuarios de la app; el resto en «Otros») ──────────────────────────────────────────
const SELLER_PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];

export function GerenciaVendedores({ supabase = null, today = arToday() }) {
  const [pick, setPick] = useState(0);
  const period = useMemo(() => { const [type, index] = SELLER_PICKS[pick]; return resolvePeriod(defaultPick(type, today, index), today); }, [pick, today]);
  const state = useGroupedSales(supabase, period);
  if (!supabase) return <OfflineNotice what="El reporte de ventas por vendedor" />;
  const rows = state.data?.grouped || [];
  const total = rows.reduce((acc, row) => ({ usd: acc.usd + row.usd, ars: acc.ars + row.ars, comprobantes: acc.comprobantes + row.comprobantes }), { usd: 0, ars: 0, comprobantes: 0 });
  const others = rows.find((row) => row.id === "otros");
  return (
    <section className="panel gerencia-vendedores">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · sin IVA · {period?.label}</span><h2>Ventas por vendedor</h2></div></div>
      <div className="segmented small gerencia-wrap" role="tablist" aria-label="Período">
        {SELLER_PICKS.map(([, , text], index) => <button key={text} type="button" role="tab" aria-selected={pick === index} className={pick === index ? "selected" : ""} onClick={() => setPick(index)}>{text}</button>)}
      </div>
      {state.error ? <p className="form-notice">No se pudieron leer las ventas: {state.error}</p> : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !rows.length ? <p className="muted small">Sin ventas en el período.</p> : (
        <>
          <p className="small"><strong>Total:</strong> {money(total.ars)} · {money(total.usd, "USD")} · {total.comprobantes.toLocaleString("es-AR")} comprobantes</p>
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Vendedor</th><th scope="col" className="num">Pesos</th><th scope="col" className="num">Dólares</th><th scope="col" className="num">Parte</th><th scope="col" className="num">Comprobantes</th><th scope="col" className="num">Clientes</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.id === "otros" ? "is-otros" : ""}>
                  <td data-label="Vendedor"><strong>{row.name}</strong></td>
                  <td data-label="Pesos" className="num">{money(row.ars)}</td>
                  <td data-label="Dólares" className="num">{money(row.usd, "USD")}</td>
                  <td data-label="Parte" className="num">{total.ars ? Math.round((row.ars / total.ars) * 100) : 0} %</td>
                  <td data-label="Comprobantes" className="num">{row.comprobantes}</td>
                  <td data-label="Clientes" className="num">{row.clients}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {others ? <p className="muted small">«Otros» junta a quien no es usuario de la app y lo que no tiene vendedor ({[...new Set(others.others)].slice(0, 6).join(", ")}).</p> : null}
          {!state.data?.teamComplete ? <p className="muted small">Se reconoce como usuario a quien tiene su mail cargado en Datos → Contabilium → Vendedores.</p> : null}
        </>
      )}
    </section>
  );
}

// ── Ventas → Comparación de dos períodos ─────────────────────────────────────────────────────────────────────────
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
              <td data-label={`A · ${la}`} className="num">{money(row.a, "USD")}</td>
              <td data-label={`B · ${lb}`} className="num">{money(row.b, "USD")}</td>
              <td data-label="Diferencia" className={`num ${row.diff < 0 ? "gerencia-down" : row.diff > 0 ? "gerencia-up" : ""}`}>{row.diff > 0 ? "+" : ""}{money(row.diff, "USD")}</td>
              <td data-label="%" className="num"><Change value={row.pct} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

export function GerenciaComparacion({ supabase = null, today = arToday() }) {
  const [pickA, setPickA] = useState(() => defaultPick("mes", today, 0));
  const [pickB, setPickB] = useState(() => defaultPick("mes", today, 1));
  const periodA = useMemo(() => resolvePeriod(pickA, today), [pickA, today]);
  const periodB = useMemo(() => resolvePeriod(pickB, today), [pickB, today]);
  const a = useGroupedSales(supabase, periodA);
  const b = useGroupedSales(supabase, periodB);
  if (!supabase) return <OfflineNotice what="La comparación de ventas" />;
  const ready = a.data && b.data;
  const la = periodA?.label || "A"; const lb = periodB?.label || "B";
  const totalRows = ready ? [{ key: "total", label: "Total", a: a.data.breakdown.total.usd, b: b.data.breakdown.total.usd }].map((row) => ({ ...row, diff: row.a - row.b, pct: pctChange(row.a, row.b) })) : [];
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
            <Kpi label="Diferencia" tone={totalRows[0].diff < 0 ? "bad" : "ok"} value={`${totalRows[0].diff > 0 ? "+" : ""}${money(totalRows[0].diff, "USD")}`} sub={<Change value={totalRows[0].pct} />} />
          </div>
          <CompareTable title="Vendedor" rows={compareMaps(sellerMap(a.data.grouped), sellerMap(b.data.grouped))} la={la} lb={lb} />
          <CompareTable title="Empresa y canal" rows={compareMaps(a.data.breakdown.canal, b.data.breakdown.canal)} la={la} lb={lb} />
          <CompareTable title="Producto (los 15 que más venden)" rows={compareMaps(a.data.breakdown.product, b.data.breakdown.product, { top: 15 })} la={la} lb={lb} />
          <p className="muted small">Verde = A vendió más que B; rojo = menos. «Sin detalle»: comprobantes que todavía no tienen renglones (van en pesos, no suman en dólares).</p>
        </>
      )}
    </section>
  );
}
