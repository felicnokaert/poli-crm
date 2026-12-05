// Desglose de lo que debe un cliente (02/12, Felipe: «el detalle de comprobantes que adeuda, con CUIT»). Lo usan
// Facturación → Saldos y Gerencia → Saldos. Solo muestra lo que calculó src/client-balances.mjs.
import { money } from "./billing-view.mjs";
import { formatCuit, plural } from "./client-balances.mjs";
import { bcraChip, bcraHeadline, bcraTone } from "./bcra-view.mjs";
import { SALDOS_NOTA, ajusteResumen, esNotaAjuste } from "./saldos-corte.mjs";

const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");

/** Cartel chico arriba de las pantallas de saldos: el corte del 01/01/2026 (src/saldos-corte.mjs). */
export function SaldosCorteNote() {
  return <p className="small balance-cut-note">{SALDOS_NOTA}</p>;
}

/** Lo que debe (o tiene a favor) en una línea: pesos y dólares separados, nunca sumados. */
export function BalanceAmounts({ amounts, tone = "" }) {
  const parts = [];
  if (amounts.USD) parts.push(money(amounts.USD, "USD"));
  if (amounts.ARS) parts.push(money(amounts.ARS, "ARS"));
  if (!parts.length) return <span className="muted">—</span>;
  return <span className={`balance-amounts ${tone}`}>{parts.map((part) => <strong key={part}>{part}</strong>)}</span>;
}

// hideFavor (04/12, Gerencia): sin la línea «A favor» (a un gerente no le sirve).
export function BalanceDetail({ client, cuit = "", hideFavor = false }) {
  const pending = client.items.filter((item) => item.pendiente > 0);
  const settled = client.items.filter((item) => !(item.pendiente > 0));
  const mixed = Boolean(client.debe.ARS || client.favor.ARS) && Boolean(client.debe.USD || client.favor.USD);
  return (
    <div className="balance-detail">
      <p className="small balance-detail-head">
        <span><b>CUIT:</b> {cuit ? formatCuit(cuit) : "sin dato en la ficha de Contabilium"}</span>
        {ajusteResumen(client.ajuste) ? <span className="balance-compensado">{ajusteResumen(client.ajuste)}</span> : null}
        {client.hasFavor && !hideFavor ? <span><b>A favor:</b> <BalanceAmounts amounts={client.favor} /></span> : null}
        {mixed || client.debe.ARS ? <span title="Cada comprobante en pesos pasado al dólar de ese comprobante, como la cuenta corriente de Contabilium"><b>Todo junto en dólares:</b> ≈ {money(client.usdEq, "USD")}{client.usdEqPartial ? " (falta el dólar de algún comprobante)" : ""}</span> : null}
      </p>
      <div className="table-scroll"><table className="billing-table balance-items">
        <thead><tr><th scope="col">Comprobante</th><th scope="col">Fecha</th><th scope="col" className="num">Días</th><th scope="col" className="num">Total</th><th scope="col" className="num">Pendiente</th></tr></thead>
        <tbody>
          {pending.map((item) => (
            <tr key={`${item.id}|${item.numero}`}>
              <td data-label="Comprobante"><strong>{item.tipo}</strong> {item.numero}{item.credit ? <small className="balance-note good">{item.why === "nc" ? "Nota de crédito sin usar" : "Pagó de más"}</small> : null}{item.notes.length ? <small className="balance-note">{item.notes.join(" · ")}</small> : null}{item.stale ? <small className="balance-note warn">Saldo leído el {shortDate(item.syncedAt)}: puede estar cobrado</small> : null}</td>
              <td data-label="Fecha" className="small">{shortDate(item.fecha)}</td>
              <td data-label="Días" className={`num${!item.credit && item.days > 60 ? " billing-due" : ""}`}>{item.days}</td>
              <td data-label="Total" className="num small">{money(item.total, item.currency)}</td>
              <td data-label="Pendiente" className="num"><strong className={item.credit ? "balance-good" : ""}>{item.credit ? "− " : ""}{money(item.pendiente, item.currency)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {settled.length ? (
        <details className="balance-settled">
          <summary>{plural(settled.length, "comprobante que se compensa y no cuenta", "comprobantes que se compensan y no cuentan")}</summary>
          <ul>{settled.map((item) => <li key={`${item.id}|${item.numero}`} className="small"><strong>{item.tipo}</strong> {item.numero} · {shortDate(item.fecha)} · {money(item.saldo, item.currency)}{item.notes.map((note) => <span key={note} className={esNotaAjuste(note) ? "balance-compensado" : undefined}> · {note}</span>)}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/** Lista de clientes con saldo: cada fila se toca y abre el desglose. mode = "deben" | "favor".
 *  usd (04/12, Gerencia): lo que debe, todo en dólares (cada comprobante al dólar de ese comprobante). */
export function BalanceList({ clients, cuits = null, bcra = null, mode = "deben", open = "", onToggle, companyLabel = (key) => key, usd = false, renderMeta = null }) {
  return (
    <ul className="balance-list">
      {clients.map((client) => {
        const cuit = cuits?.get(client.key) || "";
        const isOpen = open === client.key;
        return (
          <li key={client.key} className={isOpen ? "is-open" : ""}>
            <button type="button" className="balance-row" aria-expanded={isOpen} onClick={() => onToggle(isOpen ? "" : client.key)}>
              <span className="balance-who">
                <strong>{client.cliente}</strong>
                <small>{companyLabel(client.company)}{cuit ? ` · CUIT ${formatCuit(cuit)}` : ""}</small>
              </span>
              <span className="balance-meta">
                {mode === "deben" ? <><small>{plural(client.count, "comprobante", "comprobantes")}</small><small className={client.days > 60 ? "billing-due" : ""}>más viejo: {client.days} días</small></> : <small>a favor</small>}
                {cuit && bcra?.get(cuit) && bcraChip(bcra.get(cuit)) ? <small className={`bcra-chip tone-${bcraTone(bcra.get(cuit))}`} title={`Central de Deudores del BCRA: ${bcraHeadline(bcra.get(cuit))}`}>{bcraChip(bcra.get(cuit))}</small> : null}
                {client.stale ? <small className="balance-warn" title="Hay saldos que no se volvieron a leer de Contabilium en los últimos días">⚠ sin verificar</small> : null}
                {mode === "deben" && renderMeta ? renderMeta(client) : null}
              </span>
              {usd && mode === "deben" ? <span className="balance-amounts"><strong>{money(client.debeUsd ?? client.usdEq, "USD")}</strong></span> : <BalanceAmounts amounts={mode === "deben" ? client.debe : client.favor} tone={mode === "favor" ? "good" : ""} />}
              <span className="balance-chevron" aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
            </button>
            {isOpen ? <BalanceDetail client={client} cuit={cuit} hideFavor={usd} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
