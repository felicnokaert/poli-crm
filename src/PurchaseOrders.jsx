// Compras → Órdenes de compra (28/11, Felipe): qué estamos por recibir, si está pagada, si llegó, demora, desde dónde
// sale y por dónde viene. Al recibir, pregunta si se suma al conteo del depósito (app de conteo). Pago y llegada van
// por separado: a veces se paga y no llega.
import { useEffect, useMemo, useState } from "react";
import { Camera, FileSpreadsheet, GraduationCap, PackageCheck, Paperclip, Plus, Search, Trash2, X } from "lucide-react";
import { searchVariants } from "./QuoteBuilder.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { COMPANIES, CTB_STATES, DEPOTS, ORDER_STATUSES, PRACTICE_ORDER, PRACTICE_STEPS, companyLabel, companyOf, contabiliumState, depotLabel, invoiceFlags, isImportOrder, isOpen, orderFlags, orderProgress, orderTotal, practiceEta, statusLabel } from "./purchase-orders.mjs";
import { acceptOrder, addItem, createOrder, deleteTestOrder, listEvents, listOrders, loadLatestCounts, receive, removeItem, resolveInvoiceDifferences, saveCostTaxes, updateItem, updateOrder } from "./purchase-store.js";
import { IvaSelect, OrderTaxesPanel } from "./CostTaxes.jsx";
import { normalizeLineTaxes } from "./cost-taxes.mjs";
import { normCode } from "./quote-stock.mjs";
import PurchaseVoucher from "./PurchaseVoucher.jsx";
import ContabiliumOrdersImport from "./ContabiliumOrdersImport.jsx";
import { ATTACH_KINDS, attachLabel, attachToOrder, documentUrl, listOrderDocuments } from "./purchase-voucher-data.js";
import FileDrop from "./FileDrop.jsx";
import { ClientMemory } from "./ClientMemory.jsx";
import { useDialogFocus } from "./use-dialog-focus.js";

