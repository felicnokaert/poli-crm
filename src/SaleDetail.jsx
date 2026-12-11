// La ficha de una venta (11/12, Felipe: «que esté relacionado por número de comprobante y cliente, y dentro traiga la
// info»). Sirve para una venta cargada a mano y para un comprobante de Contabilium: cliente (con su ficha), comprobante,
// fecha, vendedor, renglones, totales, moneda y TC, el PDF que se subió y el estado del vínculo. Solo la venta cargada a
// mano se puede confirmar, desvincular o editar; nada se escribe en Contabilium.
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { companyLabel, money } from "./billing-view.mjs";
import { LINK_STATES, compRef, compTotals, findAppClient, saleDocKey, saleDocLabel } from "./sale-link.mjs";
import { loadCompItems } from "./sale-link-data.js";

const fmtDate = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : "—"; };
const qty = (value) => (Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 3 });

export function LinkChip({ state }) {
  if (state === "contabilium") return <span className="sale-link-chip is-ctb" title="Comprobante de Contabilium">Contabilium</span>;
  const info = LINK_STATES[state];
  if (!info) return null;
  return <span className={`sale-link-chip is-${info.tone}`} title={info.help}>{info.label}</span>;
}

function Lines({ supabase, comp, sale }) {
  const [state, setState] = useState({ loading: Boolean(comp), error: "", rows: null });
  useEffect(() => {
    if (!comp || !supabase) { setState({ loading: false, error: "", rows: null }); return undefined; }
    let alive = true;
    setState({ loading: true, error: "", rows: null });
    (async () => {
      try {
        const rows = await loadCompItems(supabase, comp);
        if (alive) setState({ loading: false, error: "", rows });
      } catch (failure) {
        if (alive) setState({ loading: false, error: failure?.message || String(failure), rows: null });
      }
    })();
    return () => { alive = false; };
  }, [supabase, comp?.company, comp?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.loading) return <div className="ml-skeleton" role="status" aria-label="Cargando renglones"><i /><i /></div>;
  const currency = comp ? compTotals(comp).currency : sale?.currency === "USD" ? "USD" : "ARS";
  if (state.rows?.length) {
    return (
      <div className="table-scroll"><table className="sales-history-table gerencia-table sale-detail-lines">
        <thead><tr><th scope="col">Código</th><th scope="col">Producto</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Precio</th><th scope="col" className="num">Neto</th><th scope="col" className="num">Neto USD</th></tr></thead>
        <tbody>{state.rows.map((row) => {
          const neto = (Number(row.neto) || 0) * (row.signo === -1 ? -1 : 1);
          return (
            <tr key={row.linea}>
              <td data-label="Código">{row.codigo || "—"}</td>
              <td data-label="Producto">{row.nombre || "—"}</td>
              <td data-label="Cantidad" className="num">{qty(row.cantidad)}</td>
              <td data-label="Precio" className="num">{Number(row.cantidad) ? money(Math.abs(neto) / Math.abs(Number(row.cantidad)), currency) : "—"}</td>
              <td data-label="Neto" className="num">{money(neto, currency)}</td>
              <td data-label="Neto USD" className="num">{row.neto_usd === null || row.neto_usd === undefined ? "—" : money(Number(row.neto_usd) * (row.signo === -1 ? -1 : 1), "USD")}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    );
  }
  const own = Array.isArray(sale?.items) ? sale.items : [];
  if (own.length) {
    return (
      <>
        {comp ? <p className="muted small">{state.error ? `No se pudieron leer los renglones de Contabilium (${state.error}).` : "Contabilium todavía no copió los renglones de este comprobante."} Estos son los que se leyeron del PDF:</p> : <p className="muted small">Renglones leídos del PDF:</p>}
        <div className="table-scroll"><table className="sales-history-table gerencia-table sale-detail-lines">
          <thead><tr><th scope="col">Código</th><th scope="col">Producto</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Precio</th><th scope="col" className="num">Neto</th></tr></thead>
          <tbody>{own.map((item, index) => (
            <tr key={`${item.code}-${index}`}>
              <td data-label="Código">{item.code || "—"}</td>
              <td data-label="Producto">{item.description || "—"}</td>
              <td data-label="Cantidad" className="num">{qty(item.quantity)}</td>
              <td data-label="Precio" className="num">{money(item.unitPrice, currency)}</td>
              <td data-label="Neto" className="num">{money((Number(item.unitPrice) || 0) * (Number(item.quantity) || 0), currency)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </>
    );
  }
  return <p className="muted small">{comp ? (state.error ? `No se pudieron leer los renglones: ${state.error}` : "Contabilium todavía no copió los renglones de este comprobante.") : "Esta venta se cargó sin renglones."}</p>;
}

/**
 * row: { kind: 'manual'|'contabilium', sale, comp, state, candidates }
 * onSaveSale(sale): guarda la venta cargada a mano (confirmar / desvincular). onEdit(sale): abre el formulario.
 */
export default function SaleDetail({ row, supabase = null, clients = [], sellerNames = {}, onOpenClient = null, onEdit = null, onSaveSale = null, onClose }) {
  useEffect(() => { const onKey = (event) => { if (event.key === "Escape") onClose?.(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);
  if (!row) return null;
  const { sale, comp, state, candidates = [] } = row;
  const totals = comp ? compTotals(comp) : null;
  const client = findAppClient(clients, { company: comp?.company, clienteId: comp?.cliente_id, cuit: comp?.cuit || sale?.customerCuit, name: comp?.cliente || sale?.customer });
  const sellerId = comp?.vendedor ? String(comp.vendedor) : "";
  const seller = sellerId ? (sellerNames[sellerId] || `Vendedor ${sellerId}`) : "";
  const title = comp ? `${comp.tipo || "Comprobante"} ${comp.numero}` : saleDocLabel(sale);
  const rejected = Array.isArray(sale?.ctbRejected) ? sale.ctbRejected : [];
  const confirm = (picked) => onSaveSale?.({ ...sale, ctbLink: { company: picked.company, id: String(picked.id), numero: picked.numero, at: new Date().toISOString() }, ctbRejected: rejected.filter((ref) => ref !== compRef(picked)) });
  const reject = (refs) => onSaveSale?.({ ...sale, ctbLink: null, ctbRejected: [...new Set([...rejected, ...refs])] });
  const info = LINK_STATES[state];
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="sale-detail-title" onClick={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div className="modal sale-detail">
        <div className="modal-head">
          <div>
            <span className="eyebrow">{row.kind === "manual" ? "Venta cargada a mano" : "Contabilium"}{comp ? ` · ${companyLabel(comp.company)}` : sale?.unit ? ` · ${sale.unit}` : ""}</span>
            <h2 id="sale-detail-title">{title}</h2>
            <p><LinkChip state={state} /> {info ? <span className="muted small">{info.help}</span> : null}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X /></button>
        </div>

        <dl className="sale-detail-grid">
          <div><dt>Cliente</dt><dd><strong>{comp?.cliente || sale?.customer || "—"}</strong>{client && onOpenClient ? <> · <button type="button" className="link-button" onClick={() => { onClose?.(); onOpenClient(client.id); }}>Abrir su ficha</button></> : <small className="muted"> · sin ficha en Clientes</small>}</dd></div>
          <div><dt>CUIT</dt><dd>{comp?.cuit || sale?.customerCuit || "—"}</dd></div>
          <div><dt>Fecha</dt><dd>{fmtDate(comp?.fecha || sale?.date)}</dd></div>
          <div><dt>Vendedor</dt><dd>{seller || "—"}</dd></div>
          <div><dt>Moneda</dt><dd>{totals ? totals.currency : sale?.currency || "ARS"}{(totals?.currency || sale?.currency) === "USD" ? ` · TC ${totals?.tc || sale?.exchangeRate || "—"}` : ""}</dd></div>
          {sale ? <div><dt>Número cargado</dt><dd>{saleDocLabel(sale)}</dd></div> : null}
        </dl>

        <h3 className="sale-detail-h">Renglones</h3>
        <Lines supabase={supabase} comp={comp?.id && comp?.company && comp?.numero ? comp : null} sale={sale} />

        <h3 className="sale-detail-h">Totales</h3>
        <div className="sale-detail-totals">
          {totals ? <>
            <div><span>Neto (Contabilium)</span><strong>{money(totals.neto, totals.currency)}</strong></div>
            <div><span>Total con IVA</span><strong>{money(totals.total, totals.currency)}</strong></div>
            <div><span>Neto en dólares</span><strong>{totals.netoUsd === null ? "—" : money(totals.netoUsd, "USD")}</strong></div>
            {totals.saldo !== null ? <div><span>Saldo sin cobrar</span><strong>{money(totals.saldo, totals.currency)}</strong></div> : null}
          </> : null}
          {sale ? <div><span>Neto cargado a mano</span><strong>{money(sale.netAmount, sale.currency === "USD" ? "USD" : "ARS")}</strong></div> : null}
        </div>

        {sale ? (
          <p className="muted small sale-detail-pdf">
            {sale.sourceFile ? <>PDF subido: <strong>{sale.sourceFile}</strong>. La app guarda lo que leyó del PDF, no el archivo.</> : "Cargada con el formulario (sin PDF)."}
          </p>
        ) : null}

        {sale && state === "sugerida" && candidates.length ? (
          <section className="sale-detail-suggest" aria-label="Comprobantes parecidos en Contabilium">
            <h3 className="sale-detail-h">¿Es alguno de estos?</h3>
            <ul>
              {candidates.map((cand) => {
                const t = compTotals(cand);
                return (
                  <li key={compRef(cand)}>
                    <span><strong>{cand.tipo} {cand.numero}</strong> · {companyLabel(cand.company)} · {fmtDate(cand.fecha)} · {cand.cliente} · neto {money(t.neto, t.currency)}</span>
                    <button type="button" className="primary" onClick={() => confirm(cand)}>Es este</button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="secondary" onClick={() => reject(candidates.map(compRef))}>No es ninguno</button>
          </section>
        ) : null}

        <div className="modal-actions">
          {sale && state === "vinculada" && comp?.id ? <button type="button" className="danger-link" onClick={() => reject([compRef(comp)])} title="Si Contabilium la unió con otro comprobante">No es este comprobante</button> : null}
          {sale && onEdit ? <button type="button" className="secondary" onClick={() => onEdit(sale)}>Editar venta</button> : null}
          <button type="button" className="primary" onClick={onClose}>Cerrar</button>
        </div>
        {sale && !saleDocKey(sale) ? <p className="form-notice">Esta venta no tiene punto de venta y número completos: cargalos con «Editar venta» para que se vincule sola.</p> : null}
      </div>
    </div>
  );
}
