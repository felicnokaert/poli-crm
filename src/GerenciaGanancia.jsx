// Piezas de la ganancia (02/12, Felipe: «formular la ganancia real»). 04/12: la pantalla es Gerencia → Canales
// (src/GerenciaCanales.jsx, canales y ganancia en una sola vista). La lógica está en src/profit.mjs y src/gastos.mjs.
import { useMemo } from "react";
import { Pager, usePaged } from "./Pager.jsx";

export const usd = (value) => (value == null ? "—" : `USD ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`);
export const pct = (value) => (value == null ? "—" : `${value.toLocaleString("es-AR")} %`);
const tone = (value) => (value < 0 ? "gerencia-down" : "");

export function ProfitTable({ title, rows, showFees = false }) {
  const visible = useMemo(() => rows.filter((row) => Math.abs(row.venta) > 0.5 || Math.abs(row.ganancia) > 0.5), [rows]);
  // 6/12 (Felipe): por familia la lista es larga: va por páginas (1 · 2 · 3 …).
  const paged = usePaged(visible, 25, title);
  const shown = paged.rows;
  if (!visible.length) return null;
  return (
    <>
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
    <Pager paged={paged} label="filas" />
    </>
  );
}

export function MissingList({ title, rows, hint }) {
  const paged = usePaged(rows, 25, title);
  if (!rows.length) return null;
  return (
    <details className="gerencia-fold">
      <summary>{title} ({rows.length})</summary>
      <p className="muted small">{hint}</p>
      <div className="table-scroll"><table className="sales-history-table gerencia-table">
        <thead><tr><th scope="col">Producto</th><th scope="col">Canal</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Venta sin IVA</th><th scope="col">Motivo</th></tr></thead>
        <tbody>{paged.rows.map((row) => (
          <tr key={`${row.canal}|${row.company}|${row.sku}|${row.nombre}`}>
            <td data-label="Producto">{row.sku ? <strong>{row.sku} </strong> : null}{row.nombre}</td>
            <td data-label="Canal">{row.canal === "ml" ? "Mercado Libre" : row.canal === "shopify" ? "Shopify" : "Directa"}</td>
            <td data-label="Cantidad" className="num">{Math.round(row.cantidad * 100) / 100}</td>
            <td data-label="Venta sin IVA" className="num">{usd(row.venta)}</td>
            <td data-label="Motivo" className="small">{row.motivo}{row.costoUnitario != null ? ` (costo ${usd(row.costoUnitario)} c/u)` : ""}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <Pager paged={paged} label="productos" top />
    </details>
  );
}

