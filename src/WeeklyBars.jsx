import { useEffect, useRef, useState } from "react";

// Gráfico de barras por semana (USD o unidades). En el celular se toca una barra y se ve su valor (01/12).
const money = (value) => `USD ${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const unitsTxt = (value) => `${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 1 })} u.`;
const fmtWeek = (week) => `${week.slice(8, 10)}/${week.slice(5, 7)}`;

export function WeeklyBars({ rows = [], label = "Ventas por semana" }) {
  const [metric, setMetric] = useState("usd");
  const [picked, setPicked] = useState(-1);
  const box = useRef(null);
  // Abre mostrando las semanas más nuevas (a la derecha).
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, [rows.length]);
  if (!rows.length) return <p className="muted small">Sin ventas en el período.</p>;
  const values = rows.map((row) => (metric === "units" ? row.units : row.usd));
  const max = Math.max(0, ...values);
  const at = picked >= 0 && picked < rows.length ? picked : rows.length - 1;
  const current = rows[at];
  return (
    <div className="weekly-bars">
      <div className="segmented" role="tablist" aria-label="Medida del gráfico">
        <button type="button" role="tab" aria-selected={metric === "usd"} className={metric === "usd" ? "selected" : ""} onClick={() => setMetric("usd")}>USD</button>
        <button type="button" role="tab" aria-selected={metric === "units"} className={metric === "units" ? "selected" : ""} onClick={() => setMetric("units")}>Unidades</button>
      </div>
      <p className="ranking-readout small" role="status">Semana del <b>{fmtWeek(current.week)}</b>: <b>{money(current.usd)}</b> · {unitsTxt(current.units)}{picked < 0 ? <span className="muted"> · tocá una barra para ver otra semana</span> : null}</p>
      <div className="ranking-weeks" aria-label={label} ref={box}>
        {rows.map((row, index) => (
          <button type="button" key={row.week} className={`ranking-week${index === at ? " is-picked" : ""}`} aria-pressed={index === at} aria-label={`Semana del ${fmtWeek(row.week)}: ${money(row.usd)}, ${unitsTxt(row.units)}`} onClick={() => setPicked(index)}>
            <i style={{ height: `${max > 0 && values[index] > 0 ? Math.max(3, (values[index] / max) * 100) : 0}%` }} />
            <span>{rows.length <= 14 || index === at || (rows.length - 1 - index) % Math.ceil(rows.length / 8) === 0 ? fmtWeek(row.week) : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
