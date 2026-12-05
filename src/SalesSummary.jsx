import { useMemo, useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { GOAL_METRICS } from "./sales-model.mjs";
import { availableYears, defaultMetric, goalVsSalesBars, salesSeries } from "./sales-history.mjs";

// Ventas → Resumen (4/12, Felipe: «primero un gráfico simple de ventas contra objetivos en el tiempo, con dos colores»).
// Por mes del año elegido: una barra para el objetivo y otra para lo vendido. Tocar un mes abre la lista de ese mes.
// Los objetivos se cargan en la pestaña «Objetivos».
export function SalesSummary({ sales = [], goals = [], units = {}, fallbackRate = 0, onPickMonth = null, onEditGoals = null }) {
  const years = useMemo(() => availableYears(sales, goals), [sales, goals]);
  const [year, setYear] = useState(years[0]);
  const [metric, setMetric] = useState(() => defaultMetric(goals));
  const series = useMemo(() => salesSeries(sales, goals, { year, granularity: "month", metric, units, fallbackRate }), [sales, goals, year, metric, units, fallbackRate]);
  const chart = useMemo(() => goalVsSalesBars(series), [series]);
  const format = GOAL_METRICS[metric]?.format || ((value) => String(value));
  const [picked, setPicked] = useState("");
  const pickedBar = chart.bars.find((bar) => bar.key === picked);
  // 07/12 (revisión): con el dedo, el primer toque muestra mes y monto abajo; el segundo abre las ventas de ese mes.
  // Con el mouse sigue como antes (el valor se ve al pasar por encima y el clic abre el mes).
  const pointer = useRef("mouse");
  const pick = (bar) => {
    const touch = pointer.current === "touch" || pointer.current === "pen";
    setPicked(bar.key);
    if (touch && picked !== bar.key) return;
    onPickMonth?.(bar.key);
  };
  return (
    <section className="panel sales-summary">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Resumen</span>
          <h2><BarChart3 size={18} aria-hidden="true" /> Ventas contra objetivos</h2>
          <p>Cada mes del año: el objetivo y lo vendido. Tocá un mes para ver el monto y sus ventas.</p>
        </div>
        <div className="panel-head-actions">
          <select aria-label="Año" value={year} onChange={(event) => { setYear(event.target.value); setPicked(""); }}>{years.map((y) => <option key={y}>{y}</option>)}</select>
          <select aria-label="Qué medir" value={metric} onChange={(event) => setMetric(event.target.value)}>{Object.entries(GOAL_METRICS).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}</select>
        </div>
      </div>
      <div className="sales-history-summary">
        <div><span>Vendido {year}</span><strong>{format(chart.total)}</strong></div>
        <div><span>Objetivo {year}</span><strong>{chart.targetTotal ? format(chart.targetTotal) : "Sin cargar"}</strong></div>
        <div><span>Cumplido</span><strong>{chart.pct === null ? "—" : `${chart.pct} %`}</strong>{chart.monthsWithTarget ? <small className="muted">{chart.monthsReached} de {chart.monthsWithTarget} meses llegaron</small> : null}</div>
      </div>
      <div className="sales-sum-bars" role="group" aria-label={`Objetivo y vendido por mes, ${year}`}>
        {chart.bars.map((bar) => (
          <button key={bar.key} type="button" className={`sales-sum-col${bar.key === picked ? " picked" : ""}`} aria-pressed={bar.key === picked} onPointerDown={(event) => { pointer.current = event.pointerType || "mouse"; }} onClick={() => pick(bar)}
            title={`${bar.label} ${year}: vendido ${format(bar.value)}${bar.target ? ` · objetivo ${format(bar.target)}` : " · sin objetivo"}`}
            aria-label={`${bar.label}: vendido ${format(bar.value)}${bar.target ? `, objetivo ${format(bar.target)}` : ", sin objetivo"}`}>
            <span className="sales-sum-pair">
              <span className="sales-sum-bar goal" style={{ height: `${bar.targetPct}%` }} />
              <span className="sales-sum-bar sold" style={{ height: bar.value > 0 ? `max(2px, ${bar.valuePct}%)` : "0" }} />
            </span>
            <span className="sales-sum-label">{bar.label}</span>
          </button>
        ))}
      </div>
      {pickedBar ? <p className="sales-bar-detail" role="status"><strong>{pickedBar.label} {year}:</strong> vendido {format(pickedBar.value)} · {pickedBar.count} {pickedBar.count === 1 ? "venta" : "ventas"}{pickedBar.target ? ` · objetivo ${format(pickedBar.target)}` : " · sin objetivo"}{onPickMonth ? <> · <button type="button" className="link-button" onClick={() => onPickMonth(pickedBar.key)}>Ver sus ventas</button></> : null}</p> : null}
      <p className="muted small sales-sum-legend"><span className="sales-sum-dot goal" aria-hidden="true" /> Objetivo <span className="sales-sum-dot sold" aria-hidden="true" /> Vendido</p>
      {!chart.targetTotal && onEditGoals ? <p className="form-notice">Todavía no hay objetivos de «{GOAL_METRICS[metric]?.label}» en {year}. <button type="button" className="secondary" onClick={onEditGoals}>Cargar objetivos</button></p> : null}
    </section>
  );
}
