// Gerencia (02/12): una sola pantalla con pestañas que JUNTA lo que sirve para gerencia (Juan y David). No tiene consultas
// propias pesadas: cada parte es un componente que ya existe en otro lugar, y recién se dibuja (y lee sus datos) cuando
// se abre su pestaña. Qué pestañas ve cada uno: src/gerencia-tabs.mjs (submódulos «gerencia.<id>»).
import { useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { loadSellerStats } from "./seller-stats-data.js";
import { GERENCIA_TAB_KEY, SELLER_PERIODS, monthCompare, sellerPeriod, sellerTotals, summaryFrom } from "./gerencia-tabs.mjs";
import { billingTotals, money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";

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

const pct = (current, previous) => (previous ? Math.round(((current - previous) / Math.abs(previous)) * 100) : null);

// Resumen → lo facturado de este mes contra el mes anterior (la misma suma que Facturación: facturas − notas de crédito).
export function GerenciaFacturado({ supabase = null, today = arToday() }) {
  const [state, setState] = useState({ loading: true, rows: [], error: "" });
  useEffect(() => {
    if (!supabase?.rpc) return undefined;
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("billing_totals", { p_company: "", p_pv: "", p_kind: "facturas-nc", p_from: summaryFrom(today), p_group: "month", p_q: "" });
        if (error) throw error;
        if (alive) setState({ loading: false, rows: data || [], error: "" });
      } catch (failure) {
        if (alive) setState({ loading: false, rows: [], error: failure?.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, today]);
  if (!supabase) return <OfflineNotice what="El facturado del mes" />;
  const months = monthCompare(billingTotals(state.rows), today);
  const currencies = ["ARS", "USD"].filter((cur) => months[cur]);
  return (
    <section className="panel gerencia-facturado">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · facturas − notas de crédito</span><h2>Facturado del mes</h2></div></div>
      {state.error ? <p className="form-notice">No se pudo leer lo facturado: {state.error}</p> : state.loading ? (
        <div className="billing-totals is-loading" aria-busy="true"><div className="billing-kpi" /><div className="billing-kpi" /></div>
      ) : !currencies.length ? <p className="muted small">Sin comprobantes este mes ni el anterior.</p> : (
        <div className="billing-totals gerencia-kpis">
          {currencies.flatMap((cur) => {
            const { current, previous } = months[cur];
            const change = pct(current, previous);
            return [
              <div key={`${cur}-c`} className="billing-kpi is-main"><span>Este mes ({cur === "USD" ? "dólares" : "pesos"})</span><strong>{money(current, cur)}</strong>{change !== null && <small className={change < 0 ? "gerencia-down" : "gerencia-up"}>{change > 0 ? "+" : ""}{change} % contra el mes anterior completo</small>}</div>,
              <div key={`${cur}-p`} className="billing-kpi"><span>Mes anterior ({cur === "USD" ? "dólares" : "pesos"})</span><strong>{money(previous, cur)}</strong></div>,
            ];
          })}
        </div>
      )}
      <p className="muted small">Este mes va hasta hoy; el anterior es el mes completo. El detalle está en Administración.</p>
    </section>
  );
}

// Ventas → por vendedor (comprobantes de Contabilium con el vendedor; la COT cuenta como venta y las notas de crédito restan).
export function GerenciaVendedores({ supabase = null, today = arToday() }) {
  const [period, setPeriod] = useState("mes");
  const [state, setState] = useState({ loading: true, rows: [], error: "" });
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    loadSellerStats(supabase, sellerPeriod(period, today))
      .then(({ rows }) => { if (alive) setState({ loading: false, rows, error: "" }); })
      .catch((failure) => { if (alive) setState({ loading: false, rows: [], error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase, period, today]);
  if (!supabase) return <OfflineNotice what="El reporte de ventas por vendedor" />;
  const total = sellerTotals(state.rows);
  return (
    <section className="panel gerencia-vendedores">
      <div className="panel-head"><div><span className="eyebrow">Contabilium · neto sin IVA</span><h2>Ventas por vendedor</h2></div></div>
      <div className="segmented small" role="tablist" aria-label="Período">
        {SELLER_PERIODS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={period === id} className={period === id ? "selected" : ""} onClick={() => setPeriod(id)}>{label}</button>)}
      </div>
      {state.error ? <p className="form-notice">No se pudieron leer las ventas: {state.error}</p> : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !state.rows.length ? <p className="muted small">Sin ventas en el período.</p> : (
        <>
          <p className="small"><strong>Total:</strong> {money(total.usd, "USD")} · {money(total.ars)} · {total.comprobantes.toLocaleString("es-AR")} comprobantes</p>
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Vendedor</th><th scope="col">Dólares</th><th scope="col">Pesos</th><th scope="col">Comprobantes</th><th scope="col">Clientes</th><th scope="col">Ticket promedio</th></tr></thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Vendedor"><strong>{row.name}</strong>{row.withoutLines ? <span className="muted small"> · {row.withoutLines} sin renglones</span> : null}</td>
                  <td data-label="Dólares">{money(row.usd, "USD")}</td>
                  <td data-label="Pesos">{money(row.ars)}</td>
                  <td data-label="Comprobantes">{row.comprobantes}</td>
                  <td data-label="Clientes">{row.clients}</td>
                  <td data-label="Ticket promedio">{money(row.ticketUsd, "USD")}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="muted small">Los nombres de cada número de vendedor se cargan en Datos → Contabilium → Vendedores.</p>
        </>
      )}
    </section>
  );
}