const qty = (value) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(Number(value) || 0);
const money = (value, currency) => (currency === "ARS" ? `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}` : `USD ${(Number(value) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// 05/12: «Revisar factura» = factura confirmada con diferencias sin resolver, o pagada/recibida sin factura del proveedor.
const VIEWS = [["abiertas", "Abiertas"], ["atrasadas", "Atrasadas"], ["pagadas", "Pagadas sin recibir"], ["factura", "Revisar factura"], ["todas", "Todas"]];
const INVOICE_FLAGS = new Set(["factura-diferencias", "sin-factura"]);
const EVENT_TEXT = { aceptada: "El proveedor confirmó la orden (Aceptado)", creada: "Creó la orden", editada: "Editó", recibida: "Recibió mercadería", factura: "Comparó la factura del proveedor", "factura-resuelta": "Dio por resueltas las diferencias de la factura" };

export function useOrders(supabase) {
  const [state, setState] = useState({ orders: [], items: [], costsVisible: false, loading: true, error: "" });
  const reload = async () => {
    try { const data = await listOrders(supabase); setState({ ...data, loading: false, error: "" }); }
    catch (failure) { setState((current) => ({ ...current, loading: false, error: failure.message || String(failure) })); }
  };
  useEffect(() => { if (supabase) reload(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, setState, reload];
}

export default function PurchaseOrders({ supabase, who = "", data, canRead = true, onOpenVouchers = null }) {
  const [state, setState, reload] = data;
  const [view, setView] = useState("abiertas");
  const [text, setText] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [origen, setOrigen] = useState("");
  const [ctb, setCtb] = useState("");
  const [mode, setMode] = useState("ordenes");
  const [openId, setOpenId] = useState("");
  const [message, setMessage] = useState("");
  const [voucher, setVoucher] = useState(false);
  const [ctbImport, setCtbImport] = useState(false); // 12/12: subir el Excel de órdenes de Contabilium
  const itemsOf = (id) => state.items.filter((item) => item.order_id === id);
  const flagged = useMemo(() => state.orders.map((order) => {
    const events = (state.invoiceEvents || []).filter((row) => row.order_id === order.id);
    return { order, flags: [...orderFlags(order), ...invoiceFlags(order, events)], items: state.items.filter((item) => item.order_id === order.id), ctb: contabiliumState(order, events), imported: isImportOrder(order) };
  }), [state]);
  const counts = useMemo(() => ({
    abiertas: flagged.filter(({ order }) => isOpen(order)).length,
    atrasadas: flagged.filter(({ flags }) => flags.some((flag) => flag.id === "atrasada")).length,
    pagadas: flagged.filter(({ flags }) => flags.some((flag) => flag.id === "pagada-sin-recibir")).length,
    factura: flagged.filter(({ flags }) => flags.some((flag) => INVOICE_FLAGS.has(flag.id))).length,
    todas: flagged.length,
  }), [flagged]);
  const list = useMemo(() => {
    const words = plain(text.trim());
    return flagged.filter(({ order, flags, items, ctb: state2, imported }) => (!empresa || (empresa === "sin" ? !companyOf(order.company) : companyOf(order.company) === empresa))
      && (!origen || (origen === "importacion" ? imported : !imported)) && (!ctb || state2.id === ctb)
      && (view === "todas" || (view === "abiertas" && isOpen(order)) || (view === "atrasadas" && flags.some((flag) => flag.id === "atrasada")) || (view === "pagadas" && flags.some((flag) => flag.id === "pagada-sin-recibir")) || (view === "factura" && flags.some((flag) => INVOICE_FLAGS.has(flag.id))))
      && (!words || plain(`${order.number} ${order.supplier} ${order.origin} ${order.carrier} ${items.map((item) => `${item.sku} ${item.name}`).join(" ")}`).includes(words)))
      .sort((a, b) => String(a.order.eta || "9999").localeCompare(String(b.order.eta || "9999")));
  }, [flagged, view, text, empresa, origen, ctb]);
  const paged = usePaged(list, 20, `${view}|${text}|${empresa}|${origen}|${ctb}`);
  const newOrder = async () => {
    try {
      const order = await createOrder(supabase, { status: "borrador", depot: "vd" });
      setState((current) => ({ ...current, orders: [order, ...current.orders] }));
      setView("abiertas"); setOpenId(order.id); setMessage("");
    } catch (failure) { setMessage(`No se pudo crear: ${failure.message || failure}`); }
  };
  // 1/12: orden de práctica para probar el circuito con Diego sin tocar stock ni costos.
  const newPractice = async () => {
    try {
      const order = await createOrder(supabase, { ...PRACTICE_ORDER, eta: practiceEta(), ordered_at: new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10) });
      let variants = [];
      try { variants = (await searchVariants(supabase, "balde")).filter((row) => row.sku).slice(0, 2); } catch { variants = []; }
      const rows = [];
      for (const variant of variants) rows.push(await addItem(supabase, order.id, { sku: variant.sku, name: variant.name, unit: variant.unit || "unidad", quantity: 10, unit_cost: 1000 }));
      if (!rows.length) rows.push(await addItem(supabase, order.id, { name: "Producto de prueba", unit: "unidad", quantity: 10, unit_cost: 1000 }));
      setState((current) => ({ ...current, orders: [order, ...current.orders], items: [...current.items, ...hideCosts(rows)] }));
      setView("abiertas"); setOpenId(order.id); setMessage("Orden de práctica creada: seguí los pasos de «Cómo practicar».");
    } catch (failure) { setMessage(`No se pudo crear la práctica: ${failure.message || failure}`); }
  };
  // Sin permiso de costos, lo recién cargado tampoco queda con costo en pantalla.
  const hideCosts = (rows) => (state.costsVisible ? rows : rows.map((row) => ({ ...row, unit_cost: null })));
  const dropOrder = (id) => setState((current) => ({ ...current, orders: current.orders.filter((row) => row.id !== id), items: current.items.filter((row) => row.order_id !== id) }));
  const replaceOrder = (order) => setState((current) => ({ ...current, orders: current.orders.map((row) => (row.id === order.id ? order : row)) }));
  // 05/12: un evento de factura nuevo (confirmada o resuelta) actualiza el aviso sin recargar todo.
  const addInvoiceEvent = (row) => setState((current) => ({ ...current, invoiceEvents: [row, ...(current.invoiceEvents || [])] }));
  const replaceItems = (orderId, items) => setState((current) => ({ ...current, items: [...current.items.filter((item) => item.order_id !== orderId), ...items] }));

  return (
    <section className="panel purchase-orders">
      {/* 11/12: el comprobante del proveedor se sube en la pestaña «Compras (comprobantes)»; acá queda un acceso. */}
      {voucher && <PurchaseVoucher supabase={supabase} who={who} data={data} onClose={() => setVoucher(false)} />}
      <div className="purchase-head">
        <h2>Órdenes de compra</h2>
        <span className="purchase-actions">
          {canRead && <button type="button" className="secondary" onClick={() => (onOpenVouchers ? onOpenVouchers() : setVoucher((value) => !value))}><Camera size={16} /> Llegó la factura</button>}
          {/* 06/12 (Felipe): «Leer documento del proveedor» y «Comparar con la factura» salen: lo hace «Subir comprobante de compra». */}
          <button type="button" className="primary" onClick={newOrder}><Plus size={16} /> Nueva orden</button>
          <button type="button" className="ghost" onClick={newPractice} title="Crea una orden de PRÁCTICA: no suma al stock ni cambia costos"><GraduationCap size={16} /> Practicar</button>
          {canRead && <button type="button" className="ghost" onClick={() => setCtbImport((value) => !value)} aria-expanded={ctbImport}><FileSpreadsheet size={16} /> Subir Excel de Contabilium</button>}
        </span>
      </div>
      {ctbImport && <ContabiliumOrdersImport supabase={supabase} onDone={reload} onClose={() => setCtbImport(false)} />}
      {/* 02/12 (Felipe: «los módulos que me dijiste no están»): estaban, pero «Comparar con la factura» y «Recibir
          mercadería» viven DENTRO de cada orden. Esta guía dice dónde está cada cosa. */}
      {/* 4/12 (QA): la ayuda va plegada para que la lista de órdenes quede arriba en el celular. */}
      <details className="purchase-practice-help">
        <summary>¿Qué se puede hacer acá y cómo practicar?</summary>
        <ul className="purchase-guia small" aria-label="Qué se puede hacer en Compras">
          <li><b>Subir comprobante de compra</b>: foto o PDF de una factura, ticket o remito nuestro. Si es mercadería la compara con la orden (coincide, llegó parcial, falta, sobra) y al confirmar suma stock; si es un gasto (nafta, ropa…) o un servicio, lo guarda en Gastos.</li>
          <li><b>Recibir mercadería</b>: abrí una orden con algo pendiente → botón «Recibir mercadería» (suma al stock).</li>
          <li><b>Practicar</b>: crea una orden de prueba que no toca stock ni costos (botón de arriba).</li>
        </ul>
        <p className="small"><b>Cómo practicar</b></p>
        <ol className="small">{PRACTICE_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
      </details>
      <div className="segmented compras-parts" role="tablist" aria-label="Órdenes o recepción">
        <button type="button" role="tab" aria-selected={mode === "ordenes"} className={mode === "ordenes" ? "selected" : ""} onClick={() => setMode("ordenes")}>Órdenes</button>
        <button type="button" role="tab" aria-selected={mode === "recepcion"} className={mode === "recepcion" ? "selected" : ""} onClick={() => setMode("recepcion")}>Recepción (provisoria)</button>
      </div>
      {mode === "recepcion" ? <Reception supabase={supabase} who={who} flagged={flagged} onDone={(order, items) => { replaceOrder(order); replaceItems(order.id, items); reload(); }} /> : <>
      <div className="purchase-views" role="tablist" aria-label="Órdenes">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={`purchase-view${view === id ? " selected" : ""}${(id === "atrasadas" || id === "factura") && counts[id] ? " is-alerta" : ""}`} onClick={() => setView(id)}>
            {label} <b>{counts[id] || 0}</b>
          </button>
        ))}
      </div>
      <div className="billing-filters">
        <label className="search purchase-buscar"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar orden" aria-label="Buscar por proveedor, número de orden o producto" /></label>
        <select value={empresa} onChange={(event) => setEmpresa(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}<option value="sin">Sin empresa</option></select>
        <select value={origen} onChange={(event) => setOrigen(event.target.value)} aria-label="Local o importación"><option value="">Locales e importación</option><option value="local">Locales</option><option value="importacion">Importación</option></select>
        <select value={ctb} onChange={(event) => setCtb(event.target.value)} aria-label="Estado (como Contabilium)"><option value="">Todos los estados</option>{CTB_STATES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}<option value="borrador">Borrador</option><option value="anulada">Anulada</option></select>
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Cargando…</p> : list.length === 0 ? (
        <p className="muted">{state.orders.length ? "No hay órdenes con ese filtro." : "Todavía no hay órdenes. Tocá «Nueva orden»."}</p>
      ) : (
        <ul className="purchase-list">
          {paged.rows.map(({ order, flags, items, ctb: ctbState, imported }) => {
            const progress = orderProgress(items);
            const open = openId === order.id;
            return (
              <li key={order.id} className={open ? "is-open" : ""}>
                <button type="button" className="purchase-row" onClick={() => setOpenId(open ? "" : order.id)} aria-expanded={open}>
                  <span className="purchase-main"><strong>{order.is_test ? <span className="purchasing-chip is-bajo">PRUEBA</span> : null} {order.supplier || "Sin proveedor"}</strong><span className="muted small">{[order.number, depotLabel(order.depot)].filter(Boolean).join(" · ") || "Sin número"}</span></span>
                  <span className="purchase-meta">
                    <span className={`purchase-status ctb-${ctbState.id}`} title="Estado como en Contabilium">{ctbState.label}</span>
                    {!["borrador", "pedida", "cancelada"].includes(order.status) && <span className={`purchase-status st-${order.status}`}>{statusLabel(order.status)}</span>}
                    {imported && <span className="purchasing-chip">Importación</span>}
                    {companyOf(order.company) && <span className="purchasing-chip">{companyLabel(companyOf(order.company)).split(" ")[0]}</span>}
                    {flags.filter((flag) => flag.id !== "pagada-sin-recibir").map((flag) => <span key={flag.id} className={`purchasing-chip ${flag.tone === "danger" ? "is-sin-stock" : "is-bajo"}`}>{flag.text}</span>)}
                  </span>
                  <span className="purchase-eta small">{order.eta ? `Llega ${day(order.eta)}` : "Sin fecha"}<br /><span className="muted">{items.length} producto{items.length === 1 ? "" : "s"}{progress.ordered ? ` · ${progress.pct} % recibido` : ""}</span></span>
                </button>
                {open && <OrderDetail ctb={ctbState} onAccepted={addInvoiceEvent} taxesReady={state.taxesReady !== false} invoiceFlag={flags.find((flag) => flag.id === "factura-diferencias") || null} onInvoiceEvent={addInvoiceEvent} supabase={supabase} who={who} costsVisible={Boolean(state.costsVisible)} order={order} items={itemsOf(order.id)} onOrder={replaceOrder} onItems={(rows) => replaceItems(order.id, rows)} onReload={reload} onDeleted={() => { dropOrder(order.id); setOpenId(""); setMessage("Orden de práctica borrada."); }} />}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > 20 && <Pager paged={paged} label="órdenes" />}
      </>}
      {message && <p className="form-notice">{message}</p>}
    </section>
  );
}

// costsVisible (03/12): solo administradores, Gerencia, Jefe de depósito o permiso «costos». El resto de Compras arma y
// recibe la orden (proveedor, cantidades, estado) sin ver costos; la base tampoco se los devuelve.
function OrderDetail({ ctb = null, onAccepted = null, taxesReady = true, invoiceFlag = null, onInvoiceEvent = null, supabase, who, costsVisible = false, order, items, onOrder, onItems, onReload, onDeleted }) {
  const [draft, setDraft] = useState(order);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [events, setEvents] = useState(null);
  const [receiving, setReceiving] = useState(false);
  useEffect(() => { setDraft(order); }, [order]);
  useEffect(() => { listEvents(supabase, order.id).then(setEvents).catch(() => setEvents([])); }, [supabase, order.id, order.updated_at]);
  useEffect(() => {
    if (search.trim().length < 2) { setResults([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => searchVariants(supabase, search).then((rows) => { if (alive) setResults(rows); }).catch(() => {}), 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, search]);
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const dirty = ["supplier", "company", "depot", "status", "invoice_ref", "ordered_at", "eta", "origin", "carrier", "tracking", "currency", "notes"].some((key) => String(draft[key] ?? "") !== String(order[key] ?? ""));
  const save = async () => {
    setSaving(true); setMessage("");
    try {
      const { paid, paid_at: paidAt, payment_ref: paymentRef, ...next } = draft; // el pago se carga en Pagos
      void paid; void paidAt; void paymentRef;
      onOrder(await updateOrder(supabase, order.id, next, order));
      setMessage("Guardado.");
    } catch (failure) { setMessage(`No se pudo guardar: ${failure.message || failure}`); }
    setSaving(false);
  };
  const add = async (variant) => {
    setSearch(""); setResults([]);
    try { onItems([...items, await addItem(supabase, order.id, { sku: variant.sku, name: variant.name, unit: variant.unit || "", quantity: 1 })]); }
    catch (failure) { setMessage(`No se pudo sumar: ${failure.message || failure}`); }
  };
  const addFree = async () => {
    const name = window.prompt("Producto que no está en el catálogo (nombre):");
    if (!name || !name.trim()) return;
    try { onItems([...items, await addItem(supabase, order.id, { name: name.trim(), quantity: 1 })]); }
    catch (failure) { setMessage(`No se pudo sumar: ${failure.message || failure}`); }
  };
  const changeItem = async (item, change) => {
    try {
      const row = await updateItem(supabase, item.id, change);
      const next = items.map((current) => (current.id === item.id ? { ...current, ...row } : current));
      onItems(next);
      // 07/12: con impuestos cargados, la «foto» del costo real se rehace con el costo o la cantidad nuevos.
      if (costsVisible && ("unit_cost" in change || "quantity" in change) && (order.taxes || next.some((row) => row.taxes))) { try { await saveCostTaxes(supabase, order, next, null, who); } catch { /* la foto es un extra */ } }
    }
    catch (failure) { setMessage(`No se pudo cambiar: ${failure.message || failure}`); }
  };
  // 07/12: impuestos de un renglón (IVA, impuesto interno, peso) y del comprobante. Se guardan con la foto del costo real.
  const changeLineTaxes = async (item, changes) => {
    const next = items.map((current) => (current.id === item.id ? { ...current, taxes: normalizeLineTaxes({ ...(current.taxes || {}), ...changes }) } : current));
    onItems(next);
    try { const result = await saveCostTaxes(supabase, order, next, null, who); if (result.missing) setMessage("El IVA se ve en la cuenta, pero no se guardó: falta aplicar la migración de impuestos (20261207)."); }
    catch (failure) { setMessage(`No se pudo guardar el impuesto: ${failure.message || failure}`); }
  };
  const saveDocTaxes = async (doc) => {
    const result = await saveCostTaxes(supabase, order, items, doc, who);
    if (!result.missing) onOrder({ ...order, taxes: doc });
    return result;
  };
  const dropItem = async (item) => {
    if (Number(item.received_qty) > 0) { setMessage("Ese producto ya tiene mercadería recibida: no se puede sacar."); return; }
    try { await removeItem(supabase, item.id); onItems(items.filter((current) => current.id !== item.id)); }
    catch (failure) { setMessage(`No se pudo sacar: ${failure.message || failure}`); }
  };
  const total = costsVisible ? orderTotal(items) : 0;
  const pending = items.some((item) => (Number(item.quantity) || 0) > (Number(item.received_qty) || 0));
  const resolveDiffs = async () => {
    const note = window.prompt("¿Cómo se resolvió? (por ejemplo: «el proveedor mandó nota de crédito», «se aceptó así»)", "");
    if (note === null) return;
    try { onInvoiceEvent?.(await resolveInvoiceDifferences(supabase, order, note)); setMessage("Listo: las diferencias de la factura quedaron resueltas."); setEvents(null); listEvents(supabase, order.id).then(setEvents).catch(() => setEvents([])); }
    catch (failure) { setMessage(`No se pudo guardar: ${failure.message || failure}`); }
  };
  // 11/12: el proveedor confirmó la orden → «Aceptado» (como en Contabilium). Mide cuánto tarda en confirmar.
  const accept = async () => {
    try { onAccepted?.(await acceptOrder(supabase, order)); setMessage("Listo: la orden quedó «Aceptado». Cuando llegue la factura, subila en «Compras (comprobantes)» y se vincula a esta orden."); setEvents(null); listEvents(supabase, order.id).then(setEvents).catch(() => setEvents([])); }
    catch (failure) { setMessage(`No se pudo guardar: ${failure.message || failure}`); }
  };
  const removePractice = async () => {
    if (!window.confirm("¿Borrar esta orden de práctica con sus productos y su historial?")) return;
    try { await deleteTestOrder(supabase, order); onDeleted?.(); }
    catch (failure) { setMessage(`No se pudo borrar: ${failure.message || failure}`); }
  };
  return (
    <div className="purchase-detail">
      {order.is_test && (
        <div className="form-notice purchase-practice">
          <span><b>Orden de PRÁCTICA:</b> no suma al stock ni cambia costos.</span>
          <button type="button" className="secondary" onClick={removePractice}><Trash2 size={15} /> Borrar orden de práctica</button>
        </div>
      )}
      {ctb && ctb.step >= 0 && (
        <ol className="purchase-ctb-steps" aria-label="Estado como en Contabilium">
          {CTB_STATES.map(([id, label], index) => <li key={id} className={index <= ctb.step ? "is-done" : ""} aria-current={index === ctb.step ? "step" : undefined}>{label}</li>)}
        </ol>
      )}
      <div className="purchase-actions purchase-actions-top">
        {ctb?.id === "pendiente" && !order.is_test && <button type="button" className="secondary" onClick={accept}>El proveedor confirmó (Aceptado)</button>}
        {items.length > 0 && pending && order.status !== "cancelada" && <button type="button" className="primary" onClick={() => setReceiving(true)}><PackageCheck size={16} /> Recibir mercadería</button>}
      </div>
      {invoiceFlag && (
        <div className="form-notice purchase-practice" role="status">
          <span><b>La factura del proveedor quedó con diferencias:</b> {invoiceFlag.diffs.slice(0, 4).join(" · ")}{invoiceFlag.diffs.length > 4 ? ` y ${invoiceFlag.diffs.length - 4} más` : ""}. Reclamale al proveedor (nota de crédito) o compensá la orden.</span>
          <button type="button" className="secondary" onClick={resolveDiffs}>Ya se resolvió</button>
        </div>
      )}
      <h4>Pedido</h4>
      <div className="purchase-form">
        <label>Proveedor<input value={draft.supplier || ""} onChange={set("supplier")} placeholder="Nombre del proveedor" /></label>
        <label>Empresa que compra<select value={companyOf(draft.company) || draft.company || ""} onChange={set("company")}><option value="">Elegí…</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}{draft.company && !companyOf(draft.company) ? <option value={draft.company}>{draft.company}</option> : null}</select></label>
        <label>Depósito destino<select value={draft.depot} onChange={set("depot")}>{DEPOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Llegada<select value={draft.status} onChange={set("status")}>{ORDER_STATUSES.map(([id, label]) => <option key={id} value={id}>{id === "pedida" ? "Pedida (enviada al proveedor)" : label}</option>)}</select></label>
        <label>Fecha del pedido<input type="date" value={draft.ordered_at || ""} onChange={set("ordered_at")} /></label>
        <label>Llega aprox.<input type="date" value={draft.eta || ""} onChange={set("eta")} /></label>
        <label>Moneda<select value={draft.currency} onChange={set("currency")}><option value="USD">USD</option><option value="ARS">Pesos</option></select></label>
      </div>
      {/* 11/12 (Felipe: «lo de pago debería ir en orden de pago»): la orden ya no tiene campos de pago. El pago se carga
          en Administración → Pagos → «Pagos a proveedores» y desde ahí la orden queda «Pagado» (estado de Contabilium). */}
      <div className="purchase-form">
        <label>Factura del proveedor<input value={draft.invoice_ref || ""} onChange={set("invoice_ref")} placeholder="Número de comprobante" /></label>
        <p className="small purchase-pay-note span-all">{order.paid ? <>Pagada{order.paid_at ? ` el ${day(order.paid_at)}` : ""}{order.payment_ref ? ` · ${order.payment_ref}` : ""}. </> : "Sin pagar. "}<span className="muted">El pago se registra en <b>Administración → Pagos → Pagos a proveedores</b> (con la caja, el cheque y el comprobante); ahí se elige esta orden y queda «Pagado».</span></p>
      </div>
      <details className="purchase-envio" open={Boolean(draft.origin || draft.carrier || draft.tracking || draft.notes)}>
        <summary>Envío y notas</summary>
        <div className="purchase-form">
          <label>Sale desde<input value={draft.origin || ""} onChange={set("origin")} placeholder="Ciudad o depósito del proveedor" /></label>
          <label>Viene por<input value={draft.carrier || ""} onChange={set("carrier")} placeholder="Transporte, expreso…" /></label>
          <label>Seguimiento<input value={draft.tracking || ""} onChange={set("tracking")} placeholder="Guía o contenedor" /></label>
          <label className="span-all">Notas<textarea rows={2} value={draft.notes || ""} onChange={set("notes")} /></label>
        </div>
      </details>
      {!order.is_test && order.supplier ? (
        <details className="purchase-envio">
          <summary>Memoria del proveedor</summary>
          <ClientMemory supabase={supabase} name={order.supplier} entityKind="proveedor" who={who} />
        </details>
      ) : null}
      <div className="purchase-actions">
        <button type="button" className="primary" disabled={!dirty || saving} onClick={save}>{saving ? "Guardando…" : dirty ? "Guardar cambios" : "Sin cambios"}</button>
      </div>

      <h4>Productos</h4>
      {items.length === 0 ? <p className="muted small">Sumá los productos de la orden.</p> : (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Pedido</th><th scope="col">Unidad</th>{costsVisible && <th scope="col" className="num">Costo c/u</th>}{costsVisible && <th scope="col">IVA</th>}<th scope="col" className="num">Recibido</th><th scope="col"><span className="visually-hidden">Elegir</span></th></tr></thead>
          <tbody>{items.map((item) => (
            <tr key={item.id}>
              <td data-label="Producto"><strong>{item.name || item.sku}</strong>{item.sku ? <><br /><span className="muted small">{item.sku}</span></> : null}{item.added_to_count ? <><br /><span className="purchasing-chip is-ok">Sumado al conteo</span></> : null}</td>
              <td data-label="Pedido" className="num"><input className="purchase-num" type="number" min="0" step="any" defaultValue={item.quantity} onBlur={(event) => Number(event.target.value) !== Number(item.quantity) && changeItem(item, { quantity: event.target.value })} aria-label="Cantidad pedida" /></td>
              <td data-label="Unidad"><input className="purchase-unit" defaultValue={item.unit} placeholder="unidad, kg, tambor" onBlur={(event) => event.target.value !== item.unit && changeItem(item, { unit: event.target.value })} aria-label="Unidad" /></td>
              {costsVisible && <td data-label="Costo c/u" className="num"><input className="purchase-num" type="number" min="0" step="any" defaultValue={item.unit_cost ?? ""} placeholder="—" onBlur={(event) => String(event.target.value) !== String(item.unit_cost ?? "") && changeItem(item, { unit_cost: event.target.value })} aria-label="Costo unitario (sin IVA)" /></td>}
              {costsVisible && <td data-label="IVA"><IvaSelect value={item.taxes?.iva || ""} label={`IVA de ${item.name || item.sku}`} onChange={(iva) => changeLineTaxes(item, { iva })} /></td>}
              <td data-label="Recibido" className="num">{qty(item.received_qty)} / {qty(item.quantity)}</td>
              <td><button type="button" className="ghost" aria-label={`Sacar ${item.name}`} onClick={() => dropItem(item)}><Trash2 size={15} /></button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {total > 0 && <p className="small"><b>Total {money(total, draft.currency)}</b> <span className="muted">sin impuestos</span></p>}
      {costsVisible && items.length > 0 && <OrderTaxesPanel order={{ ...order, currency: draft.currency || order.currency }} items={items} ready={taxesReady} onSaveDoc={saveDocTaxes} onLine={changeLineTaxes} />}
      <div className="quote-search purchase-search">
        <Search size={16} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Sumar producto del catálogo (nombre o SKU)" aria-label="Sumar producto" />
        <button type="button" className="ghost small" onClick={addFree}>Otro producto</button>
      </div>
      {results.length > 0 && <ul className="quote-results">{results.map((variant) => <li key={variant.id}><button type="button" onClick={() => add(variant)}><strong>{variant.name}</strong><span className="muted small">{variant.sku || "sin SKU"}</span></button></li>)}</ul>}

      <OrderDocuments supabase={supabase} orderId={order.id} updatedAt={order.updated_at} supplier={order.supplier || ""} />
      <h4>Historial</h4>
      {events === null ? <p className="muted small">Cargando…</p> : events.length === 0 ? <p className="muted small">Sin movimientos.</p> : (
        <ul className="purchase-events small">{events.map((row) => (
          <li key={row.id}><span className="muted">{new Date(row.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span> · {row.by_email?.split("@")[0] || "—"}: {EVENT_TEXT[row.kind] || row.kind}
            {row.kind === "editada" && row.detail?.estado ? ` → ${statusLabel(row.detail.estado)}` : ""}{row.kind === "editada" && row.detail?.pagada ? " (marcó pagada)" : ""}
            {row.kind === "factura" ? ` ${row.detail?.numero || ""}: ${row.detail?.coincide ? "coincide" : `${(row.detail?.diferencias || []).length} diferencia(s)`}` : ""}{row.kind === "factura-resuelta" && row.detail?.nota ? `: ${row.detail.nota}` : ""}
            {row.kind === "recibida" ? ` (${(row.detail?.renglones || []).map((item) => `${qty(item.qty)} ${item.sku}`).join(", ")})${row.detail?.conteo ? ` · sumado al conteo de ${depotLabel(row.detail.conteo.deposito)}` : ""}${row.detail?.prueba ? " · práctica: no se sumó al stock" : ""}` : ""}
          </li>
        ))}</ul>
      )}
      {message && <p className="muted small" role="status">{message}</p>}
      {receiving && <ReceiveDialog supabase={supabase} who={who} order={order} items={items} onClose={() => setReceiving(false)} onDone={(result) => { onOrder(result.order); onItems(result.items); setReceiving(false); setMessage(result.simulated ? `Práctica: recibido. En una orden real se habrían sumado ${result.simulated.count} producto(s) al conteo de ${depotLabel(order.depot)} y actualizado el costo de ${result.simulated.costs}. No se guardó nada en el stock ni en los costos.` : `${result.counted ? `Recibido y sumado al conteo de ${depotLabel(order.depot)} (${result.counted} productos).` : "Recibido."}${result.costsPending ? ` El costo de ${result.costsPending} producto(s) quedó pendiente en el historial de la orden: lo carga un administrador, Gerencia o el jefe de depósito.` : ""}`); onReload(); }} />}
    </div>
  );
}

// 06/12: comprobantes de compra adjuntos a la orden. 11/12 (Felipe): cada orden GUARDA sus archivos (la OC, la factura,
// el remito, el presupuesto…) con su tipo, como Entregas guarda remito y guía: subir (botón o arrastrar), ver y descargar.
export function OrderDocuments({ supabase, orderId, updatedAt, supplier = "", title = "Archivos de la orden" }) {
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("factura");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => { let alive = true; listOrderDocuments(supabase, orderId).then((rows) => { if (alive) setDocs(rows); }); return () => { alive = false; }; }, [supabase, orderId, updatedAt, tick]);
  const open = async (doc, download = false) => {
    setError("");
    try { const url = await documentUrl(supabase, doc, { download }); if (url) window.open(url, "_blank", "noopener"); } catch (failure) { setError(failure.message || String(failure)); }
  };
  const upload = async (files) => {
    setBusy(true); setError("");
    try {
      for (const file of [...files].slice(0, 10)) {
        const result = await attachToOrder(supabase, { file, kind, orderId, supplier });
        if (result.warning) { setError(result.warning); break; }
      }
      setTick((value) => value + 1);
    } catch (failure) { setError(failure.message || String(failure)); }
    setBusy(false);
  };
  return (
    <>
      <h4>{title}</h4>
      <FileDrop onFiles={upload} disabled={busy} className="purchase-files">
        <div className="purchase-files-pick">
          <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo de archivo">{ATTACH_KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          <label className={`secondary purchase-files-button${busy ? " is-busy" : ""}`}><Paperclip size={15} /> {busy ? "Subiendo…" : "Adjuntar archivo"}<input type="file" accept="application/pdf,image/*" multiple hidden disabled={busy} onChange={(event) => { upload(event.target.files); event.target.value = ""; }} /></label>
          <span className="muted small recibos-soltar-tip">o arrastralo acá</span>
        </div>
        {docs.length === 0 ? <p className="muted small">Sin archivos todavía (PDF o foto, hasta 10 MB).</p> : (
          <ul className="purchase-events small">{docs.map((doc) => (
            <li key={doc.id}><Paperclip size={13} /> <b>{attachLabel(doc.doc_type)}</b> {doc.number || ""} {doc.file_name ? <span className="muted">· {doc.file_name}</span> : null} · {doc.created_by?.split("@")[0] || "—"} {day(doc.created_at)} {doc.storage_path ? <><button type="button" className="ghost small" onClick={() => open(doc)}>Ver</button><button type="button" className="ghost small" onClick={() => open(doc, true)}>Descargar</button></> : <span className="muted">(sin archivo)</span>}</li>
          ))}</ul>
        )}
      </FileDrop>
      {error && <p className="form-notice">{error}</p>}
    </>
  );
}

function ReceiveDialog({ supabase, who, order, items, onClose, onDone }) {
  const pendingItems = items.filter((item) => (Number(item.quantity) || 0) > (Number(item.received_qty) || 0));
  const [amounts, setAmounts] = useState(() => Object.fromEntries(pendingItems.map((item) => [item.id, String((Number(item.quantity) || 0) - (Number(item.received_qty) || 0))])));
  const canCount = order.depot === "vd" || order.depot === "mdq";
  const [toCount, setToCount] = useState(canCount);
  const [countAmounts, setCountAmounts] = useState({});
  const [latest, setLatest] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialogFocus(true, () => { if (!busy) onClose(); });
  const [error, setError] = useState("");
  useEffect(() => { if (canCount) loadLatestCounts(order.depot).then(setLatest).catch(() => setLatest([])); }, [order.depot, canCount]);
  const lastOf = (sku) => (latest || []).find((row) => normCode(row.sku) === normCode(sku)) || null;
  const confirm = async () => {
    setBusy(true); setError("");
    try {
      const receptions = pendingItems.map((item) => ({ item, qty: Number(amounts[item.id]) || 0 }));
      const adds = toCount ? pendingItems.filter((item) => item.sku).map((item) => {
        const last = lastOf(item.sku);
        const value = countAmounts[item.id] ?? (last && last.unit && item.unit && plain(last.unit) !== plain(item.unit) ? "" : amounts[item.id]);
        return { sku: item.sku, name: item.name, qty: Number(value) || 0, unit: last?.unit || item.unit };
      }) : [];
      onDone(await receive(supabase, order, items, receptions, adds, who));
    } catch (failure) { setError(failure.message || String(failure)); setBusy(false); }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Recibir mercadería">
      <div className="modal purchase-receive" ref={dialogRef}>
        <div className="purchase-head"><h3>Recibir mercadería · {order.supplier || order.number}</h3><button type="button" className="ghost" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></div>
        <p className="muted small">Poné lo que llegó ahora (si falta algo, queda «Recibida en parte»).</p>
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Llegó</th>{toCount && <th scope="col" className="num">Suma al conteo</th>}</tr></thead>
          <tbody>{pendingItems.map((item) => {
            const last = lastOf(item.sku);
            const differentUnit = last && last.unit && item.unit && plain(last.unit) !== plain(item.unit);
            return (
              <tr key={item.id}>
                <td data-label="Producto"><strong>{item.name || item.sku}</strong><br /><span className="muted small">Pedido {qty(item.quantity)} {item.unit} · recibido {qty(item.received_qty)}</span></td>
                <td data-label="Llegó" className="num"><input className="purchase-num" type="number" min="0" step="any" value={amounts[item.id] ?? ""} onChange={(event) => setAmounts((current) => ({ ...current, [item.id]: event.target.value }))} aria-label={`Llegó de ${item.name}`} /> <span className="muted small">{item.unit}</span></td>
                {toCount && <td data-label="Suma al conteo" className="num">{item.sku ? <>
                  <input className="purchase-num" type="number" min="0" step="any" value={countAmounts[item.id] ?? (differentUnit ? "" : amounts[item.id] ?? "")} onChange={(event) => setCountAmounts((current) => ({ ...current, [item.id]: event.target.value }))} aria-label={`Sumar al conteo ${item.name}`} /> <span className="muted small">{last?.unit || item.unit}</span>
                  <br /><span className="muted small">{latest === null ? "Leyendo conteo…" : last ? `Último conteo: ${qty(last.count)} ${last.unit}` : "Sin conteo previo"}</span>
                  {differentUnit && <><br /><span className="quote-warn small">El conteo va en {last.unit}: poné cuántos {last.unit} son.</span></>}
                </> : <span className="muted small">Sin SKU: no se suma</span>}</td>}
              </tr>
            );
          })}</tbody>
        </table></div>
        {canCount ? (
          <label className="purchase-paid"><input type="checkbox" checked={toCount} onChange={(event) => setToCount(event.target.checked)} /> ¿Sumamos esto al stock de conteo de <b>{depotLabel(order.depot)}</b>? {order.is_test ? <b>(práctica: solo se muestra, no se suma)</b> : "(queda como «Recepción de compra», con tu nombre y la hora)"}</label>
        ) : <p className="muted small">El depósito «Otro» no tiene conteo: solo se marca como recibido.</p>}
        {error && <p className="form-notice">No se pudo guardar: {error}</p>}
        <div className="purchase-actions">
          <button type="button" className="primary" disabled={busy} onClick={confirm}>{busy ? "Guardando…" : "Confirmar recepción"}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

/**
 * 11/12 (Felipe y Diego): «Recepción» PROVISORIA, para ver cómo sería el control de ingreso de mercadería (y decidir si
 * pasa a Expedición). Las órdenes pedidas con algo por llegar; se abre una y se carga, renglón por renglón, lo que
 * llegó, con botones grandes para el celular. Confirma por el MISMO camino que «Recibir mercadería» (no se suma al
 * conteo desde acá: eso sigue en la orden).
 */
function Reception({ supabase, who, flagged, onDone }) {
  const [openId, setOpenId] = useState("");
  const [amounts, setAmounts] = useState({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const waiting = flagged.filter(({ order, items }) => !["borrador", "cancelada"].includes(order.status) && items.some((item) => (Number(item.quantity) || 0) > (Number(item.received_qty) || 0)))
    .sort((a, b) => String(a.order.eta || "9999").localeCompare(String(b.order.eta || "9999")));
  const current = waiting.find(({ order }) => order.id === openId) || null;
  const pendingOf = (item) => Math.max(0, (Number(item.quantity) || 0) - (Number(item.received_qty) || 0));
  const value = (item) => (amounts[item.id] ?? "");
  const bump = (item, delta) => setAmounts((now) => ({ ...now, [item.id]: String(Math.max(0, (Number(now[item.id]) || 0) + delta)) }));
  const confirm = async () => {
    if (!current) return;
    const receptions = current.items.filter((item) => pendingOf(item) > 0).map((item) => ({ item, qty: Number(String(value(item)).replace(",", ".")) || 0 })).filter((row) => row.qty > 0);
    if (!receptions.length) { setNote("Cargá cuánto llegó de al menos un producto."); return; }
    setBusy(true); setNote("");
    try {
      const result = await receive(supabase, current.order, current.items, receptions, [], who);
      onDone(result.order, result.items);
      setAmounts({}); setOpenId("");
      setNote(`Recibido en la orden ${current.order.number || ""} de ${current.order.supplier}. ${result.order.status === "recibida_parcial" ? "Faltan cosas: la orden sigue abierta." : ""} Para sumar al conteo del depósito, abrí la orden.`);
    } catch (failure) { setNote(`No se pudo guardar: ${failure.message || failure}`); }
    setBusy(false);
  };
  return (
    <div className="purchase-reception">
      <p className="muted small">Vista de prueba para el ingreso de mercadería: elegí la orden y cargá lo que llegó, producto por producto. Si llegó de más o algo que no estaba pedido, anotalo en la orden. Es provisoria: sirve para decidir si este control pasa a Expedición.</p>
      {!current ? (waiting.length === 0 ? <p className="muted">No hay órdenes pedidas con mercadería por llegar.</p> : (
        <ul className="purchase-list">{waiting.map(({ order, items, ctb }) => (
          <li key={order.id}><button type="button" className="purchase-row" onClick={() => { setOpenId(order.id); setAmounts({}); setNote(""); }}>
            <span className="purchase-main"><strong>{order.supplier || "Sin proveedor"}</strong><span className="muted small">{[order.number, depotLabel(order.depot), ctb.label].filter(Boolean).join(" · ")}</span></span>
            <span className="purchase-eta small">{order.eta ? `Llega ${day(order.eta)}` : "Sin fecha"}<br /><span className="muted">{items.filter((item) => pendingOf(item) > 0).length} por llegar</span></span>
          </button></li>
        ))}</ul>
      )) : (
        <div className="purchase-reception-order">
          <div className="purchase-head"><h3>{current.order.supplier} {current.order.number ? `· ${current.order.number}` : ""}</h3><button type="button" className="ghost" onClick={() => setOpenId("")}>Volver</button></div>
          <ul className="purchase-reception-lines">{current.items.filter((item) => pendingOf(item) > 0).map((item) => (
            <li key={item.id}>
              <span><strong>{item.name || item.sku}</strong><br /><span className="muted small">{item.sku ? `${item.sku} · ` : ""}falta {qty(pendingOf(item))} {item.unit || ""}</span></span>
              <span className="purchase-stepper">
                <button type="button" className="secondary" aria-label={`Uno menos de ${item.name}`} onClick={() => bump(item, -1)}>−</button>
                <input className="purchase-num" inputMode="decimal" value={value(item)} onChange={(event) => setAmounts((now) => ({ ...now, [item.id]: event.target.value }))} placeholder="0" aria-label={`Llegó de ${item.name}`} />
                <button type="button" className="secondary" aria-label={`Uno más de ${item.name}`} onClick={() => bump(item, 1)}>+</button>
                <button type="button" className="ghost small" onClick={() => setAmounts((now) => ({ ...now, [item.id]: String(pendingOf(item)) }))}>Llegó todo</button>
              </span>
            </li>
          ))}</ul>
          <p><button type="button" className="primary" disabled={busy} onClick={confirm}>{busy ? "Guardando…" : "Confirmar lo que llegó"}</button></p>
        </div>
      )}
      {note && <p className="form-notice small" role="status">{note}</p>}
    </div>
  );
}
