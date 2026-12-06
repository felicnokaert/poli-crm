// 02/12 (Felipe): en Gerencia, «N productos bajo el mínimo» (todos los productos con mínimo cargado) con link a la
// lista: Stock → Productos con el filtro «Bajo el mínimo». Las tarjetas de Tambores y Máquinas siguen igual, abajo.
export const STOCK_FILTRO_KEY = "poliplast-stock-status";

/** Deja pedido el filtro de estado de la Hoja de Stock (lo toma StockView al abrir). */
export function abrirStockFiltro(status) {
  try { sessionStorage.setItem(STOCK_FILTRO_KEY, status); sessionStorage.setItem("poliplast-stock-tab", "stock"); } catch { /* sin almacenamiento */ }
}

export function BajoMinimoResumen({ bajos = [], onVer }) {
  const n = bajos.length;
  return (
    <section className={`panel minimo-resumen${n ? " hay" : ""}`} aria-live="polite">
      <strong>{n === 0 ? "Ningún producto bajo el mínimo" : n === 1 ? "1 producto bajo el mínimo" : `${n} productos bajo el mínimo`}</strong>
      <span className="muted small">{n ? bajos.slice(0, 3).map((f) => f.nombre || f.sku).join(" · ") + (n > 3 ? ` y ${n - 3} más` : "") : "Según lo último contado. El mínimo se carga por producto en Stock → Clasificar."}</span>
      {n ? <button type="button" className="secondary" onClick={onVer}>Ver la lista</button> : null}
    </section>
  );
}
