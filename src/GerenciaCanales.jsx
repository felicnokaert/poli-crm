// Gerencia → Canales (04/12, Felipe: «Ganancia: fusionala con Canales, una sola vista con filtros, sin info redundante»).
// Una sola vista en DÓLARES sin IVA: cuánto se vendió y cuánto quedó en el período, con un filtro «Ver por» (canal,
// empresa o familia) y, si se elige un mes y se ve Gastos, la ganancia neta (− gastos del mes). Abajo, el TACoS de cada
// cuenta de Mercado Libre (lo único de canales que no sale de la ganancia). Lógica: src/profit.mjs, src/gastos.mjs y
// src/ml-tacos.mjs; no hay cálculos nuevos. Antes eran dos pestañas (Canales con pesos de 30 días y Ganancia).
import { useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { latestBySeller, periodStats, change } from "./ml-summary.mjs";
import { TACOS_TARGET, tacosFor } from "./ml-tacos.mjs";
import { defaultPick, resolvePeriod } from "./gerencia-model.mjs";
import { Change, Kpi, PeriodPicker, useLoad } from "./Gerencia.jsx";
import { MissingList, ProfitTable, pct, usd } from "./GerenciaGanancia.jsx";
import { loadProfit } from "./profit-data.js";
import { listGastos } from "./gastos-data.js";
import { gananciaNeta } from "./gastos.mjs";

// run: función (así un error al armar el pedido también cae en el respaldo).
const safe = (run, fallback) => Promise.resolve().then(run).then((value) => value, () => fallback);
const round = (value) => (value == null ? null : Math.round(value * 100));
export const VER_POR = [["canal", "Canal"], ["empresa", "Empresa"], ["familia", "Familia"]];

/** TACoS y venta de 30 días de cada cuenta de Mercado Libre (los mismos números del tablero de Mercado Libre). Las
 *  ventas de la cuenta vienen en pesos: se muestran en dólares al dólar BNA de hoy (aproximado). */
export async function loadMlCuentas(supabase) {
  const [names, metrics, ads, dollar] = await Promise.all([
    safe(() => supabase.rpc("ml_account_names").then(({ data }) => data || []), []),
    safe(() => supabase.from("ml_account_metrics").select("seller_id,taken_on,data").order("taken_on", { ascending: false }).limit(60).then(({ data }) => data || []), []),
    safe(() => supabase.from("crm_system_status").select("key,detail").like("key", "ml-ads:%").then(({ data }) => data || []), []),
    safe(() => fetch("/api/dolar").then((response) => (response.ok ? response.json() : null)).then((body) => (Number(body?.rate) > 0 ? Number(body.rate) : 0)), 0),
  ]);
  const nick = Object.fromEntries(names.map((row) => [String(row.seller_id), row.nickname]));
  const live = Object.fromEntries(ads.map((row) => [String(row.key).replace("ml-ads:", ""), row.detail]));
  const cuentas = Object.entries(latestBySeller(metrics)).map(([seller, row]) => {
    const stats = periodStats(row.data?.days || [], 30);
    const sales30 = stats.current.amount || null;
    return {
      seller, nombre: nick[seller] || seller, pedidos: stats.current.orders,
      ventasUsd: dollar && stats.current.amount ? stats.current.amount / dollar : null,
      cambio: round(change(stats.current.amount, stats.previous?.amount)),
      tacos: tacosFor({ sales30, live: live[seller] }),
    };
  }).sort((a, b) => (b.ventasUsd || 0) - (a.ventasUsd || 0));
  return { cuentas, dollar };
}

function MlCuentas({ supabase }) {
  const state = useLoad(supabase ? () => loadMlCuentas(supabase) : null, [supabase]);
  if (state.error || (!state.loading && !state.data?.cuentas?.length)) return null;
  return (
    <section className="panel gerencia-canales-ml">
      <div className="panel-head"><div><span className="eyebrow">Últimos 30 días</span><h2>Mercado Libre por cuenta</h2></div></div>
      {state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /></div> : (
        <>
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Cuenta</th><th scope="col" className="num">Vendido (USD aprox.)</th><th scope="col" className="num">Cambio</th><th scope="col" className="num">TACoS</th></tr></thead>
            <tbody>{state.data.cuentas.map((row) => (
              <tr key={row.seller}>
                <td data-label="Cuenta"><strong>{row.nombre}</strong><br /><span className="muted small">{row.pedidos} pedidos</span></td>
                <td data-label="Vendido (USD aprox.)" className="num">{usd(row.ventasUsd)}</td>
                <td data-label="Cambio" className="num"><Change value={row.cambio} /></td>
                <td data-label="TACoS" className={`num${row.tacos.high ? " gerencia-down" : ""}`}>{row.tacos.tacos == null ? <span className="muted small">{row.tacos.state === "sin-ventas" ? "sin ventas" : "sin datos"}</span> : `${(row.tacos.tacos * 100).toFixed(1)} %`}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="muted small">TACoS = publicidad ÷ ventas de la cuenta (objetivo: menos de {Math.round(TACOS_TARGET * 100)} %). Mercado Libre informa en pesos: los dólares son al dólar BNA de hoy{state.data.dollar ? ` ($ ${state.data.dollar.toLocaleString("es-AR")})` : ""}. Lo que quedó de cada venta (comisión, envío y costo) está arriba, en la ganancia.</p>
        </>
      )}
    </section>
  );
}

// conGastos: quien ve Administración → Gastos (la ganancia neta resta los gastos del mes).
export function GerenciaCanales({ supabase = null, today = arToday(), conGastos = false }) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  const period = useMemo(() => resolvePeriod(pick, today), [pick, today]);
  const [verPor, setVerPor] = useState("canal");
  const mes = pick.type === "mes" ? period?.from?.slice(0, 7) : "";
  const state = useLoad(supabase && period ? async () => {
    const [profit, gastos] = await Promise.all([loadProfit(supabase, period), conGastos && mes ? listGastos(supabase, `${mes}-01`).catch(() => null) : null]);
    const neta = gastos && !gastos.missing ? gananciaNeta(profit.byCompany, gastos.rows, mes, { rate: profit.rate }) : null;
    return { profit, neta };
  } : null, [supabase, period?.from, period?.to, conGastos, mes]);
  if (!supabase) return <OfflineNotice what="Canales y ganancia" />;
  const data = state.data?.profit;
  const neta = state.data?.neta;
  const rows = data ? (verPor === "empresa" ? data.byCompany : verPor === "familia" ? data.byFamily : data.byCanal) : [];
  const title = VER_POR.find(([id]) => id === verPor)?.[1] || "Canal";
  return (
    <div className="content-stack">
      <section className="panel gerencia-ganancia">
        <div className="panel-head"><div><span className="eyebrow">USD sin IVA · {period?.label}</span><h2>Ventas y ganancia por canal</h2></div></div>
        <div className="gerencia-filters">
          <PeriodPicker value={pick} onChange={setPick} today={today} />
          <label className="gerencia-period"><span className="gerencia-period-label">Ver por</span>
            <select aria-label="Ver por" value={verPor} onChange={(event) => setVerPor(event.target.value)}>{VER_POR.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
          </label>
        </div>
        {state.error && <p className="form-notice">No se pudo leer: {state.error}</p>}
        <div className="gerencia-kpi-grid">
          <Kpi loading={state.loading} label="Venta sin IVA" value={usd(data?.total.venta)} />
          <Kpi loading={state.loading} label="Costo de lo vendido" value={usd(data?.total.costo)} sub={data ? <small className="muted">de {usd(data.total.ventaMedida)} con costo</small> : null} />
          <Kpi loading={state.loading} label="Comisión y envío ML" value={usd(data ? data.total.comision + data.total.envio : null)} />
          <Kpi loading={state.loading} label="Ganancia bruta" value={usd(data?.total.ganancia)} tone={data && data.total.ganancia < 0 ? "bad" : ""} sub={data ? <small className="muted">margen {pct(data.total.margen)}</small> : null} />
          {neta ? <Kpi label="Gastos del mes" value={usd(neta.total.gastos)} /> : null}
          {neta ? <Kpi label="Ganancia neta" value={usd(neta.total.neta)} tone={neta.total.neta < 0 ? "bad" : ""} /> : null}
        </div>
        {data && (
          <>
            <ProfitTable title={title} rows={rows} showFees={verPor !== "familia"} />
            {data.productos.sinCosto ? <p className="small"><strong>{data.productos.conCosto} de {data.productos.total}</strong> productos vendidos tienen costo; {usd(data.total.sinCosto)} de venta sin costo no entra en la ganancia.</p> : null}
            <MissingList title="Productos sin costo" rows={data.missing} hint="Cargá el costo en Stock (panel del producto o «Costos a mano»): la ganancia se recalcula sola." />
            <MissingList title="Costo a revisar" rows={data.review} hint="El costo es más del doble de lo vendido o 11 veces menos: casi siempre un costo por kilo contra una venta por unidad o un costo en otra moneda." />
            <p className="muted small">Ganancia = venta sin IVA − costo del sistema − comisión y envío de Mercado Libre. Cada factura en pesos va al dólar de esa factura; no suman impuesto interno, envíos, fletes ni intereses.{conGastos ? (mes ? " Neta = bruta − gastos del mes (Administración → Gastos)." : " La ganancia neta se ve eligiendo un mes.") : ""}</p>
          </>
        )}
      </section>
      <MlCuentas supabase={supabase} />
    </div>
  );
}
