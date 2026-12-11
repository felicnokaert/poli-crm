// Compras → «Subir comprobante de compra» (06/12, Felipe): foto o archivo de NUESTROS comprobantes de compra (facturas,
// tickets, remitos). La IA lee qué es y propone; nada se guarda sin «Confirmar»:
//   · mercadería con orden abierta → se compara con lo que FALTA recibir (coincide / llegó parcial / falta / sobra) y,
//     al confirmar, se recibe por el MISMO camino que «Recibir mercadería» (stock de conteo y costo real);
//   · mercadería sin orden → arma la orden con lo facturado y la recibe (o la deja en borrador si todavía no llegó);
//   · gasto o servicio (nafta, ropa, luz…) → crea el gasto en Administración → Gastos, con impuestos y caja.
// Cada comprobante queda adjunto (purchase_documents + bucket «compras»; el del gasto, en su bucket de siempre) y hay
// freno anti duplicado (mismo archivo o mismo proveedor + número). Nunca escribe en Contabilium.
import { useEffect, useMemo, useState } from "react";
import { Camera, CheckCircle2, X } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { readSupplierFile, catalogFor, shrinkImage } from "./ReadSupplierDoc.jsx";
import { matchItems, draftFromReading, KIND_LABEL } from "./purchase-reading.mjs";
import { addItem, confirmInvoice, createOrder, linkSupplierCode, listSupplierCodes, loadLatestCounts, receive, saveCostTaxes } from "./purchase-store.js";
import { codeMapFor, codesToLearn, differenceSummary, supplierKey } from "./purchase-match.mjs";
import { COUNT_DEPOTS, depotLabel } from "./purchase-orders.mjs";
import { docTaxesFromReading, gastoImpuestos, gastoTaxes, hasTaxInfo } from "./cost-taxes.mjs";
import { EMPRESAS, MEDIOS_PAGO, gastoRow, parseAmount } from "./gastos.mjs";
import { insertGasto, listCajas, listCategorias, uploadComprobante } from "./gastos-data.js";
import { listSupplierProfiles, saveSupplierProfile } from "./supplier-store.js";
import { loadDollarRate } from "./profit-data.js";
import { normCode } from "./quote-stock.mjs";
import { searchVariants } from "./quote-catalog.js";
import FileDrop from "./FileDrop.jsx";
import { CLASES, RUBROS, categoriaFor, classifyVoucher, findDuplicate, gastoFormFromReading, knownSupplier, openOrdersFor, receiptComparison, receptionsFrom, rubroLabel } from "./purchase-voucher.mjs";
import { duplicateSources, saveDocument, sha256File, uploadPurchaseFile } from "./purchase-voucher-data.js";

