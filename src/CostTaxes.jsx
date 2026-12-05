// Impuestos de cada costo (07/12). Piezas chicas para Compras: el selector de IVA del renglón, el resumen «costo real
// vs crédito fiscal» y el bloque de impuestos del comprobante con los costos de importación. La lógica está en
// src/cost-taxes.mjs; guardar, en src/purchase-store.js (saveCostTaxes). Solo se muestran a quien ve costos.
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { DOC_TAX_KINDS, IMPORT_KINDS, IVA_RATES, costSummary, looksImported, normalizeDocTaxes } from "./cost-taxes.mjs";

const fmt = (value, currency) => {
  const number = Number(value) || 0;
  return currency === "ARS" ? `$ ${number.toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : `USD ${number.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Selector compacto de IVA de un renglón (lo usa la tabla de productos de la orden y la lectura de la IA). */
export function IvaSelect({ value = "", onChange, label = "IVA", disabled = false }) {
  return (
    <select className="cost-iva" value={value || "21"} disabled={disabled} onChange={(event) => onChange?.(event.target.value)} aria-label={label}>
      {IVA_RATES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
    </select>
  );
}

/** Costo real vs crédito fiscal de una orden o factura (en su moneda). */
export function CostSummaryBox({ summary, title = "Costo real e impuestos" }) {
  if (!summary) return null;
  const t = summary.totals;
  const c = summary.currency;
  const rows = [
    ["Neto (sin IVA)", t.neto],
    t.iva ? [`IVA${summary.creditoFiscal ? "" : " (es costo: no da crédito)"}`, t.iva] : null,
    t.impInterno ? ["Impuesto interno", t.impInterno] : null,
    t.percepciones ? ["Percepciones", t.percepciones] : null,
    t.otrosCostos ? ["Flete y otros cargos", t.otrosCostos] : null,
    summary.imported ? ["Costos de importación", t.importCost] : null,
    summary.imported && t.importCredit ? ["IVA y percepciones de aduana", t.importCredit] : null,
    t.retenciones ? ["Retenciones (se descuentan del pago)", t.retenciones] : null,
  ].filter(Boolean);
  return (
    <div className="cost-summary" role="group" aria-label={title}>
      <p className="cost-summary-title small"><b>{title}</b> <span className="muted">· en {c === "ARS" ? "pesos" : "dólares"}{summary.imported ? ` · importación repartida por ${summary.prorrateo === "peso" ? "peso" : summary.prorrateo === "cantidad" ? "cantidad" : "valor"}` : ""}</span></p>
      <div className="cost-summary-kpis">
        <span className="cost-kpi is-real"><small>Costo real</small><strong>{fmt(t.costoReal, c)}</strong><small className="muted">lo que le cuesta a la empresa</small></span>
        <span className="cost-kpi is-credito"><small>Crédito fiscal</small><strong>{fmt(t.creditoFiscal, c)}</strong><small className="muted">se recupera: no es costo</small></span>
      </div>
      <dl className="cost-summary-rows small">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{fmt(value, c)}</dd></div>)}
        <div className="is-total"><dt>Total del comprobante</dt><dd>{fmt(t.totalDocumento, c)}</dd></div>
        {t.retenciones ? <div><dt>A pagar al proveedor</dt><dd>{fmt(t.aPagarProveedor, c)}</dd></div> : null}
      </dl>
      {summary.warnings.map((text) => <p key={text} className="quote-warn small">{text}</p>)}
    </div>
  );
}

const blankExtra = () => ({ kind: "percepcion_iibb", amount: "" });
const blankConcept = (currency) => ({ kind: "flete_internacional", amount: "", currency });

/**
 * Bloque «Impuestos y costo real» de una orden: letra del comprobante, si el IVA da crédito fiscal, percepciones,
 * retenciones y flete, y (si es importación) los costos de importación con su tipo de cambio y cómo se reparten.
 * onSaveDoc(doc) guarda; onLine(item, changes) cambia impuestos de un renglón (impuesto interno, peso).
 */
export function OrderTaxesPanel({ order, items, ready = true, onSaveDoc, onLine }) {
  const [doc, setDoc] = useState(() => normalizeDocTaxes(order.taxes || {}));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { setDoc(normalizeDocTaxes(order.taxes || {})); }, [order.id, order.taxes]);
  const summary = useMemo(() => costSummary(items, doc, { currency: order.currency }), [items, doc, order.currency]);
  const dirty = JSON.stringify(normalizeDocTaxes(doc)) !== JSON.stringify(normalizeDocTaxes(order.taxes || {}));
  const imp = doc.importacion;
  const setImp = (changes) => setDoc((current) => ({ ...current, importacion: { ...current.importacion, ...changes } }));
  const setExtra = (index, changes) => setDoc((current) => ({ ...current, extras: current.extras.map((row, at) => (at === index ? { ...row, ...changes } : row)) }));
  const setConcept = (index, changes) => setImp({ conceptos: imp.conceptos.map((row, at) => (at === index ? { ...row, ...changes } : row)) });
  const save = async () => {
    setBusy(true); setNote("");
    try { const result = await onSaveDoc?.(normalizeDocTaxes(doc)); setNote(result?.missing ? "No se guardó: falta aplicar en la base la migración de impuestos (20261207). La cuenta de arriba vale igual." : "Impuestos guardados."); }
    catch (failure) { setNote(`No se pudo guardar: ${failure.message || failure}`); }
    setBusy(false);
  };
  const showImport = imp.activo || looksImported(order, doc);
  return (
    <details className="purchase-envio cost-taxes" open={Boolean(order.taxes) || summary.imported}>
      <summary>Impuestos y costo real <span className="muted small">· costo real {fmt(summary.totals.costoReal, summary.currency)} · crédito fiscal {fmt(summary.totals.creditoFiscal, summary.currency)}</span></summary>
      {!ready && <p className="muted small">Falta aplicar en la base la migración de impuestos: la cuenta se ve, pero todavía no se guarda.</p>}
      <div className="purchase-form">
        <label>Comprobante del proveedor<select value={doc.letra || ""} onChange={(event) => setDoc((current) => ({ ...current, letra: event.target.value, credito_fiscal: !/^[BC]$/.test(event.target.value) }))}>
          <option value="">Sin dato</option><option value="A">Factura A</option><option value="M">Factura M</option><option value="B">Factura B</option><option value="C">Factura C</option><option value="E">Factura E (exterior)</option>
        </select></label>
        <label className="purchase-paid cost-check"><input type="checkbox" checked={doc.credito_fiscal} onChange={(event) => setDoc((current) => ({ ...current, credito_fiscal: event.target.checked }))} /> El IVA es crédito fiscal (se recupera)</label>
      </div>
      <p className="small cost-sub"><b>Percepciones, retenciones y cargos</b> <span className="muted">del comprobante, en {order.currency === "ARS" ? "pesos" : "dólares"}</span></p>
      {doc.extras.map((row, index) => (
        <div key={index} className="cost-row">
          <select value={row.kind} onChange={(event) => setExtra(index, { kind: event.target.value })} aria-label="Tipo">{Object.entries(DOC_TAX_KINDS).map(([id, kind]) => <option key={id} value={id}>{kind.label}</option>)}</select>
          <input className="purchase-num" inputMode="decimal" value={row.amount ?? ""} onChange={(event) => setExtra(index, { amount: event.target.value })} placeholder="Importe" aria-label="Importe" />
          <span className="muted small">{DOC_TAX_KINDS[row.kind]?.effect === "credito" ? "crédito" : DOC_TAX_KINDS[row.kind]?.effect === "costo" ? "costo" : "no es costo"}</span>
          <button type="button" className="ghost" aria-label="Sacar" onClick={() => setDoc((current) => ({ ...current, extras: current.extras.filter((_, at) => at !== index) }))}><Trash2 size={14} /></button>
        </div>
      ))}
      <p><button type="button" className="ghost small" onClick={() => setDoc((current) => ({ ...current, extras: [...current.extras, blankExtra()] }))}><Plus size={14} /> Sumar percepción, retención o cargo</button></p>
      {showImport && (
        <div className="cost-import">
          <label className="purchase-paid cost-check"><input type="checkbox" checked={imp.activo} onChange={(event) => setImp({ activo: event.target.checked })} /> <b>Es importación</b> <span className="muted small">(el costo c/u de los productos es el FOB)</span></label>
          {imp.activo && <>
            <div className="purchase-form">
              <label>Tipo de cambio (pesos por dólar)<input inputMode="decimal" value={imp.tc ?? ""} onChange={(event) => setImp({ tc: event.target.value })} placeholder="El del despacho" /></label>
              <label>Repartir los gastos por<select value={imp.prorrateo} onChange={(event) => setImp({ prorrateo: event.target.value })}><option value="valor">Valor (FOB)</option><option value="peso">Peso</option></select></label>
            </div>
            <p className="muted small">FOB = productos de la orden: <b>{fmt(summary.totals.neto, summary.currency)}</b>. Los gastos en otra moneda se pasan con el tipo de cambio.</p>
            {imp.conceptos.map((row, index) => (
              <div key={index} className="cost-row">
                <select value={row.kind} onChange={(event) => setConcept(index, { kind: event.target.value })} aria-label="Concepto">{Object.entries(IMPORT_KINDS).map(([id, kind]) => <option key={id} value={id}>{kind.label}</option>)}</select>
                <input className="purchase-num" inputMode="decimal" value={row.amount ?? ""} onChange={(event) => setConcept(index, { amount: event.target.value })} placeholder="Importe" aria-label="Importe" />
                <select value={row.currency || order.currency || "USD"} onChange={(event) => setConcept(index, { currency: event.target.value })} aria-label="Moneda"><option value="USD">USD</option><option value="ARS">Pesos</option></select>
                <span className="muted small">{IMPORT_KINDS[row.kind]?.effect === "credito" ? "crédito" : "costo"}</span>
                <button type="button" className="ghost" aria-label="Sacar" onClick={() => setImp({ conceptos: imp.conceptos.filter((_, at) => at !== index) })}><Trash2 size={14} /></button>
              </div>
            ))}
            <p><button type="button" className="ghost small" onClick={() => setImp({ conceptos: [...imp.conceptos, blankConcept(order.currency)] })}><Plus size={14} /> Sumar gasto de importación</button></p>
          </>}
        </div>
      )}
      <p className="small cost-sub"><b>Por producto</b> <span className="muted">(impuesto interno y peso se guardan al salir del campo)</span></p>
      <div className="table-scroll"><table className="billing-table cost-lines">
        <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Neto c/u</th><th scope="col" className="num">Imp. interno c/u</th>{summary.imported && imp.prorrateo === "peso" && <th scope="col" className="num">Kg c/u</th>}<th scope="col" className="num">Costo real c/u</th><th scope="col" className="num">Crédito c/u</th></tr></thead>
        <tbody>{summary.lines.map((line, index) => {
          const item = items[index] || {};
          return (
            <tr key={line.id || index}>
              <td data-label="Producto">{line.name || line.sku}<br /><span className="muted small">IVA {IVA_RATES.find(([id]) => id === line.iva)?.[1] || line.iva}</span></td>
              <td data-label="Neto c/u" className="num">{line.hasCost ? fmt(line.neto, summary.currency) : "—"}</td>
              <td data-label="Imp. interno c/u" className="num"><input className="purchase-num" inputMode="decimal" defaultValue={item.taxes?.imp_interno ?? ""} placeholder="—" onBlur={(event) => String(event.target.value) !== String(item.taxes?.imp_interno ?? "") && onLine?.(item, { imp_interno: event.target.value })} aria-label={`Impuesto interno de ${line.name}`} /></td>
              {summary.imported && imp.prorrateo === "peso" && <td data-label="Kg c/u" className="num"><input className="purchase-num" inputMode="decimal" defaultValue={item.taxes?.peso_kg ?? ""} placeholder="auto" onBlur={(event) => String(event.target.value) !== String(item.taxes?.peso_kg ?? "") && onLine?.(item, { peso_kg: event.target.value })} aria-label={`Kilos de ${line.name}`} /></td>}
              <td data-label="Costo real c/u" className="num"><b>{line.hasCost ? fmt(line.costoRealUnit, summary.currency) : "—"}</b></td>
              <td data-label="Crédito c/u" className="num">{line.hasCost ? fmt(line.creditoUnit, summary.currency) : "—"}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <CostSummaryBox summary={summary} />
      <p className="muted small">Al recibir la mercadería, el costo del producto pasa a ser el <b>costo real</b> (sin el IVA ni las percepciones que se recuperan). Criterio a confirmar con el contador.</p>
      <div className="purchase-actions"><button type="button" className="primary" disabled={!dirty || busy || !ready} onClick={save}>{busy ? "Guardando…" : dirty ? "Guardar impuestos" : "Sin cambios"}</button></div>
      {note && <p className="muted small" role="status">{note}</p>}
    </details>
  );
}

