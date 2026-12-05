// Piezas chicas de «Ventas por vendedor» que usan Gerencia → Ventas y Ventas → Mis ventas (5/12): la barra de
// cumplimiento del objetivo y la lista por unidad / familia. Una sola versión para las dos pantallas.
import { money } from "./billing-view.mjs";

export const usdShort = (value) => {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  if (abs >= 1e6) return `USD ${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 2 })} M`;
  if (abs >= 1e4) return `USD ${Math.round(n / 1e3).toLocaleString("es-AR")} mil`;
  return money(n, "USD");
};

export function ComplianceCell({ lines = [] }) {
  if (!lines.length) return <span className="muted small">sin objetivo</span>;
  return (
    <div className="gerencia-goal-list">
      {lines.map((line) => (
        <div key={`${line.dim}|${line.label}`} className="gerencia-goal">
          <div className="gerencia-goal-bar" role="progressbar" aria-valuenow={Math.min(100, line.pct ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={`Cumplimiento del objetivo ${line.label}`}><i className={line.pct >= 100 ? "is-done" : line.pct >= 70 ? "is-near" : ""} style={{ width: `${Math.min(100, line.pct ?? 0)}%` }} /></div>
          <small><strong>{line.pct} %</strong> {line.dim === "total" ? "" : `${line.label} · `}de {usdShort(line.goal)}</small>
        </div>
      ))}
    </div>
  );
}

export function BreakdownList({ title, map }) {
  const entries = Object.entries(map || {}).filter(([, usd]) => Math.abs(usd) >= 0.5).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return null;
  return (
    <div className="ger-breakdown">
      <strong className="small">{title}</strong>
      <ul className="ger-detail-list">{entries.map(([key, usd]) => <li key={key}><span>{key}</span><span className="num">{money(usd, "USD")}</span></li>)}</ul>
    </div>
  );
}