const qty = (value) => (value == null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(Number(value) || 0));
const money = (value, currency) => (value == null ? "—" : `${currency === "USD" ? "USD" : "$"} ${(Number(value) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const dmy = (day) => String(day || "").slice(0, 10).split("-").reverse().join("/");
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const STATE = { coincide: ["Coincide", "is-ok"], parcial: ["Llegó parcial", "is-bajo"], falta: ["Falta", "is-bajo"], sobra: ["Sobra", "is-sin-stock"] };

/** Lectura completa de un archivo: IA + catálogo + órdenes abiertas + duplicados + clasificación. */
async function analyze(supabase, file, { orders, items, profiles, rate = 0 }) {
  const sha = await sha256File(file);
  const { reading } = await readSupplierFile(file);
  const codes = await listSupplierCodes(supabase, supplierKey(reading.supplier || ""));
  const codeMap = codeMapFor(codes, reading.supplier);
  const lines = matchItems(reading.items || [], await catalogFor(supabase, reading.items || [], codeMap), codeMap);
  const candidates = openOrdersFor(reading, orders, items, codes, { fallbackRate: rate });
  const known = knownSupplier(reading, { orders, profiles });
  const sources = await duplicateSources(supabase, { sha, number: reading.number });
  const duplicate = findDuplicate({ sha, reading }, { docs: sources.docs, orders, gastos: sources.gastos });
  const guess = classifyVoucher(reading, { catalogHits: lines.filter((line) => line.match).length, openOrders: candidates.length, knownSupplier: Boolean(known) });
  return { sha, reading, codes, lines, candidates, known, duplicate, guess, docsReady: sources.docsReady };
}

export default function PurchaseVoucher({ supabase, who = "", data, onClose }) {
  const [state, setState, reload] = data;
  const [cards, setCards] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [extras, setExtras] = useState({ categorias: null, cajas: [], rate: 0, email: "" });
  useEffect(() => {
    let alive = true;
    (async () => {
      const [prof, categorias, cajas, rate, session] = await Promise.all([
        listSupplierProfiles(supabase).catch(() => ({ rows: [] })), listCategorias(supabase).catch(() => null), listCajas(supabase).catch(() => []),
        loadDollarRate().catch(() => 0), supabase.auth?.getSession ? supabase.auth.getSession().then((result) => result?.data?.session).catch(() => null) : null,
      ]);
      if (alive) { setProfiles(prof.rows || []); setExtras({ categorias, cajas, rate: Number(rate) || 0, email: String(session?.user?.email || "").toLowerCase() }); }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const patch = (id, change) => setCards((current) => current.map((card) => (card.id === id ? { ...card, ...(typeof change === "function" ? change(card) : change) } : card)));
  const pick = async (files) => {
    const list = [...(files || [])].slice(0, 10);
    if (!list.length) return;
    const fresh = list.map((file, index) => ({ id: `${Date.now()}-${index}`, file, name: file.name, status: "esperando" }));
    setCards((current) => [...fresh, ...current]);
    // De a uno: cada lectura es una llamada a la IA (medio minuto) y así no se pisan.
    for (const card of fresh) {
      patch(card.id, { status: "leyendo" });
      try { patch(card.id, { status: "listo", ...(await analyze(supabase, card.file, { orders: state.orders, items: state.items, profiles, rate: extras.rate })) }); }
      catch (failure) { patch(card.id, { status: "error", error: failure.message || String(failure) }); }
    }
  };
  const busy = cards.some((card) => card.status === "leyendo" || card.status === "esperando");
  return (
    <div className="panel purchase-read purchase-voucher" role="region" aria-label="Subir comprobante de compra">
      <div className="purchase-head">
        <div>
          <h3>Subir comprobante de compra</h3>
          <p className="muted small">Sacale una foto o subí el PDF de la factura, ticket o remito (podés elegir varios). La IA detecta qué es: <b>mercadería</b> (se compara con la orden de compra y suma stock), <b>gasto</b> (nafta, ropa, comida…) o <b>servicio</b> (luz, internet…). Nada se guarda hasta que toques «Confirmar». No se carga nada en Contabilium.</p>
        </div>
        <button type="button" className="secondary" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
      </div>
      <FileDrop onFiles={pick} disabled={busy} className="purchase-voucher-drop">
        <label className={`primary purchase-read-file purchase-voucher-pick${busy ? " is-busy" : ""}`}>
          <Camera size={18} /> {busy ? "Leyendo…" : "Sacar foto o elegir archivo"}
          <input type="file" accept="application/pdf,image/*" multiple hidden disabled={busy} onChange={(event) => { pick(event.target.files); event.target.value = ""; }} />
        </label>
        <span className="muted small recibos-soltar-tip">También podés arrastrar y soltar acá el PDF o la foto (o pegarla con Ctrl+V).</span>
      </FileDrop>
      {cards.map((card) => (
        <VoucherCard key={card.id} card={card} supabase={supabase} who={who} extras={extras} costsVisible={Boolean(state.costsVisible)}
          onPatch={(change) => patch(card.id, change)} onDismiss={() => setCards((current) => current.filter((row) => row.id !== card.id))}
          onOrders={(order, items) => setState((current) => ({ ...current, orders: [order, ...current.orders.filter((row) => row.id !== order.id)], items: [...current.items.filter((row) => row.order_id !== order.id), ...items] }))}
          onReload={reload} onProfile={(row) => setProfiles((current) => [row, ...current])} />
      ))}
    </div>
  );
}

function VoucherCard({ card, supabase, who, extras, costsVisible, onPatch, onDismiss, onOrders, onReload, onProfile }) {
  const { reading } = card;
  // Lo elegido por la persona; mientras no elija, manda lo que detectó la lectura.
  const [chosenClase, setClase] = useState("");
  const [chosenRubro, setRubro] = useState("");
  const [chosenOrder, setOrderId] = useState(null);
  const [ignoreDup, setIgnoreDup] = useState(false);
  const [note, setNote] = useState("");
  const [working, setWorking] = useState(false);
  const clase = chosenClase || card.guess?.clase || "";
  const rubro = chosenRubro || card.guess?.rubro || "otros";
  const orderId = chosenOrder ?? card.candidates?.[0]?.order.id ?? "";
  if (card.status === "esperando" || card.status === "leyendo") return <div className="purchase-voucher-card"><p className="muted small"><b>{card.name}</b> · {card.status === "leyendo" ? "Leyendo con IA… (puede tardar medio minuto)" : "En espera"}</p></div>;
  if (card.status === "error") return <div className="purchase-voucher-card"><p className="form-notice"><b>{card.name}</b>: {card.error}</p><button type="button" className="ghost small" onClick={onDismiss}>Quitar</button></div>;
  if (card.status === "hecho") return <div className="purchase-voucher-card is-done"><p className="small"><CheckCircle2 size={15} /> <b>{card.name}</b>: {card.done}</p><button type="button" className="ghost small" onClick={onDismiss}>Listo</button></div>;
  const blocked = card.duplicate && !ignoreDup;
  const run = async (fn) => {
    setWorking(true); setNote("");
    try { await fn(); } catch (failure) { setNote(`No se pudo: ${failure.message || failure}`); }
    setWorking(false);
  };
  const addSupplier = () => run(async () => {
    const row = await saveSupplierProfile(supabase, { name: reading.supplier, cuit: reading.cuit || "", rubro: clase === "mercaderia" ? "" : rubroLabel(rubro), origen: "comprobante", estado: "activo", supplier_key: supplierKey(reading.supplier) });
    onProfile(row); onPatch({ known: { name: row.name || reading.supplier, from: "ficha" } });
    setNote(`«${reading.supplier}» quedó en Compras → Proveedores.`);
  });
  return (
    <div className="purchase-voucher-card">
      <div className="purchase-head">
        <p className="small"><b>{KIND_LABEL[reading.kind] || "Comprobante"}{reading.letter ? ` ${reading.letter}` : ""}{reading.number ? ` ${reading.number}` : ""}</b> · {reading.supplier || "sin proveedor"}{reading.cuit ? ` · CUIT ${reading.cuit}` : ""}{reading.date ? ` · ${dmy(reading.date)}` : ""}{(costsVisible || clase !== "mercaderia") && reading.total != null ? ` · ${money(reading.total, reading.currency)}` : ""}<br /><span className="muted">{card.name}</span></p>
        <button type="button" className="ghost small" onClick={onDismiss} aria-label={`Quitar ${card.name}`}><X size={15} /></button>
      </div>
      {card.duplicate && (
        <div className="form-notice purchase-practice" role="alert">
          <span><b>Ya está cargado:</b> {card.duplicate.text}</span>
          {!ignoreDup && <button type="button" className="secondary" onClick={() => setIgnoreDup(true)}>Es otro: seguir igual</button>}
        </div>
      )}
      <div className="purchase-views" role="radiogroup" aria-label="¿Qué es?">
        {CLASES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={clase === id} className={`purchase-view${clase === id ? " selected" : ""}`} onClick={() => setClase(id)}>{label}</button>)}
      </div>
      <p className="muted small">Detectado: {card.guess.why} Si no es, elegí otra opción.</p>
      {reading.supplier && !card.known && (
        <p className="small">Proveedor nuevo: <b>{reading.supplier}</b>{reading.cuit ? ` (CUIT ${reading.cuit})` : ""}. <button type="button" className="ghost small" disabled={working} onClick={addSupplier}>Darlo de alta en Proveedores</button></p>
      )}
      {clase === "mercaderia"
        ? <Merchandise rate={extras.rate} card={card} supabase={supabase} who={who} costsVisible={costsVisible} orderId={orderId} setOrderId={setOrderId} blocked={blocked} working={working} run={run} onPatch={onPatch} onOrders={onOrders} onReload={onReload} />
        : <Expense card={card} supabase={supabase} extras={extras} clase={clase} rubro={rubro} setRubro={setRubro} blocked={blocked} working={working} run={run} onPatch={onPatch} />}
      {note && <p className="muted small" role="status">{note}</p>}
    </div>
  );
}

/** Adjunta el archivo y registra el comprobante. Devuelve un texto para el aviso final («adjunto» o por qué no). */
async function attach(supabase, card, { clase, rubro, orderId = null, gastoId = null, outcome, gastoPath = "" }) {
  try {
    const path = gastoPath || await uploadPurchaseFile(supabase, card.file, card.reading.date || arToday());
    const saved = await saveDocument(supabase, { sha: card.sha, reading: card.reading, clase, rubro, bucket: gastoPath ? "gastos" : path ? "compras" : "", path, orderId, gastoId, outcome, fileName: card.name });
    if (!saved) return gastoPath ? " El archivo quedó en el gasto." : " Ojo: el archivo no quedó adjunto (falta aplicar la migración 20261207_compras_comprobantes.sql).";
    return path ? " Comprobante adjunto." : " Ojo: el archivo no quedó adjunto (falta el lugar de archivos «compras»).";
  } catch (failure) { return ` Ojo: el archivo no quedó adjunto (${failure.message || failure}).`; }
}

function Merchandise({ rate = 0, card, supabase, who, costsVisible, orderId, setOrderId, blocked, working, run, onPatch, onOrders, onReload }) {
  const { reading } = card;
  const candidate = card.candidates.find((row) => row.order.id === orderId) || null;
  // 11/12: «Es este» (la persona vincula un renglón de la factura con uno de la orden) y tipo de cambio a mano.
  const [links, setLinks] = useState(() => new Map());
  const [tcText, setTcText] = useState("");
  const tc = Number(String(tcText).replace(/\./g, "").replace(",", ".")) || 0;
  const comparison = useMemo(() => (candidate ? (links.size || tc ? receiptComparison(candidate.order, candidate.items, reading, card.codes || [], { fallbackRate: rate, links, tc }) : candidate.comparison) : null), [candidate, links, tc, reading, card.codes, rate]);
  const exchange = comparison?.base?.exchange || null;
  const linkLine = (index, itemId) => setLinks((current) => { const next = new Map(current); next.set(index, itemId); return next; });
  const [toCount, setToCount] = useState(true);
  const canCount = Boolean(candidate && COUNT_DEPOTS[candidate.order.depot]);
  const receiveOrder = () => run(async () => {
    let { order } = candidate;
    let items = candidate.items;
    // Impuestos de la factura en la orden (como «Usar los impuestos de la factura»), así el costo real los tiene en cuenta.
    const doc = docTaxesFromReading(reading);
    if (costsVisible && hasTaxInfo(reading.items || [], doc)) {
      try { const saved = await saveCostTaxes(supabase, order, items, doc, who); if (!saved.missing) order = { ...order, taxes: doc }; } catch { /* los impuestos son un extra */ }
    }
    const receptions = receptionsFrom(comparison);
    // Al conteo solo lo que tiene SKU y está en la misma unidad que el último conteo; lo demás se suma a mano.
    let adds = [];
    let skipped = 0;
    if (toCount && canCount) {
      const latest = await loadLatestCounts(order.depot).catch(() => []);
      for (const { item, qty: amount } of receptions) {
        if (!item.sku) continue;
        const last = latest.find((row) => normCode(row.sku) === normCode(item.sku));
        if (last?.unit && item.unit && plain(last.unit) !== plain(item.unit)) { skipped += 1; continue; }
        adds.push({ sku: item.sku, name: item.name, qty: amount, unit: last?.unit || item.unit });
      }
    }
    const result = await receive(supabase, order, items, receptions, adds, who);
    order = await confirmInvoice(supabase, result.order, reading, { matches: comparison.allMatch, differences: differenceSummary(comparison.base) });
    items = result.items;
    for (const row of codesToLearn(comparison.base)) {
      try { await linkSupplierCode(supabase, { supplierKey: supplierKey(order.supplier), supplier: order.supplier, code: row.code, sku: row.sku, name: row.name }); } catch { /* vincular es un extra */ }
    }
    onOrders(order, items);
    const extra = await attach(supabase, card, { clase: "mercaderia", rubro: "", orderId: order.id, outcome: "recibida" });
    onReload?.();
    onPatch({ status: "hecho", done: `Recibido en la orden de ${order.supplier}${result.counted ? ` y sumado al conteo de ${depotLabel(order.depot)} (${result.counted} productos)` : ""}.${comparison.leavesOpen ? " Llegó parcial: la orden sigue abierta con lo que falta." : ""}${skipped ? ` ${skipped} producto(s) con otra unidad en el conteo: sumalos a mano.` : ""}${result.costsPending ? ` El costo de ${result.costsPending} producto(s) quedó pendiente para quien ve costos.` : ""}${extra}` });
  });
  // Sin orden: la misma orden en borrador que arma «Leer documento del proveedor»; con «ya llegó» además se recibe.
  const createFromInvoice = (arrived) => run(async () => {
    const { order: fields, rows, docTaxes } = draftFromReading(reading, card.lines, { file: card.name });
    let order = await createOrder(supabase, { ...fields, ...(arrived ? { status: "pedida" } : {}) });
    const items = [];
    for (const row of rows) items.push({ ...(await addItem(supabase, order.id, row)), taxes: row.taxes || {} });
    // 11/12: lo que la persona eligió a mano queda en la memoria del proveedor (su código → nuestro SKU).
    for (const line of card.lines) {
      if (line.match?.by !== "manual" || !line.sku || !line.match.sku || normCode(line.sku) === normCode(line.match.sku)) continue;
      try { await linkSupplierCode(supabase, { supplierKey: supplierKey(order.supplier), supplier: order.supplier, code: line.sku, sku: line.match.sku, name: line.match.name || "" }); } catch { /* vincular es un extra */ }
    }
    if (costsVisible && hasTaxInfo(items, docTaxes)) {
      try { const saved = await saveCostTaxes(supabase, order, items, docTaxes, who); if (!saved.missing) order = { ...order, taxes: docTaxes }; } catch { /* extra */ }
    }
    let message = `Orden de compra de ${order.supplier || "este proveedor"} creada en borrador: revisala en la lista.`;
    let finalItems = items;
    if (arrived) {
      const latest = COUNT_DEPOTS[order.depot] ? await loadLatestCounts(order.depot).catch(() => []) : [];
      const adds = items.filter((item) => item.sku).filter((item) => { const last = latest.find((row) => normCode(row.sku) === normCode(item.sku)); return !(last?.unit && item.unit && plain(last.unit) !== plain(item.unit)); }).map((item) => ({ sku: item.sku, name: item.name, qty: Number(item.quantity) || 0, unit: item.unit }));
      const result = await receive(supabase, order, items, items.map((item) => ({ item, qty: Number(item.quantity) || 0 })), adds, who);
      order = await confirmInvoice(supabase, result.order, reading, { matches: true, differences: [] });
      finalItems = result.items;
      message = `Orden creada y recibida${result.counted ? `: sumado al conteo de ${depotLabel(order.depot)} (${result.counted} productos)` : ""}.${items.some((item) => !item.sku) ? " Los renglones sin SKU del catálogo quedan recibidos pero no suman stock: elegí el producto en la orden." : ""}`;
    }
    onOrders(order, finalItems);
    const extra = await attach(supabase, card, { clase: "mercaderia", rubro: "", orderId: order.id, outcome: arrived ? "recibida" : "orden" });
    onPatch({ status: "hecho", done: `${message}${extra}` });
  });
  const unmatched = card.lines.filter((line) => !line.match).length;
  return (
    <>
      {card.candidates.length > 0 ? (
        <label className="small">Orden de compra abierta de este proveedor
          <select value={orderId} onChange={(event) => setOrderId(event.target.value)}>
            {card.candidates.map(({ order, matched }) => <option key={order.id} value={order.id}>{order.is_test ? "PRUEBA · " : ""}{order.number || "Orden"} · {order.supplier}{order.eta ? ` · llega ${dmy(order.eta)}` : ""} · {matched} producto(s) coinciden</option>)}
            <option value="">No es ninguna: no tiene orden</option>
          </select>
        </label>
      ) : <p className="muted small">No hay órdenes de compra abiertas de este proveedor.</p>}
      {comparison ? (
        <>
          <p className="small">
            {["coincide", "parcial", "falta", "sobra"].filter((key) => comparison.counts[key]).map((key) => <span key={key} className={`purchasing-chip ${STATE[key][1]}`}>{STATE[key][0]}: {comparison.counts[key]}</span>)}
          </p>
          {comparison.warnings.map((text) => <p key={text} className="form-notice">{text}</p>)}
          {(comparison.notes || []).map((text) => <p key={text} className="muted small">{text}</p>)}
          {exchange && (exchange.convert || comparison.warnings.some((text) => /tipo de cambio/.test(text))) && (
            <label className="small purchase-tc">Tipo de cambio para comparar <input inputMode="decimal" value={tcText} onChange={(event) => setTcText(event.target.value)} placeholder={exchange.rate ? String(exchange.rate) : "ej. 1650"} aria-label="Tipo de cambio" /> <span className="muted">(vacío = {exchange.rate ? `${exchange.rate} ${exchange.source}` : "sin tipo de cambio"})</span></label>
          )}
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th scope="col">Estado</th><th scope="col">Producto</th><th scope="col" className="num">Faltaba</th><th scope="col" className="num">Vino</th><th scope="col" className="num">Se recibe</th></tr></thead>
            <tbody>{comparison.rows.map((row, index) => (
              <tr key={index}>
                <td data-label="Estado"><span className={`purchasing-chip ${STATE[row.state][1]}`}>{row.free ? "Sin cargo" : STATE[row.state][0]}</span>{row.confirm ? <><br /><span className="muted small">{row.by === "parecido" ? "parecido (código, precio o cantidad): confirmá que es el mismo" : "por el nombre: confirmá que es el mismo"}</span></> : null}{row.by === "manual" ? <><br /><span className="muted small">vinculado a mano</span></> : null}{costsVisible && row.priceDiff ? <><br /><span className="quote-warn small">costo distinto al de la orden</span></> : null}</td>
                <td data-label="Producto">{row.item ? <>{row.item.name}{row.item.sku ? <><br /><span className="muted small">{row.item.sku}</span></> : null}{row.line?.sku && normCode(row.line.sku) !== normCode(row.item.sku) ? <><br /><span className="muted small">en la factura: {[row.line.sku, ...(row.line.variants || []).map((variant) => `${variant.sku} (${qty(variant.quantity)})`)].join(" + ")}</span></> : null}</> : <>{row.line?.name}<br /><span className="muted small">no estaba en la orden{row.line?.sku ? ` · ${row.line.sku}` : ""}</span>
                  {row.suggestions?.length > 0 && <span className="purchase-suggest small"><br />¿Es…? {row.suggestions.map((option) => <button key={option.id} type="button" className="ghost small" onClick={() => linkLine(row.line.index, option.id)}>{option.sku || option.name}</button>)}</span>}</>}</td>
                <td data-label="Faltaba" className="num">{row.item ? qty(row.pending) : "—"}</td>
                <td data-label="Vino" className="num">{row.noQty ? <span className="muted small">no se lee</span> : qty(row.billed)}</td>
                <td data-label="Se recibe" className="num">{qty(row.receive)}{row.extra > 0 ? <><br /><span className="quote-warn small">+{qty(row.extra)} de más: no se suma</span></> : null}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {comparison.leavesOpen && <p className="muted small">Llegó parcial: al confirmar, la orden queda «Recibida en parte» con lo que falta, como en las entregas parciales.</p>}
          {comparison.counts.sobra > 0 && <p className="muted small">Lo que sobra no se suma solo: si de verdad llegó, abrí la orden y sumalo (o reclamalo al proveedor).</p>}
          {canCount ? <label className="purchase-paid small"><input type="checkbox" checked={toCount} onChange={(event) => setToCount(event.target.checked)} /> Sumar lo recibido al stock de conteo de <b>{depotLabel(candidate.order.depot)}</b>{candidate.order.is_test ? " (práctica: solo se muestra)" : ""}</label> : <p className="muted small">El depósito de la orden no tiene conteo: solo se marca recibido.</p>}
          <p><button type="button" className="primary" disabled={blocked || working || !receptionsFrom(comparison).length} onClick={receiveOrder}>{working ? "Guardando…" : `Confirmar recepción (${receptionsFrom(comparison).length} producto${receptionsFrom(comparison).length === 1 ? "" : "s"})`}</button></p>
        </>
      ) : (
        <>
          {card.lines.length === 0 ? <p className="muted small">No se leyeron productos: si es un gasto, elegí «Gasto» arriba.</p> : (
            <ul className="small purchase-guia">{card.lines.slice(0, 40).map((line, index) => <li key={index}>{qty(line.quantity)} {line.unit} · {line.name}{line.sku ? <span className="muted"> ({line.sku})</span> : null}{line.match ? <> <span className="purchasing-chip is-ok">{line.match.sku}</span></> : <LinePicker supabase={supabase} line={line} onPick={(variant) => onPatch((current) => ({ lines: current.lines.map((row, at) => (at === index ? { ...row, match: { sku: variant.sku, name: variant.name, unit: variant.unit || "", by: "manual" } } : row)) }))} />}</li>)}</ul>
          )}
          {unmatched > 0 && <p className="muted small">{unmatched} renglón(es) sin SKU del catálogo: entran a la orden sin SKU y no suman stock hasta que elijas el producto.</p>}
          <p className="purchase-actions">
            <button type="button" className="primary" disabled={blocked || working || !card.lines.length} onClick={() => createFromInvoice(true)}>{working ? "Guardando…" : "Ya llegó: crear la orden y recibir"}</button>
            <button type="button" className="secondary" disabled={blocked || working || !card.lines.length} onClick={() => createFromInvoice(false)}>Todavía no llegó: orden en borrador</button>
          </p>
        </>
      )}
    </>
  );
}

/**
 * 11/12 (Felipe y Diego): el código del proveedor no es nuestro SKU. Si no se reconoce, propone los 3 productos del
 * catálogo más parecidos por el nombre y deja buscar a mano; lo elegido queda en la memoria del proveedor al confirmar.
 */
function LinePicker({ supabase, line, onPick }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    const query = (text || String(line.name || "").split(/\s+/).filter((word) => word.length >= 3).slice(0, 2).join(" ")).trim();
    if (query.length < 2) { setRows([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => searchVariants(supabase, query).then((found) => { if (alive) setRows(found.filter((row) => row.sku)); }).catch(() => { if (alive) setRows([]); }), 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [open, text, supabase, line.name]);
  if (!open) return <> <button type="button" className="ghost small" onClick={() => setOpen(true)}>Elegir producto</button></>;
  return (
    <span className="purchase-picker">
      <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar nuestro producto o SKU" aria-label={`Buscar el producto de ${line.name}`} />
      {rows === null ? <span className="muted"> Buscando…</span> : rows.length === 0 ? <span className="muted"> Sin resultados: escribí otra palabra.</span> : (
        <span className="purchase-picker-list">{(text ? rows.slice(0, 8) : rows.slice(0, 3)).map((variant) => <button key={variant.id || variant.sku} type="button" className="secondary small" onClick={() => onPick(variant)}>{variant.sku} · {variant.name}</button>)}</span>
      )}
    </span>
  );
}

function Expense({ card, supabase, extras, clase, rubro, setRubro, blocked, working, run, onPatch }) {
  const { reading } = card;
  const categorias = extras.categorias;
  const [form, setForm] = useState(() => gastoFormFromReading(reading, { today: arToday() }));
  useEffect(() => { setForm((current) => ({ ...current, categoria: categoriaFor(rubro, categorias || undefined) })); }, [rubro, categorias]);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const taxes = useMemo(() => gastoTaxes({ total: parseAmount(form.total) || 0, iva: parseAmount(form.iva) || 0, impuestos: gastoImpuestos(form) || undefined }), [form]);
  const save = () => run(async () => {
    if (!extras.email) throw new Error("no se pudo leer tu usuario: volvé a entrar.");
    const built = gastoRow({ ...form, comprobante_path: "pendiente" }, { email: extras.email, tc: form.moneda === "USD" ? 0 : extras.rate, categorias: categorias || undefined });
    if (built.error) throw new Error(built.error);
    let path = "";
    try { path = await uploadComprobante(supabase, await shrinkImage(card.file), form.fecha); }
    catch (failure) { throw new Error(/row-level|policy|permission|not authorized|403/i.test(String(failure.message)) ? "tu usuario no puede cargar gastos (lo hacen administradores, Gerencia y Administrativo). Pasale el comprobante a administración." : failure.message); }
    const saved = await insertGasto(supabase, { ...built.row, comprobante_path: path });
    const extra = await attach(supabase, card, { clase, rubro, gastoId: saved.id, outcome: "gasto", gastoPath: path });
    onPatch({ status: "hecho", done: `Gasto de ${rubroLabel(rubro).toLowerCase()} guardado en Administración → Gastos (costo real ${money(taxes.costoReal, form.moneda)}${taxes.credito ? `, crédito fiscal ${money(taxes.credito, form.moneda)}` : ""}).${extra}` });
  });
  return (
    <>
      <div className="purchase-form">
        <label>Rubro<select value={rubro} onChange={(event) => setRubro(event.target.value)}>{Object.entries(RUBROS).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Empresa<select value={form.empresa} onChange={set("empresa")}>{EMPRESAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Fecha<input type="date" value={form.fecha} onChange={set("fecha")} /></label>
        <label>Total<input inputMode="decimal" value={form.total} onChange={set("total")} /></label>
        <label>IVA<input inputMode="decimal" value={form.iva} onChange={set("iva")} placeholder="Si figura" /></label>
        <label className="purchase-paid cost-check"><input type="checkbox" checked={form.credito_fiscal} onChange={set("credito_fiscal")} /> El IVA es crédito fiscal (factura A)</label>
        <label>Medio de pago<select value={form.medio_pago} onChange={set("medio_pago")}><option value="">Elegí…</option>{MEDIOS_PAGO.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Caja de la que salió<input list={`voucher-cajas-${card.id}`} value={form.caja} onChange={set("caja")} placeholder="Opcional" /><datalist id={`voucher-cajas-${card.id}`}>{extras.cajas.map((name) => <option key={name} value={name} />)}</datalist></label>
        <label className="span-all">Detalle<input value={form.descripcion} onChange={set("descripcion")} /></label>
      </div>
      {taxes.total > 0 && <p className="small cost-gasto-line"><b>Costo real {money(taxes.costoReal, form.moneda)}</b> <span className="muted">· crédito fiscal {money(taxes.credito, form.moneda)}{form.credito_fiscal ? "" : " (el IVA queda como costo)"}</span></p>}
      <p><button type="button" className="primary" disabled={blocked || working} onClick={save}>{working ? "Guardando…" : `Confirmar: guardar ${clase === "servicio" ? "el servicio" : "el gasto"}`}</button></p>
    </>
  );
}
