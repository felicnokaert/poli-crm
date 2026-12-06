// Compras → «Importación» (7/12, Felipe: la planilla «Solicitud de Compras Importación» que Juan arma a mano, «que sea
// automático»). Se escribe solo el SKU, el nombre o el link de Mercado Libre; foto, descripción, link de nuestra
// publicación, cantidad sugerida (la de «Qué comprar»), ventas de 30 días, stock, estado y fecha de ingreso (por la
// orden de compra vinculada) se completan solos. Lógica pura en src/purchase-import.mjs, lecturas en
// src/purchase-import-data.js y guardado en lib/purchase-import.mjs. Nunca le manda nada a un proveedor.
import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { buildNeeds } from "./purchase-needs.mjs";
import { searchVariants } from "./quote-catalog.js";
import { printHtml } from "./print-inline.mjs";
import { IMPORT_STATES, buildImportRows, candidateOrders, filterImportRows, importCsv, importPrintHtml, parseMlLink, parsePasted, parseQuickInput, stateLabel, statusCounts } from "./purchase-import.mjs";
import { importCall, loadImportEnrichment } from "./purchase-import-data.js";

const qty = (value) => (value == null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(value));
const fmtDay = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : "");
const TONE = { solicitud: "", cotizando: "is-bajo", pedido: "is-negativo", en_camino: "is-bajo", ingresado: "is-ok" };

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

