// Compras → «Leer documento del proveedor»: se sube el PDF o una foto del presupuesto (con sus condiciones), factura
// o remito de un proveedor (30/11: la orden de compra la emitimos nosotros), la IA lo lee en el servidor y queda una orden de compra en BORRADOR para revisar.
import { useMemo, useState } from "react";
import { FileUp, X } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { addItem, createOrder, linkSupplierCode, listSupplierCodes, saveCostTaxes, supplierHistory } from "./purchase-store.js";
import { CostSummaryBox, IvaSelect } from "./CostTaxes.jsx";
import { costSummary, docTaxesFromReading, hasTaxInfo, ivaLabel, normalizeLineTaxes } from "./cost-taxes.mjs";
import { codeMapFor, suggestFromHistory, supplierKey } from "./purchase-match.mjs";
import { normCode } from "./quote-stock.mjs";
import { KIND_LABEL, draftFromReading, matchItems } from "./purchase-reading.mjs";

const MAX_BYTES = 3 * 1024 * 1024;

export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Fotos: se achican a 2000 px JPEG (una foto de celular pesa 4-8 MB). */
export async function shrinkImage(file) {
  if (!/^image\//.test(file.type) || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

/** Lee un PDF o foto de un documento del proveedor con la IA (servidor). Devuelve { reading, file }. */
export async function readSupplierFile(file) {
  const ready = await shrinkImage(file);
  if (ready.size > MAX_BYTES) throw new Error("El archivo pesa más de 3 MB: sacale una foto o achicá el PDF.");
  const response = await adminFetch({ action: "purchase-read", file: await toBase64(ready), mime: ready.type || "application/pdf", name: file.name });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) throw new Error(body.error || `El servidor respondió ${response.status}.`);
  return { reading: body.reading, file: file.name };
}

export async function catalogFor(supabase, items, codeMap = new Map()) {
  const codes = [...new Set(items.map((item) => item.sku).filter(Boolean).flatMap((sku) => [sku, sku.toUpperCase(), codeMap.get(normCode(sku))]).filter(Boolean))];
  if (!codes.length) return [];
  const { data } = await supabase.from("catalog_variants").select("sku,name,unit").in("sku", codes.slice(0, 300));
  return data || [];
}

// costsVisible (03/12): sin permiso de costos no se muestran costo unitario ni total del documento. La orden se arma
// igual con esos costos (la base los guarda aparte, donde solo los ven administradores, Gerencia y Jefe de depósito).
export default function ReadSupplierDoc({ supabase, costsVisible = false, onCreated, onClose }) {
  const [state, setState] = useState({ busy: "", error: "", reading: null, items: [], picked: new Set(), file: "" });
  const read = async (file) => {
    if (!file) return;
    setState({ busy: "Leyendo el documento con IA… (puede tardar medio minuto)", error: "", reading: null, items: [], picked: new Set(), file: file.name });
    try {
      const body = await readSupplierFile(file);
      const codeMap = codeMapFor(await listSupplierCodes(supabase, supplierKey(body.reading.supplier)), body.reading.supplier);
      const matched = matchItems(body.reading.items, await catalogFor(supabase, body.reading.items, codeMap), codeMap);
      // 05/12: sin vínculo, se sugiere el SKU por lo que ya le compramos a este proveedor (la persona lo confirma).
      const history = matched.some((item) => !item.match) ? await supplierHistory(supabase, supplierKey(body.reading.supplier), supplierKey) : [];
      const items = matched.map((item) => (item.match ? item : { ...item, suggestion: suggestFromHistory(item, history) }));
      setState((current) => ({ ...current, busy: "", reading: body.reading, items, picked: new Set(items.map((_, index) => index)) }));
    } catch (failure) { setState((current) => ({ ...current, busy: "", error: failure.message || String(failure) })); }
  };
  const create = async () => {
    const chosen = state.items.filter((_, index) => state.picked.has(index));
    // 05/12: lo que la persona confirmó del historial queda vinculado (código del proveedor → SKU) para la próxima.
    const key = supplierKey(state.reading?.supplier || "");
    for (const item of chosen.filter((row) => row.match?.by === "historial" && row.sku)) {
      try { await linkSupplierCode(supabase, { supplierKey: key, supplier: state.reading?.supplier, code: item.sku, sku: item.match.sku, name: item.match.name }); } catch { /* vincular es un extra */ }
    }
    const { order, rows, docTaxes } = draftFromReading(state.reading, chosen, { file: state.file });
    setState((current) => ({ ...current, busy: "Creando la orden…", error: "" }));
    try {
      const saved = await createOrder(supabase, order);
      const items = [];
      for (const row of rows) items.push({ ...(await addItem(supabase, saved.id, row)), taxes: row.taxes || {} });
      // 07/12: impuestos leídos (IVA por renglón, percepciones, flete, importación) → costo real. Solo quien ve costos
      // (la base no deja escribirlos a los demás); si falla o falta la migración, la orden queda igual.
      let withTaxes = saved;
      if (costsVisible && hasTaxInfo(items, docTaxes)) {
        try { const result = await saveCostTaxes(supabase, saved, items, docTaxes); if (!result.missing) withTaxes = { ...saved, taxes: docTaxes }; } catch { /* los impuestos son un extra */ }
      }
      onCreated?.(withTaxes, items);
    } catch (failure) { setState((current) => ({ ...current, busy: "", error: `No se pudo crear: ${failure.message || failure}` })); }
  };
  const applySuggestion = (index) => setState((current) => ({ ...current, items: current.items.map((item, at) => (at === index && item.suggestion ? { ...item, match: { sku: item.suggestion.sku, name: item.suggestion.name || item.name, unit: "", by: "historial" } } : item)) }));
  const setLineIva = (index, iva) => setState((current) => ({ ...current, items: current.items.map((item, at) => (at === index ? { ...item, taxes: normalizeLineTaxes({ ...(item.taxes || {}), iva }) } : item)) }));
  const toggle = (index) => setState((current) => { const picked = new Set(current.picked); if (picked.has(index)) picked.delete(index); else picked.add(index); return { ...current, picked }; });
  const { reading } = state;
  // 07/12: costo real vs crédito fiscal de lo elegido, con los impuestos que leyó la IA.
  const summary = useMemo(() => (reading && costsVisible ? costSummary(state.items.filter((_, index) => state.picked.has(index)).map((item, index) => ({ ...item, id: String(index) })), docTaxesFromReading(reading), { currency: reading.currency }) : null), [reading, state.items, state.picked, costsVisible]);
  const unmatched = state.items.filter((item) => !item.match).length;
  return (
    <div className="panel purchase-read" role="region" aria-label="Leer documento del proveedor">
      <div className="purchase-head">
        <div><h3>Leer documento del proveedor</h3><p className="muted small">Subí el PDF o una foto del <strong>presupuesto</strong> del proveedor (con sus condiciones), su factura o su remito. La IA lo lee y arma <strong>nuestra</strong> orden de compra en <strong>borrador</strong> para revisar: no se suma stock ni costo hasta que la recibas.</p></div>
        <button type="button" className="secondary" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
      </div>
      <label className="secondary purchase-read-file"><FileUp size={16} /> Elegir PDF o foto<input type="file" accept="application/pdf,image/*" hidden disabled={Boolean(state.busy)} onChange={(event) => { read(event.target.files?.[0]); event.target.value = ""; }} /></label>
      {state.busy && <p className="muted">{state.busy}</p>}
      {state.error && <p className="form-notice">{state.error}</p>}
      {reading && !state.busy && (
        <>
          <p className="small"><strong>{KIND_LABEL[reading.kind] || "Documento"}{reading.number ? ` ${reading.number}` : ""}</strong> · {reading.supplier || "sin proveedor"}{reading.cuit ? ` · CUIT ${reading.cuit}` : ""}{reading.date ? ` · ${reading.date.split("-").reverse().join("/")}` : ""} · {reading.currency}{costsVisible && reading.total != null ? ` · total ${reading.total.toLocaleString("es-AR")}` : ""}</p>
          {reading.terms && <p className="small"><strong>Condiciones del proveedor:</strong> {reading.terms}</p>}
          {reading.notes && <p className="muted small">Nota de la IA: {reading.notes}</p>}
          {state.items.length === 0 ? <p className="muted">No encontró productos en el documento.</p> : (
            <div className="table-scroll"><table className="billing-table">
              <thead><tr><th scope="col"><span className="visually-hidden">Elegir</span></th><th scope="col">Producto</th><th scope="col" className="num">Cantidad</th>{costsVisible && <th scope="col" className="num">Costo unit.</th>}{costsVisible && <th scope="col">IVA</th>}<th scope="col">Catálogo</th></tr></thead>
              <tbody>{state.items.map((item, index) => (
                <tr key={index}>
                  <td><input type="checkbox" checked={state.picked.has(index)} onChange={() => toggle(index)} aria-label={`Incluir ${item.name}`} /></td>
                  <td data-label="Producto">{item.sku ? <strong>{item.sku} </strong> : null}{item.name}</td>
                  <td data-label="Cantidad" className="num">{item.quantity ?? "—"} {item.unit}</td>
                  {costsVisible && <td data-label="Costo unit." className="num">{item.unit_cost ?? "—"}{item.taxes?.imp_interno ? <><br /><span className="muted small">+ imp. interno {item.taxes.imp_interno}</span></> : null}</td>}
                  {costsVisible && <td data-label="IVA"><IvaSelect value={item.taxes?.iva || ""} label={`IVA de ${item.name}`} onChange={(iva) => setLineIva(index, iva)} />{!item.taxes?.iva ? <><br /><span className="muted small">no lo dice: {ivaLabel("")}</span></> : null}</td>}
                  <td data-label="Catálogo" className="small">{item.match ? <span className="purchasing-chip is-ok">{item.match.sku}{item.match.by === "codigo" ? " · código vinculado" : item.match.by === "historial" ? " · de compras anteriores" : ""}</span> : item.suggestion ? <><span className="purchasing-chip is-bajo">¿Es {item.suggestion.sku}?</span> <span className="muted">(ya se lo compramos a este proveedor)</span> <button type="button" className="ghost small" onClick={() => applySuggestion(index)}>Usar</button></> : <span className="purchasing-chip is-bajo">Sin SKU: elegilo después</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {summary && state.picked.size > 0 && <CostSummaryBox summary={summary} title="Impuestos que leyó la IA (revisalos)" />}
          {unmatched > 0 && <p className="muted small">{unmatched} renglón{unmatched === 1 ? "" : "es"} sin SKU del catálogo: entran con el código del proveedor en el nombre y sin SKU, así no se guarda un costo con un código ajeno. Podés borrarlos y agregarlos buscando el producto.</p>}
          <p><button type="button" className="primary" disabled={!state.picked.size && state.items.length > 0} onClick={create}>Crear orden en borrador ({state.picked.size} producto{state.picked.size === 1 ? "" : "s"})</button></p>
        </>
      )}
    </div>
  );
}
