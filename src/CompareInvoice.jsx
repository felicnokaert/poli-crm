// Compras → dentro de una orden: «Comparar con la factura del proveedor» (30/11). Se sube la factura (PDF o foto),
// la IA la lee y se compara renglón por renglón con la orden: coincide, cantidad o precio distinto, facturado sin
// estar pedido o pedido y no facturado. Por renglón: vincular el código del proveedor a nuestro SKU, compensar
// (pasar la orden a lo facturado), sumar lo facturado a la orden o sacar lo que no vino. Al final, «Confirmar»
// guarda el número de factura y deja en el historial qué coincidió y qué no. No suma stock ni costos: eso sigue
// siendo «Recibir mercadería».
import { useEffect, useMemo, useState } from "react";
import { FileUp, X } from "lucide-react";
import { readSupplierFile } from "./ReadSupplierDoc.jsx";
import { addItem, confirmInvoice, linkSupplierCode, listSupplierCodes, removeItem, saveCostTaxes, supplierHistory, updateItem } from "./purchase-store.js";
import { CostSummaryBox } from "./CostTaxes.jsx";
import { costSummary, docTaxesFromReading, hasTaxInfo, normalizeLineTaxes } from "./cost-taxes.mjs";
import { codesToLearn, compareInvoice, differenceSummary, suggestFromHistory, supplierKey } from "./purchase-match.mjs";

