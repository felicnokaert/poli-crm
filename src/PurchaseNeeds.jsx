// Compras → «Qué comprar» (7/12, Felipe: «mejor que el MRP de Odoo, NetSuite o MRPeasy»). Pronóstico de ventas reales,
// material de Producción, stock, lo ya pedido y el plazo real de cada proveedor → qué pedir, cuánto y a quién.
// «Armar orden de compra borrador» crea la orden en Compras como BORRADOR (no se le manda nada al proveedor).
// Lógica pura en src/purchase-needs.mjs; lecturas en src/purchase-needs-data.js.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { incomingByCode } from "./purchase-orders.mjs";
import { addItem, createOrder } from "./purchase-store.js";
import { URGENCY, buildNeeds, toOrder, draftOrder, forecastAccuracy, groupBySupplier, missingData, urgencyLabel } from "./purchase-needs.mjs";
import { loadPurchaseNeedsData } from "./purchase-needs-data.js";

const qty = (value) => (value == null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 }).format(value));
const money = (value, currency) => `${currency === "ARS" ? "$" : "USD"} ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;
const day = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthName = (ym = "") => MONTHS[Number(ym.slice(5, 7)) - 1] || ym;
const TONE = { rojo: "sin-stock", naranja: "bajo", verde: "ok", revisar: "negativo" };

function UrgencyChip({ row }) {
  return <span className={`purchasing-chip is-${TONE[row.urgency]}`} title={row.stockoutDay && row.urgency === "rojo" ? `Se acaba el ${day(row.stockoutDay)}; un pedido de hoy llega el ${day(row.arrivalDay)}` : ""}>{urgencyLabel(row.urgency)}</span>;
}

function Why({ row }) {
  const parts = [`Vende ${qty(row.perMonth)}/mes (90 días: ${qty(row.rate90)}, 180 días: ${qty(row.rate180)})`];
  if (row.season) parts.push(`estacionalidad ×${String(row.season).replace(".", ",")} (lo que se vendió en estas fechas el año pasado)`);
  if (row.spike) parts.push(`se recortó un pico de ${qty(row.spike.units)} el ${day(row.spike.day)}`);
  if (row.fromKits.length) parts.push(`incluye lo que usan los kits ${row.fromKits.join(", ")}`);
  if (row.production) parts.push(`Producción necesita ${qty(row.production.qty)} (${row.production.jobs.join(", ")})`);
  parts.push(`stock ${qty(row.stock)} (${row.stockSource})`);
  if (row.incoming) parts.push(`en camino ${qty(row.incoming)} (${row.incomingOrders.join(", ")}${row.incomingEta ? `, llega ${day(row.incomingEta)}` : ""})`);
  parts.push(`plazo ${row.leadDays} días (${row.leadSource})`);
  parts.push(`stock de seguridad ${qty(row.safety)} (${row.safetySource})`);
  if (row.pack) parts.push(`bulto de ${row.pack} (${row.packSource})`);
  return <p className="muted small needs-why">{parts.join(" · ")}.</p>;
}

function NeedsTable({ rows, showSupplier = false }) {
  const [open, setOpen] = useState("");
  return (
    <div className="table-scroll"><table className="billing-table needs-table">
      <thead><tr><th scope="col">Producto</th>{showSupplier ? <th scope="col">Proveedor</th> : null}<th scope="col" className="num">Vende por mes</th><th scope="col" className="num">Stock</th><th scope="col" className="num">En camino</th><th scope="col" className="num">Plazo</th><th scope="col" className="num">Alcanza</th><th scope="col" className="num">Punto de pedido</th><th scope="col" className="num">Pedir</th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.code} onClick={() => setOpen(open === row.code ? "" : row.code)} className="needs-row">
          <td data-label="Producto"><strong>{row.code}</strong>{row.name ? <><br /><span className="muted small">{row.name}</span></> : null}<br /><UrgencyChip row={row} />{row.season ? <span className="muted small"> · temporada</span> : null}{row.production ? <span className="muted small"> · Producción</span> : null}{open === row.code ? <Why row={row} /> : null}</td>
          {showSupplier ? <td data-label="Proveedor" className="small">{row.supplierName || <span className="muted">Sin proveedor</span>}</td> : null}
          <td data-label="Vende por mes" className="num">{qty(row.perMonth)}</td>
          <td data-label="Stock" className="num">{qty(row.stock)}{row.unreliable ? <><br /><span className="muted small">{row.stockSource}</span></> : null}</td>
          <td data-label="En camino" className="num">{row.incoming ? <>{qty(row.incoming)}{row.incomingEta ? <><br /><span className="muted small">llega {day(row.incomingEta)}</span></> : null}</> : "—"}</td>
          <td data-label="Plazo" className="num">{row.leadDays} d{row.leadSource.startsWith("estimado") ? <><br /><span className="muted small">estimado</span></> : null}</td>
          <td data-label="Alcanza" className="num">{row.coverDays == null ? "—" : `${row.coverDays} d`}</td>
          <td data-label="Punto de pedido" className="num">{qty(row.reorderPoint)}</td>
          <td data-label="Pedir" className="num"><strong>{row.suggested ? qty(row.suggested) : "—"}</strong>{row.pack ? <><br /><span className="muted small">de a {row.pack}</span></> : null}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

export default function PurchaseNeeds({ supabase = null, ordersData = null, book = [], canCreate = true, onOpenOrders = null }) {
  const [orderState, , reloadOrders] = ordersData || [{ orders: [], items: [], loading: false }];
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [text, setText] = useState("");
  const [urgency, setUrgency] = useState("pedir");
  const [view, setView] = useState("proveedor");
  const [reviewDays, setReviewDays] = useState(30);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      try {
        const data = await loadPurchaseNeedsData(supabase);
        if (alive) setState({ loading: false, error: "", data });
      } catch (failure) {
        if (alive) setState({ loading: false, error: failure?.message || String(failure), data: null });
      }
    })();
    return () => { alive = false; };
  }, [supabase]);

  const incoming = useMemo(() => incomingByCode(orderState.orders || [], orderState.items || []), [orderState]);
  const rows = useMemo(() => (state.data ? buildNeeds({
    lines: state.data.lines, names: state.data.names, contabilium: state.data.contabilium, counts: state.data.counts,
    incoming, orders: orderState.orders || [], items: orderState.items || [], book, skuConfig: state.data.skuConfig,
    kits: state.data.kits, production: state.data.production, options: { reviewDays },
  }) : []), [state.data, incoming, orderState, book, reviewDays]);
  const accuracy = useMemo(() => (state.data?.lines?.length ? forecastAccuracy(state.data.lines, { kits: state.data.kits }) : null), [state.data]);
  const notes = useMemo(() => missingData(rows, { production: state.data?.production, book }), [rows, state.data, book]);
  const counts = useMemo(() => rows.reduce((acc, row) => { acc[row.urgency] = (acc[row.urgency] || 0) + 1; return acc; }, {}), [rows]);
  const filtered = useMemo(() => {
    const words = plain(text.trim());
    return rows.filter((row) => (urgency === "pedir" ? toOrder(row) : !urgency || row.urgency === urgency)
      && (!words || plain(`${row.code} ${row.name} ${row.supplierName} ${row.rubro}`).includes(words)));
  }, [rows, urgency, text]);
  const groups = useMemo(() => groupBySupplier(filtered, book), [filtered, book]);
  const paged = usePaged(filtered, 25, `${text}|${urgency}|${reviewDays}`);

  const makeDraft = async (group) => {
    if (!supabase || busy) return;
    const draft = draftOrder(group);
    setBusy(group.key || "_");
    setMessage("");
    try {
      const order = await createOrder(supabase, draft.fields);
      for (const item of draft.items) await addItem(supabase, order.id, item);
      setMessage(`Orden ${order.number || ""} creada como BORRADOR para ${group.name} con ${draft.items.length} ${draft.items.length === 1 ? "producto" : "productos"}. Está en Órdenes: revisala antes de pedir.`);
      if (typeof reloadOrders === "function") await reloadOrders();
    } catch (failure) {
      setMessage(`No se pudo armar la orden: ${failure?.message || failure}`);
    } finally { setBusy(""); }
  };

  if (!supabase) return null;
  const pending = rows.filter(toOrder).length;
  return (
    <div className="content-stack purchasing">
      <section className="panel">
        <span className="eyebrow">Compras</span>
        <h2>Qué comprar</h2>
        <p className="muted small">Por producto: lo que se va a vender (ventas reales de Contabilium, incluidas las de Mercado Libre, con más peso a los últimos 90 días y la temporada si hay un año de historia), lo que necesita Producción y lo que usan los kits, menos el stock y lo que ya está pedido. Con el plazo de entrega de cada proveedor dice cuándo pedir y cuánto. Tocá una fila para ver el porqué. Solo propone: la orden se arma como borrador y nadie le escribe al proveedor.</p>
        {accuracy?.accuracy != null ? (
          <p className="small needs-accuracy">Pronóstico de {monthName(accuracy.month)}: acertó el <strong>{accuracy.accuracy} %</strong> de las unidades ({accuracy.skus} productos{accuracy.wapeSimple != null ? `; un promedio simple de 90 días habría errado ${accuracy.wapeSimple} %` : ""}{accuracy.bias ? `; ${accuracy.bias > 0 ? "sobreestimó" : "subestimó"} ${Math.abs(accuracy.bias)} % en total` : ""}).</p>
        ) : null}
        <div className="metric-grid purchasing-counts">
          <button type="button" className={`metric-card purchasing-state is-critico${urgency === "pedir" ? " selected" : ""}`} onClick={() => setUrgency("pedir")}><span>Para pedir</span><strong>{pending}</strong></button>
          {URGENCY.map(([id, label]) => (
            <button key={id} type="button" className={`metric-card purchasing-state is-${TONE[id]}${urgency === id ? " selected" : ""}`} onClick={() => setUrgency(urgency === id ? "" : id)}><span>{label}</span><strong>{counts[id] || 0}</strong></button>
          ))}
        </div>
        <div className="billing-filters">
          <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Código, producto o proveedor" aria-label="Buscar producto o proveedor" /></label>
          <select value={view} onChange={(event) => setView(event.target.value)} aria-label="Ver"><option value="proveedor">Por proveedor</option><option value="producto">Por producto</option></select>
          <select value={reviewDays} onChange={(event) => setReviewDays(Number(event.target.value))} aria-label="Cada cuánto se pide"><option value={15}>Pedir para 15 días</option><option value={30}>Pedir para 30 días</option><option value={45}>Pedir para 45 días</option><option value={60}>Pedir para 60 días</option></select>
        </div>
        {message ? <p className="form-notice" role="status">{message}{onOpenOrders && !message.startsWith("No se") ? <> <button type="button" className="secondary" onClick={onOpenOrders}>Ver órdenes</button></> : null}</p> : null}
        {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading || orderState.loading ? <div className="ml-skeleton" role="status" aria-label="Calculando"><i /><i /><i /></div> : filtered.length === 0 ? <p className="muted">Nada con esos filtros.</p> : view === "proveedor" ? (
          <div className="needs-groups">
            {(urgency === "pedir" || filtered.some(toOrder) ? groups : []).map((group) => (
              <article key={group.key || "_"} className="needs-group">
                <header className="needs-group-head">
                  <div><h3>{group.name}</h3><p className="muted small">{group.rows.length} {group.rows.length === 1 ? "producto" : "productos"}{group.red ? ` · ${group.red} se acaban antes de que llegue` : ""}{Object.entries(group.totals).map(([currency, total]) => ` · aprox. ${money(total, currency)} (último costo)`).join("")}{group.minimo ? ` · mínimo del proveedor: ${group.minimo}` : ""}</p></div>
                  {canCreate ? <button type="button" className="primary" disabled={Boolean(busy)} onClick={() => makeDraft(group)}>{busy === (group.key || "_") ? "Armando…" : "Armar orden de compra borrador"}</button> : null}
                </header>
                <NeedsTable rows={group.rows} />
              </article>
            ))}
            {urgency !== "pedir" && !filtered.some(toOrder) ? <NeedsTable rows={filtered.slice(0, 50)} /> : null}
          </div>
        ) : (
          <>
            <NeedsTable rows={paged.rows} showSupplier />
            <Pager paged={paged} label="productos" />
          </>
        )}
        {notes.length || state.data?.problems?.length ? (
          <details className="needs-missing">
            <summary className="small">Qué falta para que la cuenta sea mejor ({notes.length + (state.data?.problems?.length || 0)})</summary>
            <ul className="small">{[...notes, ...(state.data?.problems || []).map((problem) => `No se pudo leer ${problem}`)].map((note) => <li key={note}>{note}</li>)}</ul>
          </details>
        ) : null}
      </section>
    </div>
  );
}
