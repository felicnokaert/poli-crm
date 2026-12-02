// Gerencia → Canales (02/12 v2, Felipe: «resumen solamente»): cuánto vendió cada canal en 30 días (venta directa de
// Contabilium, Mercado Libre por cuenta y Shopify), el TACoS de cada cuenta y lo que queda después de comisión y envío.
// Nada de publicaciones, mejoras ni competencia: eso sigue en Mercado Libre, Shopify y Productos. Mismas cuentas que el
// tablero de Mercado Libre (ml-summary, ml-tacos, ml-economics-view): no hay cálculos nuevos.
import { useEffect, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { latestBySeller, periodStats, change } from "./ml-summary.mjs";
import { TACOS_TARGET, tacosFor } from "./ml-tacos.mjs";
import { periodTotals } from "./shopify-board.mjs";
import { economicsView } from "./ml-economics-view.mjs";
import { loadEconomics } from "./ml-economics-data.js";
import { readPages } from "./read-pages.mjs";
import { isInternalTaxLine } from "./tax-lines.mjs";
import { Change, Kpi } from "./Gerencia.jsx";

const ago = (today, days) => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
const safe = (promise, fallback) => Promise.resolve(promise).then((value) => value, () => fallback);
const pct = (value) => (value == null ? null : Math.round(value * 100));

export async function loadCanales(supabase, today) {
  const [names, metrics, ads, shopify, directo, econ, items, dollar] = await Promise.all([
    safe(supabase.rpc("ml_account_names").then(({ data }) => data || []), []),
    safe(supabase.from("ml_account_metrics").select("seller_id,taken_on,data").order("taken_on", { ascending: false }).limit(60).then(({ data }) => data || []), []),
    safe(supabase.from("crm_system_status").select("key,detail").like("key", "ml-ads:%").then(({ data }) => data || []), []),
    safe(supabase.from("shopify_daily").select("day,orders,amount").gte("day", ago(today, 70)).order("day").then(({ data }) => data || []), []),
    safe(readPages(() => supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,signo,neto,neto_usd,moneda,tc,fecha,canal").eq("canal", "directo").gte("fecha", ago(today, 59)).order("comprobante_id")), []),
    safe(loadEconomics(supabase), null),
    safe(readPages(() => supabase.from("ml_items").select("id,seller_id,status,price,available_quantity").eq("status", "active").order("id")), []),
    safe(fetch("/api/dolar").then((response) => (response.ok ? response.json() : null)).then((body) => (Number(body?.rate) > 0 ? { rate: Number(body.rate) } : null)), null),
  ]);
  const nick = Object.fromEntries(names.map((row) => [String(row.seller_id), row.nickname]));
  const live = Object.fromEntries(ads.map((row) => [String(row.key).replace("ml-ads:", ""), row.detail]));
  const latest = latestBySeller(metrics);
  const cuentas = Object.entries(latest).map(([seller, row]) => {
    const stats = periodStats(row.data?.days || [], 30);
    const sales30 = row.data?.sales || stats.current.amount ? stats.current.amount : null;
    const tacos = tacosFor({ sales30, live: live[seller] });
    const view = econ ? economicsView({ items, economics: econ.economics, listPrices: econ.listPrices, skus: econ.skus, seller, dollar, productCosts: econ.productCosts, costStatus: econ.costStatus }) : null;
    const withMargin = view ? view.selling.filter((r) => r.margin != null) : [];
    return {
      seller, nombre: nick[seller] || seller,
      ventas: stats.current.amount, antes: stats.previous?.amount ?? null, pedidos: stats.current.orders,
      cambio: pct(change(stats.current.amount, stats.previous?.amount)),
      tacos,
      queda: view ? view.totals.net : null, comisiones: view ? view.totals.fees : null, envios: view ? view.totals.shipping : null, facturadoPub: view ? view.totals.revenue : null,
      ganancia: withMargin.length ? withMargin.reduce((sum, r) => sum + r.margin * r.units, 0) : null,
      conGanancia: withMargin.length, vendiendo: view ? view.selling.length : 0,
    };
  }).sort((a, b) => b.ventas - a.ventas);
  const shop = periodTotals(shopify, 30, today);
  const directSum = (from, to) => directo.filter((row) => !isInternalTaxLine(row) && row.fecha >= from && row.fecha <= to)
    .reduce((acc, row) => { const sign = Number(row.signo) || 1; acc.ars += sign * (Number(row.neto) || 0) * (String(row.moneda || "").toUpperCase() === "USD" ? (Number(row.tc) || 1) : 1); acc.usd += sign * (Number(row.neto_usd) || 0); return acc; }, { ars: 0, usd: 0 });
  return {
    cuentas,
    shopify: { ventas: shop.current.amount, antes: shop.previous.amount, pedidos: shop.current.orders, cambio: pct(shop.amountChange) },
    directa: { ahora: directSum(ago(today, 29), today), antes: directSum(ago(today, 59), ago(today, 30)) },
  };
}

export function GerenciaCanales({ supabase = null, today = arToday() }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    loadCanales(supabase, today).then((data) => { if (alive) setState({ loading: false, data, error: "" }); }, (failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase, today]);
  if (!supabase) return <OfflineNotice what="El resumen de canales" />;
  if (state.error) return <section className="panel"><p className="form-notice">No se pudo leer: {state.error}</p></section>;
  if (state.loading) return <section className="panel"><div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div></section>;
  const { cuentas, shopify, directa } = state.data;
  const mlTotal = cuentas.reduce((sum, row) => sum + (row.ventas || 0), 0);
  const mlAntes = cuentas.every((row) => row.antes != null) ? cuentas.reduce((sum, row) => sum + row.antes, 0) : null;
  const directaCambio = directa.antes.ars ? Math.round(((directa.ahora.ars - directa.antes.ars) / Math.abs(directa.antes.ars)) * 100) : null;
  return (
    <section className="panel gerencia-canales">
      <div className="panel-head"><div><span className="eyebrow">Últimos 30 días contra los 30 anteriores</span><h2>Ventas por canal</h2></div></div>
      <div className="gerencia-kpi-grid">
        <Kpi label="Venta directa (Contabilium, sin IVA)" value={money(directa.ahora.ars)} sub={<><Change value={directaCambio} /> <small className="muted">{money(directa.ahora.usd, "USD")}</small></>} />
        <Kpi label="Mercado Libre (todas las cuentas)" value={money(mlTotal)} sub={<Change value={mlAntes ? Math.round(((mlTotal - mlAntes) / mlAntes) * 100) : null} />} />
        <Kpi label="Shopify" value={money(shopify.ventas)} sub={<><Change value={shopify.cambio} /> <small className="muted">{shopify.pedidos} pedidos</small></>} />
      </div>
      <div className="table-scroll"><table className="sales-history-table gerencia-table">
        <thead><tr><th scope="col">Cuenta de Mercado Libre</th><th scope="col" className="num">Vendido 30 días</th><th scope="col" className="num">Cambio</th><th scope="col" className="num">TACoS</th><th scope="col" className="num">Queda (comisión y envío)</th><th scope="col" className="num">Ganancia sobre costo</th></tr></thead>
        <tbody>{cuentas.map((row) => (
          <tr key={row.seller}>
            <td data-label="Cuenta"><strong>{row.nombre}</strong><br /><span className="muted small">{row.pedidos} pedidos</span></td>
            <td data-label="Vendido 30 días" className="num">{money(row.ventas)}</td>
            <td data-label="Cambio" className="num"><Change value={row.cambio} /></td>
            <td data-label="TACoS" className={`num${row.tacos.high ? " gerencia-down" : ""}`}>{row.tacos.tacos == null ? <span className="muted small">{row.tacos.state === "sin-ventas" ? "sin ventas" : "sin datos"}</span> : `${(row.tacos.tacos * 100).toFixed(1)} %`}</td>
            <td data-label="Queda (comisión y envío)" className="num">{row.queda == null ? "—" : money(row.queda)}</td>
            <td data-label="Ganancia sobre costo" className="num">{row.ganancia == null ? <span className="muted small">sin costos</span> : <>{money(row.ganancia)}<br /><span className="muted small">{row.conGanancia} de {row.vendiendo} publicaciones</span></>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="muted small">TACoS = publicidad ÷ ventas de la cuenta (objetivo: menos de {Math.round(TACOS_TARGET * 100)} %). «Queda» = lo vendido menos comisión y envío (con IVA). «Ganancia sobre costo» = sin IVA, solo de las publicaciones con costo y envío medidos. Shopify: lo cobrado, sin descontar costos.</p>
    </section>
  );
}
