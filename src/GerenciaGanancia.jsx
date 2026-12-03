// Gerencia → Ganancia (02/12, Felipe: «formular la ganancia real»).
// Bruta: venta sin IVA − costo del sistema − comisión y envío de Mercado Libre (por canal, empresa y familia), en USD.
// Neta: bruta − gastos del mes (Administración → Gastos), por empresa. La lógica está en src/profit.mjs y src/gastos.mjs.
import { useState } from "react";
import { arToday } from "./ar-date.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { defaultPick, resolvePeriod } from "./gerencia-model.mjs";
import { Kpi, PeriodPicker, useLoad } from "./Gerencia.jsx";
import { loadProfit } from "./profit-data.js";
import { listGastos } from "./gastos-data.js";
import { gananciaNeta } from "./gastos.mjs";

const usd = (value) => (value == null ? "—" : `USD ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`);
const pct = (value) => (value == null ? "—" : `${value.toLocaleString("es-AR")} %`);
const tone = (value) => (value < 0 ? "gerencia-down" : "");

function ProfitTable({ title, rows, showFees = false }) {
  const shown = rows.filter((row) => Math.abs(row.venta) > 0.5 || Math.abs(row.ganancia) > 0.5);
  if (!shown.length) return null;
  return (
    <div className="table-scroll"><table className="sales-history-table gerencia-table">
      <thead><tr><th scope="col">{title}</th><th scope="col" className="num">Venta sin IVA</th><th scope="col" className="num">Costo</th>{showFees && <th scope="col" className="num">Comisión y envío</th>}<th scope="col" className="num">Ganancia</th><th scope="col" className="num">Margen</th><th scope="col" className="num" title="Venta sin costo o con un costo a revisar: no entra en la ganancia">Sin medir</th></tr></thead>
      <tbody>{shown.map((row) => (
        <tr key={row.id}>
          <td data-label={title}><strong>{row.label}</strong></td>
          <td data-label="Venta sin IVA" className="num">{usd(row.venta)}</td>
          <td data-label="Costo" className="num">{usd(row.costo)}</td>
          {showFees && <td data-label="Comisión y envío" className="num">{row.comision || row.envio ? usd(row.comision + row.envio) : "—"}</td>}
          <td data-label="Ganancia" className={`num ${tone(row.ganancia)}`}><strong>{usd(row.ganancia)}</strong></td>
          <td data-label="Margen" className="num">{pct(row.margen)}</td>
          <td data-label="Sin medir" className="num">{row.sinCosto || row.revisar ? <span className="muted small">{usd(row.sinCosto + row.revisar)}</span> : "—"}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function MissingList({ title, rows, hint }) {
  if (!rows.length) return null;
  return (
    <details className="gerencia-fold">
      <summary>{title} ({rows.length})</summary>
      <p className="muted small">{hint}</p>
      <div className="table-scroll"><table className="sales-history-table gerencia-table">
        <thead><tr><th scope="col">Producto</th><th scope="col">Canal</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Venta sin IVA</th><th scope="col">Motivo</th></tr></thead>
        <tbody>{rows.slice(0, 60).map((row) => (
          <tr key={`${row.canal}|${row.company}|${row.sku}|${row.nombre}`}>
            <td data-label="Producto">{row.sku ? <strong>{row.sku} </strong> : null}{row.nombre}</td>
            <td data-label="Canal">{row.canal === "ml" ? "Mercado Libre" : row.canal === "shopify" ? "Shopify" : "Directa"}</td>
            <td data-label="Cantidad" className="num">{Math.round(row.cantidad * 100) / 100}</td>
            <td data-label="Venta sin IVA" className="num">{usd(row.venta)}</td>
            <td data-label="Motivo" className="small">{row.motivo}{row.costoUnitario != null ? ` (costo ${usd(row.costoUnitario)} c/u)` : ""}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {rows.length > 60 && <p className="muted small">Se muestran los 60 que más venden.</p>}
    </details>
  );
}

function usePeriod(today) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  return [pick, setPick, resolvePeriod(pick, today)];
}

export function GerenciaGananciaBruta({ supabase = null, today = arToday() }) {
  const [pick, setPick, period] = usePeriod(today);
  const state = useLoad(supabase && period ? () => loadProfit(supabase, period) : null, [supabase, period?.from, period?.to]);
  if (!supabase) return <OfflineNotice what="La ganancia" />;
  const data = state.data;
  const ml = data?.comisionMl || {};
  return (
    <section className="panel gerencia-ganancia">
      <div className="panel-head"><div><span className="eyebrow">USD sin IVA · costo del sistema</span><h2>Ganancia bruta</h2></div><PeriodPicker value={pick} onChange={setPick} today={today} /></div>
      {state.error && <p className="form-notice">No se pudo leer: {state.error}</p>}
      <div className="gerencia-kpi-grid">
        <Kpi loading={state.loading} label="Venta sin IVA" value={usd(data?.total.venta)} />
        <Kpi loading={state.loading} label="Costo de lo vendido" value={usd(data?.total.costo)} sub={data ? <small className="muted">de {usd(data.total.ventaMedida)} con costo</small> : null} />
        <Kpi loading={state.loading} label="Comisión y envío ML" value={usd(data ? data.total.comision + data.total.envio : null)} />
        <Kpi loading={state.loading} label="Ganancia bruta" value={usd(data?.total.ganancia)} tone={data && data.total.ganancia < 0 ? "bad" : ""} sub={data ? <small className="muted">margen {pct(data.total.margen)}</small> : null} />
      </div>
      {data && (
        <>
          <p className="small">
            <strong>{data.productos.conCosto} de {data.productos.total}</strong> productos vendidos tienen costo; <strong>faltan {data.productos.sinCosto}</strong>
            {data.total.sinCosto ? ` (${usd(data.total.sinCosto)} de venta sin costo)` : ""}{data.total.revisar ? ` y ${data.review.length} con un costo que no cierra (${usd(data.total.revisar)})` : ""}. Eso no entra en la ganancia.{data.total.servicios ? ` Servicios y envíos: ${usd(data.total.servicios)} (no son productos).` : ""}
          </p>
          <ProfitTable title="Canal" rows={data.byCanal} showFees />
          <ProfitTable title="Empresa" rows={data.byCompany} showFees />
          <ProfitTable title="Familia" rows={data.byFamily} />
          {data.sinFamilia?.length ? (
            <details className="gerencia-fold">
              <summary>Qué hay en «Sin familia» ({data.sinFamilia.length} productos · {usd(data.sinFamilia.reduce((sum, row) => sum + row.venta, 0))})</summary>
              <p className="muted small">Productos que no están en el catálogo del cotizador ni tienen familia en Stock → Clasificar. Cargales la familia ahí y pasan a su grupo.</p>
              <ul className="ger-detail-list">
                {data.sinFamilia.slice(0, 40).map((row) => <li key={`${row.canal}|${row.company}|${row.sku}|${row.nombre}`}><span>{row.sku ? <strong>{row.sku} </strong> : null}<span className="small">{row.nombre}</span></span><span className="num">{usd(row.venta)}</span><span className="muted small">{row.canal === "ml" ? "Mercado Libre" : row.canal === "shopify" ? "Shopify" : "Directa"}</span></li>)}
              </ul>
              {data.sinFamilia.length > 40 && <p className="muted small">Se muestran los 40 que más venden.</p>}
            </details>
          ) : null}
          {data.services?.length ? <MissingList title="Servicios y envíos (no son productos)" rows={data.services} hint="Envíos, fletes, mano de obra, aplicación por m² y lo marcado «No es producto» en Stock → Clasificar. Suman en la venta pero no en la ganancia por producto." /> : null}
          <MissingList title="Productos sin costo" rows={data.missing} hint="Cargá el costo en Stock → Hoja (panel del producto) o en Contabilium: la ganancia se recalcula sola." />
          <MissingList title="Costo a revisar" rows={data.review} hint="El costo es más del doble de lo vendido o 11 veces menos: casi siempre un costo por kilo contra una venta por unidad, un servicio (mano de obra) o un costo en otra moneda." />
          <p className="muted small">
            Ganancia = venta sin IVA − costo del sistema (compra, Contabilium o a mano) − comisión y envío de Mercado Libre.
            {ml.fee != null ? ` Mercado Libre: comisión real de 30 días de cada producto (promedio ${pct(Math.round(ml.fee * 1000) / 10)})` : " Mercado Libre: sin comisión medida"}
            {ml.ship != null ? ` y envío ${pct(Math.round(ml.ship * 1000) / 10)} de lo vendido; es un estimado.` : "."}
            {" "}Shopify: sin comisión de cobro cargada. Directa: sin comisión.{data.rate ? ` Costos en pesos al dólar BNA $ ${data.rate.toLocaleString("es-AR")}.` : ""}
          </p>
        </>
      )}
    </section>
  );
}

const MONTH_TYPES = [["mes", "Mes"]];

export function GerenciaGananciaNeta({ supabase = null, today = arToday() }) {
  const [pick, setPick, period] = usePeriod(today);
  const mes = period?.from?.slice(0, 7) || today.slice(0, 7);
  const state = useLoad(supabase && period ? async () => {
    const [profit, gastos] = await Promise.all([loadProfit(supabase, period), listGastos(supabase, `${mes}-01`)]);
    return { profit, gastos, neta: gananciaNeta(profit.byCompany, gastos.rows, mes, { rate: profit.rate }) };
  } : null, [supabase, period?.from, period?.to]);
  if (!supabase) return <OfflineNotice what="La ganancia neta" />;
  const data = state.data;
  return (
    <section className="panel gerencia-ganancia">
      <div className="panel-head"><div><span className="eyebrow">USD sin IVA · por empresa</span><h2>Ganancia neta</h2></div><PeriodPicker value={pick} onChange={setPick} today={today} types={MONTH_TYPES} /></div>
      {state.error && <p className="form-notice">No se pudo leer: {state.error}</p>}
      {data?.gastos.missing && <p className="muted small">Todavía no están las tablas de Gastos en la base: la neta queda igual a la bruta.</p>}
      <div className="gerencia-kpi-grid">
        <Kpi loading={state.loading} label="Ganancia bruta" value={usd(data?.neta.total.bruta)} />
        <Kpi loading={state.loading} label="Gastos del mes" value={usd(data?.neta.total.gastos)} />
        <Kpi loading={state.loading} label="Ganancia neta" value={usd(data?.neta.total.neta)} tone={data && data.neta.total.neta < 0 ? "bad" : ""} />
      </div>
      {data && data.neta.filas.length > 0 && (
        <div className="table-scroll"><table className="sales-history-table gerencia-table">
          <thead><tr><th scope="col">Empresa</th><th scope="col" className="num">Venta sin IVA</th><th scope="col" className="num">Ganancia bruta</th><th scope="col" className="num">Gastos</th><th scope="col" className="num">Ganancia neta</th></tr></thead>
          <tbody>{data.neta.filas.map((row) => (
            <tr key={row.id}>
              <td data-label="Empresa"><strong>{row.label}</strong>{row.cobertura != null && row.cobertura < 90 ? <div className="muted small">{row.cobertura} % de la venta con costo</div> : null}</td>
              <td data-label="Venta sin IVA" className="num">{usd(row.venta)}</td>
              <td data-label="Ganancia bruta" className="num">{usd(row.bruta)}</td>
              <td data-label="Gastos" className="num">{usd(row.gastos)}<div className="muted small">{row.cantidadGastos} cargado{row.cantidadGastos === 1 ? "" : "s"}</div></td>
              <td data-label="Ganancia neta" className={`num ${tone(row.neta)}`}><strong>{usd(row.neta)}</strong></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="muted small">Ganancia neta = ganancia bruta (Gerencia → Ganancia → Bruta) − gastos del mes cargados en Administración → Gastos (sin IVA). Si faltan gastos o costos, la neta da de más.</p>
    </section>
  );
}
