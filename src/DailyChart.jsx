import { useState } from "react";
import { ACCOUNT_COLORS } from "./ml-board.mjs";
import { niceMax } from "./ml-summary.mjs";

const money = (value, currency) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: currency || "ARS", maximumFractionDigits: 0 }) : "—");
const number = (value) => (typeof value === "number" ? value.toLocaleString("es-AR") : "—");
const dayLabel = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export const CHART_METRICS = [["amount", "Facturado"], ["orders", "Ventas"], ["visits", "Visitas"]];

// Gráfico del Resumen (21/10, Felipe: "mejores gráficos"; 30/11: eje con valores, detalle al tocar y período
// anterior). Barras con degradé (apiladas por cuenta si se ven todas), línea de promedio, el día más alto
// resaltado y, si hay dato, la línea del período anterior (mismo largo: semana anterior, 30 días anteriores…).
const short = (value) => (value >= 1e6 ? `${(value / 1e6).toFixed(1).replace(".", ",")} M` : value >= 1e3 ? `${Math.round(value / 1e3)} mil` : String(Math.round(value)));

export function DailyChart({ days = [], metric, currency, stacks = [], tone = "", previous = [], periodLabel = "período anterior" }) {
  const [active, setActive] = useState(null);
  const own = days.map((day) => (typeof day[metric] === "number" ? day[metric] : 0));
  const values = stacks.length ? days.map((_, index) => stacks.reduce((sum, stack) => sum + (stack.values[index] || 0), 0)) : own;
  if (!days.length || values.every((value) => value === 0)) return <p className="muted">Sin datos para graficar en este período.</p>;
  const before = previous.length === days.length ? previous.map((day) => (typeof day[metric] === "number" ? day[metric] : 0)) : [];
  const L = 46;
  const W = 680;
  const H = 92;
  const top = 18;
  const max = Math.max(...values);
  const scale = niceMax(Math.max(max, ...before));
  const best = values.indexOf(max);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const width = (W - L) / days.length;
  const step = Math.max(1, Math.ceil(days.length / 10));
  const format = (value) => (metric === "amount" ? money(value, currency) : number(value));
  const tag = (value) => (metric === "amount" ? `$ ${short(value)}` : short(value));
  const yOf = (value) => top + H - (value / scale) * H;
  const single = ACCOUNT_COLORS[tone] || "";
  const ticks = [0, 0.5, 1].map((share) => share * scale);
  const prevPoints = before.map((value, index) => `${L + index * width + width / 2},${yOf(value)}`).join(" ");
  const beforeTotal = before.reduce((sum, value) => sum + value, 0);
  const nowTotal = values.reduce((sum, value) => sum + value, 0);
  const shown = active == null ? null : days[active];
  return (
    <figure className="ml-chart-wrap" onPointerLeave={(event) => { if (event.pointerType === "mouse") setActive(null); }}>
      <svg className="sales-chart ml-chart" viewBox={`0 0 ${W} ${H + top + 22}`} role="img" aria-label={`${CHART_METRICS.find(([key]) => key === metric)?.[1]} por día`}>
        <defs>
          <linearGradient id="ml-bar-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={single || "var(--brand-red, #ed1c24)"} stopOpacity="0.95" />
            <stop offset="100%" stopColor={single || "var(--brand-red, #ed1c24)"} stopOpacity="0.4" />
          </linearGradient>
        </defs>
        {ticks.map((value) => (
          <g key={value}>
            {value > 0 && <line x1={L} x2={W} y1={yOf(value)} y2={yOf(value)} className="ml-chart-grid" />}
            <text x={L - 6} y={yOf(value) + 4} textAnchor="end" className="ml-chart-label ml-chart-tick">{tag(value)}</text>
          </g>
        ))}
        <line x1={L} x2={W} y1={H + top} y2={H + top} className="ml-chart-axis" />
        {days.map((day, index) => {
          const x = L + index * width;
          const barWidth = Math.max(4, Math.min(26, width * 0.5));
          const left = x + (width - barWidth) / 2;
          const total = Math.round((values[index] / scale) * H);
          let used = 0;
          return (
            <g key={day.day} className={`ml-chart-col ${index === best ? "is-best" : ""} ${index === active ? "is-active" : ""}`} style={{ "--i": index }}>
              <rect x={x} y={top} width={width} height={H} className="ml-chart-hit" onPointerEnter={(event) => { if (event.pointerType === "mouse") setActive(index); }} onClick={() => setActive(index)} />
              {stacks.length ? stacks.map((stack) => {
                const part = values[index] ? Math.round(((stack.values[index] || 0) / scale) * H) : 0;
                const y = top + H - used - part;
                used += part;
                return part > 0 ? <rect key={stack.key} x={left} y={y} width={barWidth} height={part} rx={2} className="ml-chart-bar" fill={ACCOUNT_COLORS[stack.tone]} pointerEvents="none" /> : null;
              }) : <rect x={left} y={top + H - total} width={barWidth} height={Math.max(total, values[index] ? 3 : 0)} rx={Math.min(6, barWidth / 3)} className="ml-chart-bar" fill="url(#ml-bar-fill)" pointerEvents="none" />}
              {index === best && active == null && <text x={x + width / 2} y={top + H - total - 6} textAnchor="middle" className="ml-chart-value">{tag(values[index])}</text>}
              {index % step === 0 && <text x={x + width / 2} y={H + top + 15} textAnchor="middle" className="ml-chart-label">{dayLabel(day.day)}</text>}
            </g>
          );
        })}
        {before.length > 0 && <polyline points={prevPoints} className="ml-chart-previous" pointerEvents="none" />}
        <line x1={L} x2={W} y1={yOf(average)} y2={yOf(average)} className="ml-chart-average" pointerEvents="none" />
      </svg>
      {shown ? (
        <div className="ml-chart-tip" role="status">
          <strong>{dayLabel(shown.day)}: {format(values[active])}</strong>
          {stacks.length > 0 && <span>{stacks.filter((stack) => stack.values[active]).map((stack) => `${stack.name} ${format(stack.values[active] || 0)}`).join(" · ") || "sin datos por cuenta"}</span>}
          {metric !== "orders" && typeof shown.orders === "number" && <span>{number(shown.orders)} venta{shown.orders === 1 ? "" : "s"}</span>}
          {before.length > 0 && <span>{periodLabel}, mismo día: {format(before[active])}</span>}
        </div>
      ) : (
        <figcaption className="muted small">
          Día más alto: <strong>{dayLabel(days[best].day)}</strong> con {format(max)} · promedio por día {format(Math.round(average))} (línea punteada)
          {before.length > 0 && <> · <span className="ml-chart-prev-key">{periodLabel}</span>: {format(beforeTotal)} en total{beforeTotal ? ` (ahora ${nowTotal >= beforeTotal ? "+" : ""}${Math.round(((nowTotal - beforeTotal) / beforeTotal) * 100)} %)` : ""}</>}
          {" "}· Tocá un día para ver el detalle.
        </figcaption>
      )}
    </figure>
  );
}
