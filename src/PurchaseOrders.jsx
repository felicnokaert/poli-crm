// Compras → Órdenes de compra (28/11, Felipe): qué estamos por recibir, si está pagada, si llegó, demora, desde dónde
// sale y por dónde viene. Al recibir, pregunta si se suma al conteo del depósito (app de conteo). Pago y llegada van
// por separado: a veces se paga y no llega.
import { useEffect, useMemo, useState } from "react";
import { Camera, FileUp, GraduationCap, PackageCheck, Paperclip, Plus, Search, Trash2, X } from "lucide-react";
import { searchVariants } from "./QuoteBuilder.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { DEPOTS, ORDER_STATUSES, PRACTICE_ORDER, PRACTICE_STEPS, depotLabel, invoiceFlags, isOpen, orderFlags, orderProgress, orderTotal, practiceEta, statusLabel } from "./purchase-orders.mjs";
import { addItem, createOrder, deleteTestOrder, listEvents, listOrders, loadLatestCounts, receive, removeItem, resolveInvoiceDifferences, saveCostTaxes, updateItem, updateOrder } from "./purchase-store.js";
import { IvaSelect, OrderTaxesPanel } from "./CostTaxes.jsx";
import { normalizeLineTaxes } from "./cost-taxes.mjs";
import { normCode } from "./quote-stock.mjs";
import ReadSupplierDoc from "./ReadSupplierDoc.jsx";
import CompareInvoice from "./CompareInvoice.jsx";
import PurchaseVoucher from "./PurchaseVoucher.jsx";
import { documentUrl, listOrderDocuments } from "./purchase-voucher-data.js";
import { ClientMemory } from "./ClientMemory.jsx";
import { useDialogFocus } from "./use-dialog-focus.js";