// Caja única: SKU, nombre o link de ML, con sugerencias del catálogo del cotizador.
function AddForm({ supabase, onAdd, busy }) {
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [picked, setPicked] = useState(null);
  const [options, setOptions] = useState([]);
  const timer = useRef(null);
  const ml = useMemo(() => parseMlLink(text), [text]);
  const isLink = Boolean(ml) && /mercadoli[bv]re|^MLA-?\d/i.test(text.trim());
  useEffect(() => {
    clearTimeout(timer.current);
    if (!supabase || picked || isLink || text.trim().length < 3) { setOptions([]); return undefined; }
    timer.current = setTimeout(async () => {
      try { setOptions((await searchVariants(supabase, text)).slice(0, 8)); } catch { setOptions([]); }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [text, picked, isLink, supabase]);
  const submit = async (event) => {
    event.preventDefault();
    const base = picked ? { sku: picked.sku, name: "" } : parseQuickInput(text);
    if (!base.sku && !base.name && !base.mlUrl) return;
    const ok = await onAdd({ ...base, qty: amount, notes });
    if (ok) { setText(""); setAmount(""); setNotes(""); setPicked(null); setOptions([]); }
  };
  return (
    <form className="import-add" onSubmit={submit}>
      <div className="import-add-main">
        <label className="import-field import-add-what">
          <span>SKU, nombre o link de Mercado Libre</span>
          <input value={text} onChange={(event) => { setText(event.target.value); setPicked(null); }} placeholder="Ej.: PM253-2-1, «Silicona 40 Shore» o el link de la publicación" aria-label="SKU, nombre o link de Mercado Libre" autoComplete="off" />
        </label>
        {options.length ? (
          <ul className="import-options" role="listbox" aria-label="Productos del catálogo">
            {options.map((option) => (
              <li key={option.id}><button type="button" role="option" aria-selected="false" onClick={() => { setPicked(option); setText(`${option.sku} · ${option.name}`); setOptions([]); }}><strong>{option.sku}</strong> {option.name}</button></li>
            ))}
          </ul>
        ) : null}
        <p className="muted small import-add-hint">
          {picked ? `Del catálogo: ${picked.sku}. La foto, la descripción y la publicación de ML se completan solas.`
            : isLink ? (ml.kind === "catalog" ? `Página de catálogo de Mercado Libre${ml.title ? `: «${ml.title}»` : ""}. Se guarda como referencia.` : `Publicación ${ml.id}${ml.title ? ` · «${ml.title}»` : ""}. Si es nuestra, se completa con su SKU y foto; si es de otro vendedor, queda como link de referencia.`)
            : text.trim() ? (parseQuickInput(text).sku ? `SKU ${parseQuickInput(text).sku}.` : "Producto sin SKU: se puede sumar igual y cargarle el SKU después.") : "Escribí y elegí del catálogo, o pegá el link. Producto nuevo sin SKU: escribí el nombre."}
        </p>
      </div>
      <label className="import-field import-add-qty"><span>Cantidad</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="Si no hay ventas" aria-label="Cantidad" /></label>
      <label className="import-field import-add-notes"><span>Nota</span><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ej.: con certificado FDA" aria-label="Nota" /></label>
      <button type="submit" className="primary" disabled={busy || !text.trim()}>{busy ? "Guardando…" : "Sumar"}</button>
    </form>
  );
}

function PasteForm({ onBulk, busy }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => parsePasted(text), [text]);
  return (
    <details className="import-paste">
      <summary className="small">Pegar desde la planilla</summary>
      <p className="muted small">Copiá las filas de la planilla (SKU, Descripción, Imagen, Cantidad, Link ML, Estado, Fecha de ingreso) y pegalas acá. Cada celda se reconoce sola; la foto no hace falta.</p>
      <textarea rows={4} value={text} onChange={(event) => setText(event.target.value)} aria-label="Filas de la planilla" />
      <button type="button" className="secondary" disabled={busy || !parsed.length} onClick={async () => { if (await onBulk(parsed)) setText(""); }}>{parsed.length ? `Sumar ${parsed.length} ${parsed.length === 1 ? "producto" : "productos"}` : "Sumar"}</button>
    </details>
  );
}

function EditRow({ row, orders, items, onSave, onRemove, onCancel, busy }) {
  const [form, setForm] = useState({ sku: row.sku || "", name: row.name || "", mlUrl: row.mlUrl || "", qty: row.qty ?? "", notes: row.notes || "", status: row.status || "solicitud", orderId: row.orderId || "", ingreso: row.ingreso || "" });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const { matching, rest } = useMemo(() => candidateOrders({ sku: form.sku }, { orders, items }), [form.sku, orders, items]);
  const label = (order) => `${order.number || "OC"} · ${order.supplier || "sin proveedor"} · ${order.status}`;
  return (
    <div className="import-edit">
      <div className="import-edit-grid">
        <label className="import-field"><span>SKU</span><input value={form.sku} onChange={set("sku")} placeholder="sin SKU" /></label>
        <label className="import-field"><span>Descripción</span><input value={form.name} onChange={set("name")} placeholder={row.displayName || "Se completa sola"} /></label>
        <label className="import-field"><span>Link de Mercado Libre</span><input value={form.mlUrl} onChange={set("mlUrl")} placeholder="Opcional" /></label>
        <label className="import-field"><span>Cantidad (a mano)</span><input value={form.qty} onChange={set("qty")} inputMode="decimal" placeholder={row.suggestion.auto != null ? `Qué comprar: ${row.suggestion.auto}` : ""} /></label>
        <label className="import-field"><span>Orden de compra</span>
          <select value={form.orderId} onChange={set("orderId")}>
            <option value="">Sin orden</option>
            {matching.length ? <optgroup label="Tienen este SKU">{matching.map((order) => <option key={order.id} value={order.id}>{label(order)}</option>)}</optgroup> : null}
            <optgroup label="Otras órdenes">{rest.slice(0, 60).map((order) => <option key={order.id} value={order.id}>{label(order)}</option>)}</optgroup>
          </select>
        </label>
        <label className="import-field"><span>Estado</span>
          <select value={form.orderId ? "" : form.status} onChange={set("status")} disabled={Boolean(form.orderId)}>
            {form.orderId ? <option value="">Lo dice la orden</option> : null}
            {IMPORT_STATES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
          </select>
        </label>
        {!form.orderId ? <label className="import-field"><span>Fecha de ingreso</span><input type="date" value={form.ingreso} onChange={set("ingreso")} /></label> : null}
        <label className="import-field import-edit-notes"><span>Notas</span><input value={form.notes} onChange={set("notes")} /></label>
      </div>
      <div className="import-edit-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => onSave({ ...form, id: row.id })}>Guardar</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
        <button type="button" className="danger-link" disabled={busy} onClick={() => { if (window.confirm(`¿Borrar «${row.displayName || row.sku}» de la lista?`)) onRemove(row.id); }}>Borrar</button>
      </div>
    </div>
  );
}

function StatusCell({ row, onLink }) {
  const eff = row.effective;
  return (
    <>
      <span className={`purchasing-chip ${TONE[eff.status] || ""}`}>{stateLabel(eff.status)}</span>
      {eff.order ? <><br /><span className="muted small">{eff.order.number || "Orden"}{eff.order.supplier ? ` · ${eff.order.supplier}` : ""}{eff.partialText ? ` · ${eff.partialText}` : ""}</span></> : null}
      {eff.ingreso ? <><br /><span className="small">Ingresó {fmtDay(eff.ingreso)}</span><span className="muted small"> ({eff.ingresoSource})</span></> : null}
      {eff.orderMissing ? <><br /><span className="muted small">La orden vinculada ya no está</span></> : null}
      {eff.orderCancelled ? <><br /><span className="muted small">La orden se canceló</span></> : null}
      {!eff.order && row.linkable ? <><br /><button type="button" className="ghost import-link" onClick={() => onLink(row, row.linkable)}>¿Es la {row.linkable.number || "orden"}? Vincular</button></> : null}
    </>
  );
}

export default function PurchaseImport({ supabase = null, ordersData = null, book = [], fetcher }) {
  const [orderState] = ordersData || [{ orders: [], items: [], loading: false }];
  const call = (body) => importCall(body, fetcher);
  const [list, setList] = useState({ loading: true, error: "", items: [] });
  const [extra, setExtra] = useState({ loading: true, data: null });
  const [text, setText] = useState("");
  const [status, setStatus] = useState("abiertas");
  const [onlyNoSku, setOnlyNoSku] = useState(false);
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const needsCache = useRef(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try { const data = await call({ op: "list" }); if (alive) setList({ loading: false, error: "", items: data.items || [] }); }
      catch (failure) { if (alive) setList({ loading: false, error: failure?.message || String(failure), items: [] }); }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const enrichKey = list.items.map((item) => `${item.sku}|${item.mlId}|${item.orderId}`).join(",");
  useEffect(() => {
    if (!supabase || list.loading) return undefined;
    let alive = true;
    (async () => {
      const data = await loadImportEnrichment(supabase, list.items, { needsData: needsCache.current });
      needsCache.current = data.needsData || needsCache.current;
      if (alive) setExtra({ loading: false, data });
    })();
    return () => { alive = false; };
  }, [supabase, list.loading, enrichKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const orders = orderState.orders || [];
  const items = orderState.items || [];
  const needsBySku = useMemo(() => {
    const data = extra.data?.needsData;
    if (!data) return new Map();
    const rows = buildNeeds({ lines: data.lines, names: data.names, contabilium: data.contabilium, counts: data.counts, orders, items, book, skuConfig: data.skuConfig, kits: data.kits, production: data.production });
    return new Map(rows.map((row) => [row.code, row]));
  }, [extra.data, orders, items, book]);
  const rows = useMemo(() => buildImportRows(list.items, { ...(extra.data || {}), needsBySku, orders, items, events: extra.data?.events || [] })
    .map((row) => ({ ...row, linkable: !row.orderId && row.sku ? candidateOrders(row, { orders, items }).matching.find((order) => String(order.created_at || order.updated_at || "") >= String(row.createdAt || "").slice(0, 10)) || null : null })),
  [list.items, extra.data, needsBySku, orders, items]);
  const counts = useMemo(() => statusCounts(rows), [rows]);
  const filtered = useMemo(() => filterImportRows(rows, { status, text, onlyNoSku }), [rows, status, text, onlyNoSku]);
  const paged = usePaged(filtered, 25, `${status}|${text}|${onlyNoSku}`);

  const save = async (body, done) => {
    setBusy(true); setMessage("");
    try { const data = await call(body); setList((current) => ({ ...current, items: data.items || current.items })); done?.(data); return true; }
    catch (failure) { setMessage(`No se pudo guardar: ${failure?.message || failure}`); return false; }
    finally { setBusy(false); }
  };
  const add = (input) => save({ op: "save", item: input }, () => setMessage("Sumado a la lista."));
  const bulk = (entries) => save({ op: "bulk", items: entries }, (data) => setMessage(`Sumados ${data.saved?.length || 0} productos.${data.errors?.length ? ` ${data.errors.length} filas no se pudieron leer.` : ""}`));
  const edit = (input) => save({ op: "save", item: input }, () => setEditing(""));
  const remove = (id) => save({ op: "remove", id }, () => setEditing(""));
  const link = (row, order) => save({ op: "save", item: { ...row, sku: row.sku, name: row.name, mlUrl: row.mlUrl, orderId: order.id } }, () => setMessage(`Vinculada con ${order.number || "la orden"}: el estado y la fecha de ingreso salen de ahí.`));

  if (!supabase) return null;
  return (
    <div className="content-stack purchasing">
      <section className="panel">
        <span className="eyebrow">Compras</span>
        <h2>Importación</h2>
        <p className="muted small">La lista de lo que queremos traer (la planilla «Solicitud de compras importación»). Escribí el SKU, el nombre o pegá el link de Mercado Libre: la foto, la descripción, nuestra publicación que más vende, la cantidad sugerida (la de «Qué comprar» si el producto ya se vende), las ventas de 30 días y el stock se completan solos. Vinculada a una orden de compra, el estado y la fecha de ingreso salen de la orden cuando se recibe la mercadería. Nada se le manda al proveedor: el CSV y la hoja para imprimir van sin precios.</p>
        <AddForm supabase={supabase} onAdd={add} busy={busy} />
        <PasteForm onBulk={bulk} busy={busy} />
        {message ? <p className="form-notice" role="status">{message}</p> : null}
        <div className="segmented import-states" role="group" aria-label="Estado">
          {[["abiertas", "Abiertas", counts.abiertas], ...IMPORT_STATES.map(([id, label]) => [id, label, counts[id]]), ["", "Todas", rows.length]].map(([id, label, count]) => (
            <button key={id || "todas"} type="button" aria-pressed={status === id} className={status === id ? "selected" : ""} onClick={() => setStatus(id)}>{label} <span className="import-count">{count || 0}</span></button>
          ))}
        </div>
        <div className="billing-filters">
          <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="SKU, producto, nota u orden" aria-label="Buscar en la lista" /></label>
          <label className="check-inline small"><input type="checkbox" checked={onlyNoSku} onChange={(event) => setOnlyNoSku(event.target.checked)} /> Solo sin SKU ({counts.sinSku || 0})</label>
          <button type="button" className="secondary" disabled={!filtered.length} onClick={() => download(importCsv(filtered), "solicitud-importacion.csv")}>Descargar CSV</button>
          <button type="button" className="secondary" disabled={!filtered.length} onClick={() => printHtml(importPrintHtml(filtered))}>Imprimir</button>
        </div>
        {list.error ? <p className="form-notice">No se pudo leer la lista: {list.error}</p> : list.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : filtered.length === 0 ? <p className="muted">{list.items.length ? "Nada con esos filtros." : "Todavía no hay solicitudes. Sumá la primera arriba o pegá las filas de la planilla."}</p> : (
          <div className="table-scroll"><table className="billing-table import-table">
            <thead><tr><th scope="col">Foto</th><th scope="col">Producto</th><th scope="col" className="num">Vendió 30 d</th><th scope="col" className="num">Stock</th><th scope="col" className="num">Cantidad sugerida</th><th scope="col">Estado</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.id} className="import-row">
                <td data-label="Foto" className="import-photo">{row.photo ? <img src={row.photo} alt="" loading="lazy" title={`Foto: ${row.photoSource}`} /> : <span className="import-nophoto" aria-hidden="true">—</span>}</td>
                <td data-label="Producto">
                  {row.sku ? <strong>{row.sku}</strong> : <span className="purchasing-chip is-negativo">sin SKU</span>}
                  {row.sku && !row.inCatalog ? <span className="muted small"> · no está en el catálogo</span> : null}
                  <br /><span>{row.displayName || <span className="muted">Sin descripción</span>}</span>
                  {row.notes ? <><br /><span className="muted small">{row.notes}</span></> : null}
                  <span className="import-links small">
                    {row.ourUrl ? <a href={row.ourUrl} target="_blank" rel="noreferrer">Nuestra publicación{row.ourSold != null ? ` (${qty(row.ourSold)} vendidas)` : ""}</a> : null}
                    {row.competitorUrl ? <a href={row.competitorUrl} target="_blank" rel="noreferrer">{row.catalogPage ? "Catálogo de ML" : "Publicación de otro vendedor"}{row.competitorTitle ? `: ${row.competitorTitle}` : ""}</a> : null}
                  </span>
                  {editing === row.id ? <EditRow row={row} orders={orders} items={items} onSave={edit} onRemove={remove} onCancel={() => setEditing("")} busy={busy} /> : null}
                </td>
                <td data-label="Vendió 30 d" className="num">{extra.loading ? "…" : qty(row.sold30)}</td>
                <td data-label="Stock" className="num">{extra.loading ? "…" : qty(row.stock)}</td>
                <td data-label="Cantidad sugerida" className="num"><strong>{qty(row.suggestion.qty)}</strong><br /><span className="muted small">{row.suggestion.covered && row.suggestion.manual == null ? "cubierto (Qué comprar)" : row.suggestion.source}</span>{row.suggestion.manual != null && row.suggestion.auto != null && row.suggestion.manual !== row.suggestion.auto ? <><br /><span className="muted small">Qué comprar: {qty(row.suggestion.auto)}</span></> : null}</td>
                <td data-label="Estado"><StatusCell row={row} onLink={link} /></td>
                <td data-label="" className="num">{editing === row.id ? null : <button type="button" className="secondary" onClick={() => setEditing(row.id)}>Editar</button>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="productos" />
        {extra.data?.problems?.length ? (
          <details className="needs-missing"><summary className="small">No se pudo leer todo ({extra.data.problems.length})</summary><ul className="small">{extra.data.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></details>
        ) : null}
      </section>
    </div>
  );
}