const num = (value) => (value == null || value === "" ? "—" : Number(value).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
const KIND = {
  ok: ["Coincide", "is-ok"],
  revisar: ["Coincide por el nombre: confirmá", "is-bajo"],
  distinto: ["No coincide", "is-sin-stock"],
  "no-pedido": ["Facturado sin estar en la orden", "is-sin-stock"],
  falta: ["Pedido y no facturado", "is-bajo"],
};
const BY = { codigo: "código vinculado", sku: "mismo SKU", nombre: "nombre parecido" };

// costsVisible (03/12): sin permiso de costos no se muestran costos ni totales (ni los de la orden ni los de la factura)
// y no se compara el precio. Cantidades, productos y faltantes se comparan igual.
export default function CompareInvoice({ supabase, costsVisible = false, order, items, onItems, onOrder, onInvoiceEvent = null, onClose }) {
  const [state, setState] = useState({ busy: "", error: "", reading: null, file: "" });
  const [codes, setCodes] = useState([]);
  const [note, setNote] = useState("");
  const key = supplierKey(order.supplier || state.reading?.supplier || "");
  useEffect(() => { listSupplierCodes(supabase, key).then(setCodes).catch(() => setCodes([])); }, [supabase, key]);
  // 05/12: lo que ya le compramos a este proveedor, para sugerir el SKU de un código sin vincular.
  const [history, setHistory] = useState([]);
  useEffect(() => { supplierHistory(supabase, key, supplierKey).then(setHistory).catch(() => setHistory([])); }, [supabase, key]);
  const result = useMemo(() => (state.reading ? compareInvoice(order, items, state.reading, codes) : null), [order, items, state.reading, codes]);
  const read = async (file) => {
    if (!file) return;
    setState({ busy: "Leyendo la factura con IA… (puede tardar medio minuto)", error: "", reading: null, file: file.name });
    try { const body = await readSupplierFile(file); setState({ busy: "", error: "", reading: body.reading, file: body.file }); }
    catch (failure) { setState((current) => ({ ...current, busy: "", error: failure.message || String(failure) })); }
  };
  const act = async (label, fn) => {
    setNote("");
    try { await fn(); setNote(label); } catch (failure) { setNote(`No se pudo: ${failure.message || failure}`); }
  };
  const link = (line, item) => act(`Vinculado: el código ${line.sku} de este proveedor es ${item.sku}. La próxima factura lo empareja sola.`, async () => {
    await linkSupplierCode(supabase, { supplierKey: key, supplier: order.supplier || state.reading?.supplier, code: line.sku, sku: item.sku, name: item.name });
    setCodes(await listSupplierCodes(supabase, key));
  });
  const compensate = (row) => act("Orden pasada a lo facturado.", async () => {
    const change = {};
    if (row.issues.includes("cantidad")) change.quantity = row.line.quantity;
    if (row.issues.includes("precio")) change.unit_cost = row.line.unit_cost;
    const saved = await updateItem(supabase, row.item.id, change);
    onItems(items.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)));
  });
  const addLine = (row) => act("Sumado a la orden.", async () => {
    const saved = await addItem(supabase, order.id, { sku: "", name: [row.line.sku ? `[${row.line.sku}]` : "", row.line.name].filter(Boolean).join(" "), unit: row.line.unit, quantity: row.line.quantity || 1, unit_cost: row.line.unit_cost });
    onItems([...items, saved]);
  });
  const dropItem = (row) => act("Sacado de la orden.", async () => {
    if (Number(row.item.received_qty) > 0) throw new Error("ya tiene mercadería recibida");
    await removeItem(supabase, row.item.id);
    onItems(items.filter((item) => item.id !== row.item.id));
  });
  // 05/12: al confirmar también se aprende: los renglones emparejados por nombre que traen código del proveedor quedan
  // vinculados, así la próxima factura de este proveedor los empareja sola.
  const confirm = async () => {
    setNote("");
    try {
      const differences = differenceSummary(result);
      onOrder(await confirmInvoice(supabase, order, state.reading, { matches: result.matches, differences }));
      onInvoiceEvent?.({ order_id: order.id, kind: "factura", detail: { numero: state.reading?.number || "", coincide: Boolean(result.matches), diferencias: differences }, at: new Date().toISOString() });
      let learned = 0;
      for (const row of codesToLearn(result)) {
        try { await linkSupplierCode(supabase, { supplierKey: key, supplier: order.supplier || state.reading?.supplier, code: row.code, sku: row.sku, name: row.name }); learned += 1; } catch { /* vincular es un extra */ }
      }
      if (learned) setCodes(await listSupplierCodes(supabase, key));
      setNote(`Factura confirmada y anotada en el historial.${learned ? ` Aprendí ${learned} código${learned === 1 ? "" : "s"} de este proveedor: la próxima factura los empareja sola.` : ""}${result.matches ? "" : " Las diferencias quedan como aviso en «Revisar factura» hasta que las des por resueltas."}`);
    } catch (failure) { setNote(`No se pudo: ${failure.message || failure}`); }
  };
  const missing = result ? result.rows.filter((row) => row.kind === "falta") : [];
  // 07/12: impuestos de la factura (IVA por renglón, percepciones, flete, importación) → costo real vs crédito fiscal.
  const invoiceDoc = useMemo(() => (state.reading ? docTaxesFromReading(state.reading) : null), [state.reading]);
  const invoiceSummary = useMemo(() => (state.reading && costsVisible ? costSummary((state.reading.items || []).map((line, index) => ({ ...line, id: String(index) })), invoiceDoc, { currency: state.reading.currency }) : null), [state.reading, invoiceDoc, costsVisible]);
  const invoiceHasTaxes = Boolean(state.reading && hasTaxInfo(state.reading.items || [], invoiceDoc));
  const useInvoiceTaxes = () => act("Impuestos de la factura cargados en la orden: el costo real ya los tiene en cuenta.", async () => {
    const byItem = new Map(result.rows.filter((row) => row.item && row.line).map((row) => [row.item.id, normalizeLineTaxes(row.line.taxes || {})]));
    const next = items.map((item) => (byItem.has(item.id) && Object.keys(byItem.get(item.id)).length ? { ...item, taxes: { ...normalizeLineTaxes(item.taxes || {}), ...byItem.get(item.id) } } : item));
    const saved = await saveCostTaxes(supabase, order, next, invoiceDoc);
    if (saved.missing) throw new Error("falta aplicar en la base la migración de impuestos (20261207)");
    onItems(next);
    onOrder({ ...order, taxes: invoiceDoc });
  });
  return (
    <div className="panel purchase-read" role="region" aria-label="Comparar con la factura del proveedor">
      <div className="purchase-head">
        <div><h4>Comparar con la factura del proveedor</h4><p className="muted small">Subí la factura (PDF o foto). La IA la lee y la compara con esta orden renglón por renglón. Nada cambia hasta que toques un botón.</p></div>
        <button type="button" className="secondary" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
      </div>
      <label className="secondary purchase-read-file"><FileUp size={16} /> Elegir factura<input type="file" accept="application/pdf,image/*" hidden disabled={Boolean(state.busy)} onChange={(event) => { read(event.target.files?.[0]); event.target.value = ""; }} /></label>
      {state.busy && <p className="muted">{state.busy}</p>}
      {state.error && <p className="form-notice">{state.error}</p>}
      {result && !state.busy && (
        <>
          <p className="small"><strong>Factura {state.reading.number || "sin número"}</strong> · {state.reading.supplier || "sin proveedor"} · {state.reading.currency}{state.reading.date ? ` · ${state.reading.date.split("-").reverse().join("/")}` : ""}</p>
          <p className={result.matches ? "purchasing-chip is-ok" : "purchasing-chip is-sin-stock"}>{result.matches ? "Todo coincide con la orden" : `${result.rows.filter((row) => row.kind !== "ok").length} renglón(es) para revisar`}</p>
          {result.warnings.map((text) => <p key={text} className="form-notice">{text}</p>)}
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th scope="col">Estado</th><th scope="col">En la orden</th><th scope="col">En la factura</th><th scope="col" className="num">Cant. OC / FC</th>{costsVisible && <th scope="col" className="num">Costo OC / FC</th>}<th scope="col"><span className="visually-hidden">Elegir</span></th></tr></thead>
            <tbody>{result.rows.map((row, index) => (
              <tr key={index}>
                <td data-label="Estado"><span className={`purchasing-chip ${KIND[row.kind][1]}`}>{KIND[row.kind][0]}</span>{row.by ? <><br /><span className="muted small">{BY[row.by]}</span></> : null}</td>
                <td data-label="En la orden">{row.item ? <>{row.item.name}{row.item.sku ? <><br /><span className="muted small">{row.item.sku}</span></> : null}</> : <span className="muted">—</span>}</td>
                <td data-label="En la factura">{row.line ? <>{row.line.name}{row.line.sku ? <><br /><span className="muted small">{row.line.sku}</span></> : null}</> : <span className="muted">—</span>}</td>
                <td data-label="Cant. OC / FC" className={`num${row.issues.includes("cantidad") ? " quote-warn" : ""}`}>{num(row.item?.quantity)} / {num(row.line?.quantity)}</td>
                {costsVisible && <td data-label="Costo OC / FC" className={`num${row.issues.includes("precio") ? " quote-warn" : ""}`}>{num(row.item?.unit_cost)} / {num(row.line?.unit_cost)}</td>}
                <td className="small">
                  {row.line?.sku && row.item?.sku && row.by === "nombre" && <button type="button" className="ghost small" onClick={() => link(row.line, row.item)}>Sí, es el mismo: vincular código</button>}
                  {row.kind === "distinto" && <button type="button" className="ghost small" onClick={() => compensate(row)}>Compensar: pasar la orden a lo facturado</button>}
                  {row.kind === "no-pedido" && (() => {
                    const hint = suggestFromHistory(row.line, history);
                    const target = hint && missing.find((m) => m.item.sku === hint.sku);
                    return hint ? <span className="muted small purchase-hint">Compras anteriores: parece <b>{hint.sku}</b>{hint.name ? ` (${hint.name})` : ""}.{target && row.line.sku ? <> <button type="button" className="ghost small" onClick={() => link(row.line, target.item)}>Es ese: vincular</button></> : null}<br /></span> : null;
                  })()}
                  {row.kind === "no-pedido" && <>
                    {row.line.sku && missing.some((m) => m.item.sku) && <select defaultValue="" aria-label="Es el mismo que" onChange={(event) => { const target = missing.find((m) => m.item.id === event.target.value); if (target) link(row.line, target.item); }}><option value="">Es el mismo que…</option>{missing.filter((m) => m.item.sku).map((m) => <option key={m.item.id} value={m.item.id}>{m.item.sku} · {m.item.name}</option>)}</select>}
                    <button type="button" className="ghost small" onClick={() => addLine(row)}>Sumar a la orden</button>
                  </>}
                  {row.kind === "falta" && <button type="button" className="ghost small" onClick={() => dropItem(row)}>No viene: sacar de la orden</button>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="small">{costsVisible && <>Total de la orden: <b>{num(result.orderTotal)}</b> · total de la factura: <b>{num(result.invoiceTotal)}</b></>}{state.reading.notes ? <span className="muted"> · Nota de la IA: {state.reading.notes}</span> : null}</p>
          {invoiceSummary && <CostSummaryBox summary={invoiceSummary} title="Impuestos de la factura" />}
          {costsVisible && invoiceHasTaxes && <p><button type="button" className="secondary" onClick={useInvoiceTaxes}>Usar los impuestos de la factura en la orden</button></p>}
          <p><button type="button" className="primary" onClick={confirm}>{result.matches ? "Confirmar factura (coincide)" : "Confirmar factura con estas diferencias"}</button></p>
        </>
      )}
      {note && <p className="muted small" role="status">{note}</p>}
    </div>
  );
}