const qty = (value) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(Number(value) || 0);
const money = (value, currency) => (currency === "ARS" ? `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}` : `USD ${(Number(value) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// 05/12: «Revisar factura» = factura confirmada con diferencias sin resolver, o pagada/recibida sin factura del proveedor.
const VIEWS = [["abiertas", "Abiertas"], ["atrasadas", "Atrasadas"], ["pagadas", "Pagadas sin recibir"], ["factura", "Revisar factura"], ["todas", "Todas"]];
const INVOICE_FLAGS = new Set(["factura-diferencias", "sin-factura"]);
const EVENT_TEXT = { creada: "Creó la orden", editada: "Editó", recibida: "Recibió mercadería", factura: "Comparó la factura del proveedor", "factura-resuelta": "Dio por resueltas las diferencias de la factura" };

export function useOrders(supabase) {
  const [state, setState] = useState({ orders: [], items: [], costsVisible: false, loading: true, error: "" });
  const reload = async () => {
    try { const data = await listOrders(supabase); setState({ ...data, loading: false, error: "" }); }
    catch (failure) { setState((current) => ({ ...current, loading: false, error: failure.message || String(failure) })); }
  };
  useEffect(() => { if (supabase) reload(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, setState, reload];
}

export default function PurchaseOrders({ supabase, who = "", data, canRead = true, canCompare = true }) {
  const [state, setState, reload] = data;
  const [view, setView] = useState("abiertas");
  const [text, setText] = useState("");
  const [openId, setOpenId] = useState("");
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [voucher, setVoucher] = useState(false);
  const itemsOf = (id) => state.items.filter((item) => item.order_id === id);
  const flagged = useMemo(() => state.orders.map((order) => ({ order, flags: [...orderFlags(order), ...invoiceFlags(order, (state.invoiceEvents || []).filter((row) => row.order_id === order.id))], items: state.items.filter((item) => item.order_id === order.id) })), [state]);
  const counts = useMemo(() => ({
    abiertas: flagged.filter(({ order }) => isOpen(order)).length,
    atrasadas: flagged.filter(({ flags }) => flags.some((flag) => flag.id === "atrasada")).length,
    pagadas: flagged.filter(({ flags }) => flags.some((flag) => flag.id === "pagada-sin-recibir")).length,
    factura: flagged.filter(({ flags }) => flags.some((flag) => INVOICE_FLAGS.has(flag.id))).length,
    todas: flagged.length,
  }), [flagged]);
  const list = useMemo(() => {
    const words = plain(text.trim());
    return flagged.filter(({ order, flags, items }) => (view === "todas" || (view === "abiertas" && isOpen(order)) || (view === "atrasadas" && flags.some((flag) => flag.id === "atrasada")) || (view === "pagadas" && flags.some((flag) => flag.id === "pagada-sin-recibir")) || (view === "factura" && flags.some((flag) => INVOICE_FLAGS.has(flag.id))))
      && (!words || plain(`${order.number} ${order.supplier} ${order.origin} ${order.carrier} ${items.map((item) => `${item.sku} ${item.name}`).join(" ")}`).includes(words)))
      .sort((a, b) => String(a.order.eta || "9999").localeCompare(String(b.order.eta || "9999")));
  }, [flagged, view, text]);
  const paged = usePaged(list, 20, `${view}|${text}`);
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
      {/* 06/12 (Felipe): un solo botón grande para NUESTROS comprobantes de compra (factura, ticket, remito): la IA dice
          si es mercadería (compara con la orden y suma stock), gasto o servicio (va a Gastos). */}
      {canRead && <button type="button" className="primary purchase-voucher-cta" onClick={() => setVoucher((value) => !value)} aria-expanded={voucher}><Camera size={20} /> Subir comprobante de compra<span className="small">Factura, ticket o remito: foto o archivo</span></button>}
      {voucher && <PurchaseVoucher supabase={supabase} who={who} data={data} onClose={() => setVoucher(false)} />}
      <div className="purchase-head">
        <h2>Órdenes de compra</h2>
        <span className="purchase-actions">
          <button type="button" className="primary" onClick={newOrder}><Plus size={16} /> Nueva orden</button>
          {canRead && <button type="button" className="secondary" onClick={() => setReading((value) => !value)}><FileUp size={16} /> Leer documento del proveedor</button>}
          <button type="button" className="ghost" onClick={newPractice} title="Crea una orden de PRÁCTICA: no suma al stock ni cambia costos"><GraduationCap size={16} /> Practicar</button>
        </span>
      </div>
      {reading && <ReadSupplierDoc supabase={supabase} costsVisible={Boolean(state.costsVisible)} onClose={() => setReading(false)} onCreated={(order, items) => {
        setState((current) => ({ ...current, orders: [order, ...current.orders], items: [...current.items, ...hideCosts(items)] }));
        setReading(false); setView("abiertas"); setOpenId(order.id); setMessage("Orden creada en borrador con lo que leyó la IA: revisala.");
      }} />}
      {/* 02/12 (Felipe: «los módulos que me dijiste no están»): estaban, pero «Comparar con la factura» y «Recibir
          mercadería» viven DENTRO de cada orden. Esta guía dice dónde está cada cosa. */}
      {/* 4/12 (QA): la ayuda va plegada para que la lista de órdenes quede arriba en el celular. */}
      <details className="purchase-practice-help">
        <summary>¿Qué se puede hacer acá y cómo practicar?</summary>
        <ul className="purchase-guia small" aria-label="Qué se puede hacer en Compras">
          <li><b>Subir comprobante de compra</b>: foto o PDF de una factura, ticket o remito nuestro. Si es mercadería la compara con la orden (coincide, llegó parcial, falta, sobra) y al confirmar suma stock; si es un gasto (nafta, ropa…) o un servicio, lo guarda en Gastos.</li>
          <li><b>Leer documento del proveedor</b>: subís la factura o el pedido y arma la orden en borrador (botón de arriba).</li>
          <li><b>Comparar con la factura</b>: abrí una orden con productos → botón «Comparar con la factura».</li>
          <li><b>Recibir mercadería</b>: abrí una orden con algo pendiente → botón «Recibir mercadería» (suma al stock).</li>
          <li><b>Practicar</b>: crea una orden de prueba que no toca stock ni costos (botón de arriba).</li>
        </ul>
        <p className="small"><b>Cómo practicar</b></p>
        <ol className="small">{PRACTICE_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
      </details>
      <div className="purchase-views" role="tablist" aria-label="Órdenes">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={`purchase-view${view === id ? " selected" : ""}${(id === "atrasadas" || id === "factura") && counts[id] ? " is-alerta" : ""}`} onClick={() => setView(id)}>
            {label} <b>{counts[id] || 0}</b>
          </button>
        ))}
      </div>
      <label className="search purchase-buscar"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar orden" aria-label="Buscar por proveedor, número de orden o producto" /></label>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Cargando…</p> : list.length === 0 ? (
        <p className="muted">{state.orders.length ? "No hay órdenes con ese filtro." : "Todavía no hay órdenes. Tocá «Nueva orden»."}</p>
      ) : (
        <ul className="purchase-list">
          {paged.rows.map(({ order, flags, items }) => {
            const progress = orderProgress(items);
            const open = openId === order.id;
            return (
              <li key={order.id} className={open ? "is-open" : ""}>
                <button type="button" className="purchase-row" onClick={() => setOpenId(open ? "" : order.id)} aria-expanded={open}>
                  <span className="purchase-main"><strong>{order.is_test ? <span className="purchasing-chip is-bajo">PRUEBA</span> : null} {order.supplier || "Sin proveedor"}</strong><span className="muted small">{[order.number, depotLabel(order.depot)].filter(Boolean).join(" · ") || "Sin número"}</span></span>
                  <span className="purchase-meta">
                    <span className={`purchase-status st-${order.status}`}>{statusLabel(order.status)}</span>
                    {order.paid ? <span className="purchasing-chip is-ok">Pagada</span> : <span className="purchasing-chip">Sin pagar</span>}
                    {flags.filter((flag) => flag.id !== "pagada-sin-recibir").map((flag) => <span key={flag.id} className={`purchasing-chip ${flag.tone === "danger" ? "is-sin-stock" : "is-bajo"}`}>{flag.text}</span>)}
                  </span>
                  <span className="purchase-eta small">{order.eta ? `Llega ${day(order.eta)}` : "Sin fecha"}<br /><span className="muted">{items.length} producto{items.length === 1 ? "" : "s"}{progress.ordered ? ` · ${progress.pct} % recibido` : ""}</span></span>
                </button>
                {open && <OrderDetail taxesReady={state.taxesReady !== false} invoiceFlag={flags.find((flag) => flag.id === "factura-diferencias") || null} onInvoiceEvent={addInvoiceEvent} canCompare={canCompare} supabase={supabase} who={who} costsVisible={Boolean(state.costsVisible)} order={order} items={itemsOf(order.id)} onOrder={replaceOrder} onItems={(rows) => replaceItems(order.id, rows)} onReload={reload} onDeleted={() => { dropOrder(order.id); setOpenId(""); setMessage("Orden de práctica borrada."); }} />}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > 20 && <Pager paged={paged} label="órdenes" />}
      {message && <p className="form-notice">{message}</p>}
    </section>
  );
}

// costsVisible (03/12): solo administradores, Gerencia, Jefe de depósito o permiso «costos». El resto de Compras arma y
// recibe la orden (proveedor, cantidades, estado) sin ver costos; la base tampoco se los devuelve.
function OrderDetail({ taxesReady = true, invoiceFlag = null, onInvoiceEvent = null, canCompare = true, supabase, who, costsVisible = false, order, items, onOrder, onItems, onReload, onDeleted }) {
  const [draft, setDraft] = useState(order);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [events, setEvents] = useState(null);
  const [receiving, setReceiving] = useState(false);
  const [comparing, setComparing] = useState(false);
  useEffect(() => { setDraft(order); }, [order]);
  useEffect(() => { listEvents(supabase, order.id).then(setEvents).catch(() => setEvents([])); }, [supabase, order.id, order.updated_at]);
  useEffect(() => {
    if (search.trim().length < 2) { setResults([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => searchVariants(supabase, search).then((rows) => { if (alive) setResults(rows); }).catch(() => {}), 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, search]);
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const dirty = ["supplier", "company", "depot", "status", "paid", "paid_at", "payment_ref", "invoice_ref", "ordered_at", "eta", "origin", "carrier", "tracking", "currency", "notes"].some((key) => String(draft[key] ?? "") !== String(order[key] ?? ""));
  const save = async () => {
    setSaving(true); setMessage("");
    try {
      const next = { ...draft };
      if (next.paid && !next.paid_at) next.paid_at = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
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
      <div className="purchase-actions purchase-actions-top">
        {items.length > 0 && pending && order.status !== "cancelada" && <button type="button" className="primary" onClick={() => setReceiving(true)}><PackageCheck size={16} /> Recibir mercadería</button>}
        {canCompare && items.length > 0 && <button type="button" className="secondary" onClick={() => setComparing((value) => !value)}>Comparar con la factura</button>}
      </div>
      {invoiceFlag && (
        <div className="form-notice purchase-practice" role="status">
          <span><b>La factura del proveedor quedó con diferencias:</b> {invoiceFlag.diffs.slice(0, 4).join(" · ")}{invoiceFlag.diffs.length > 4 ? ` y ${invoiceFlag.diffs.length - 4} más` : ""}. Reclamale al proveedor (nota de crédito) o compensá la orden.</span>
          <button type="button" className="secondary" onClick={resolveDiffs}>Ya se resolvió</button>
        </div>
      )}
      {comparing && <CompareInvoice supabase={supabase} costsVisible={costsVisible} order={order} items={items} onItems={onItems} onOrder={onOrder} onInvoiceEvent={onInvoiceEvent} onClose={() => setComparing(false)} />}
      <h4>Pedido</h4>
      <div className="purchase-form">
        <label>Proveedor<input value={draft.supplier || ""} onChange={set("supplier")} placeholder="Nombre del proveedor" /></label>
        <label>Empresa que compra<input value={draft.company || ""} onChange={set("company")} placeholder="POLIPLAST, POLIOCHO…" /></label>
        <label>Depósito destino<select value={draft.depot} onChange={set("depot")}>{DEPOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Estado<select value={draft.status} onChange={set("status")}>{ORDER_STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Fecha del pedido<input type="date" value={draft.ordered_at || ""} onChange={set("ordered_at")} /></label>
        <label>Llega aprox.<input type="date" value={draft.eta || ""} onChange={set("eta")} /></label>
        <label>Moneda<select value={draft.currency} onChange={set("currency")}><option value="USD">USD</option><option value="ARS">Pesos</option></select></label>
      </div>
      <h4>Pago</h4>
      <div className="purchase-form">
        <label className="purchase-paid"><input type="checkbox" checked={Boolean(draft.paid)} onChange={set("paid")} /> Pagada</label>
        {draft.paid && <label>Fecha de pago<input type="date" value={draft.paid_at || ""} onChange={set("paid_at")} /></label>}
        {draft.paid && <label>Referencia del pago<input value={draft.payment_ref || ""} onChange={set("payment_ref")} placeholder="Transferencia, cheque…" /></label>}
        <label>Factura del proveedor<input value={draft.invoice_ref || ""} onChange={set("invoice_ref")} placeholder="Número de comprobante" /></label>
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

      <OrderDocuments supabase={supabase} orderId={order.id} updatedAt={order.updated_at} />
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

// 06/12: comprobantes de compra adjuntos a la orden (los que se subieron con «Subir comprobante de compra»).
function OrderDocuments({ supabase, orderId, updatedAt }) {
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => { let alive = true; listOrderDocuments(supabase, orderId).then((rows) => { if (alive) setDocs(rows); }); return () => { alive = false; }; }, [supabase, orderId, updatedAt]);
  if (!docs.length) return null;
  const open = async (doc) => {
    setError("");
    try { const url = await documentUrl(supabase, doc); if (url) window.open(url, "_blank", "noopener"); } catch (failure) { setError(failure.message || String(failure)); }
  };
  return (
    <>
      <h4>Comprobantes adjuntos</h4>
      <ul className="purchase-events small">{docs.map((doc) => (
        <li key={doc.id}><Paperclip size={13} /> {doc.doc_type === "ticket" ? "Ticket" : doc.doc_type === "remito" ? "Remito" : "Factura"} {doc.number || ""} · {doc.created_by?.split("@")[0] || "—"} {day(doc.created_at)} {doc.storage_path ? <button type="button" className="ghost small" onClick={() => open(doc)}>Ver</button> : <span className="muted">(sin archivo)</span>}</li>
      ))}</ul>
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
