import { useEffect, useRef, useState } from "react";
import { chartSummary } from "./stock-weekly.mjs";

// Gráfico de barras de ventas (USD o unidades), por semana o por mes. En el celular se toca una barra y se ve su valor.
// 02/12 (Felipe: «el gráfico no es claro»): con más de 14 semanas arranca por mes, cada barra lleva su valor arriba
// cuando entran, y arriba se ve el total del período y el promedio.
const money = (value) => `USD ${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const unitsTxt = (value) => `${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 1 })} u.`;
const short = (value) => { const n = Number(value) || 0; const a = Math.abs(n); return a >= 1e6 ? `${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M` : a >= 1e3 ? `${(n / 1e3).toLocaleString("es-AR", { maximumFractionDigits: a >= 1e4 ? 0 : 1 })} k` : n.toLocaleString("es-AR", { maximumFractionDigits: 0 }); };
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmtWeek = (week) => `${week.slice(8, 10)}/${week.slice(5, 7)}`;
const fmtMonth = (row) => `${MESES[Number(row.month.slice(5, 7)) - 1]} ${row.month.slice(2, 4)}`;

export function WeeklyBars({ rows = [], monthRows = null, label = "Ventas por semana" }) {
  const [metric, setMetric] = useState("usd");
  const [byMonth, setByMonth] = useState(() => Boolean(monthRows && rows.length > 14));
  const [picked, setPicked] = useState(-1);
  const box = useRef(null);
  const shown = byMonth && monthRows ? monthRows : rows;
  const fmt = byMonth && monthRows ? fmtMonth : (row) => fmtWeek(row.week);
  const unit = byMonth && monthRows ? "mes" : "semana";
  // Abre mostrando lo más nuevo (a la derecha).
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, [shown.length]);
  useEffect(() => { setPicked(-1); }, [byMonth]);
  if (!rows.length) return <p className="muted small">Sin ventas en el período.</p>;
  const values = shown.map((row) => (metric === "units" ? row.units : row.usd));
  const max = Math.max(0, ...values);
  const at = picked >= 0 && picked < shown.length ? picked : shown.length - 1;
  const current = shown[at];
  const total = chartSummary(shown);
  const withValues = shown.length <= 14;
  return (
    <div className="weekly-bars">
      <div className="weekly-bars-head">
        <div className="segmented" role="group" aria-label="Medida del gráfico">
          <button type="button" aria-pressed={metric === "usd"} className={metric === "usd" ? "selected" : ""} onClick={() => setMetric("usd")}>USD</button>
          <button type="button" aria-pressed={metric === "units"} className={metric === "units" ? "selected" : ""} onClick={() => setMetric("units")}>Unidades</button>
        </div>
        {monthRows ? (
          <div className="segmented" role="group" aria-label="Agrupar">
            <button type="button" aria-pressed={!byMonth} className={!byMonth ? "selected" : ""} onClick={() => setByMonth(false)}>Por semana</button>
            <button type="button" aria-pressed={byMonth} className={byMonth ? "selected" : ""} onClick={() => setByMonth(true)}>Por mes</button>
          </div>
        ) : null}
      </div>
      <p className="weekly-bars-total small">Total del período: <b>{metric === "units" ? unitsTxt(total.units) : money(total.usd)}</b> · promedio por {unit}: <b>{metric === "units" ? unitsTxt(total.avgUnits) : money(total.avgUsd)}</b></p>
      <p className="ranking-readout small" role="status">{byMonth && monthRows ? <>Mes de <b>{fmt(current)}</b></> : <>Semana del <b>{fmt(current)}</b></>}: <b>{money(current.usd)}</b> · {unitsTxt(current.units)}{at === shown.length - 1 ? <span className="muted"> ({unit} en curso)</span> : null}{picked < 0 ? <span className="muted"> · tocá una barra para ver otra</span> : null}</p>
      <div className={`ranking-weeks${withValues ? " with-values" : ""}`} aria-label={label} ref={box}>
        {shown.map((row, index) => (
          <button type="button" key={row.week} className={`ranking-week${index === at ? " is-picked" : ""}${index === shown.length - 1 ? " is-current" : ""}`} aria-pressed={index === at} aria-label={`${byMonth && monthRows ? "Mes de" : "Semana del"} ${fmt(row)}: ${money(row.usd)}, ${unitsTxt(row.units)}`} onClick={() => setPicked(index)}>
            {withValues && values[index] > 0 ? <b className="ranking-week-val">{short(values[index])}</b> : null}
            <i style={{ height: `${max > 0 && values[index] > 0 ? Math.max(3, (values[index] / max) * (withValues ? 82 : 100)) : 0}%` }} />
            <span>{shown.length <= 14 || index === at || (shown.length - 1 - index) % Math.ceil(shown.length / 8) === 0 ? fmt(row) : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
