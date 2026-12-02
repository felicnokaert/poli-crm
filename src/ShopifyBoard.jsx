import { Pager, usePaged } from "./Pager.jsx";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Copy, ExternalLink, Layers, MessageCircle, PackageCheck, RefreshCw, ShoppingBag, TriangleAlert, Truck, Wallet } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { SHOPIFY_ISSUES, SHOPIFY_SORTS, SHOPIFY_STATUS, boardRows, facets, filterRows, issueLabel, dailySeries, periodTotals, productsCsv, statusLabel, summarize } from "./shopify-board.mjs";
import { canSee } from "./module-access.mjs";
import { Empty } from "./ui-primitives";
import { groupProposals, proposalSpec, proposalsCsv } from "./shopify-grouping.mjs";
import { DailyChart } from "./DailyChart.jsx";
import { AccountTag } from "./MlAccountTag.jsx";
import { DraftButton } from "./ShopifyDrafts.jsx";
import { DECISION_LABEL, filterMissing, draftSpecs, missingFromShopify, missingReviewCsv, shopifyImportCsv } from "./shopify-missing.mjs";
import { familyOf, familyRank, familiaConSugerencia } from "./shopify-family.mjs";
import { orderBrief, orderMessage, orderWhatsApp } from "./shopify-order-brief.mjs";
import { PICKUP_LIMIT_DAYS, SHIP_LIMIT_HOURS, operationSummary, pendingOrders } from "./shopify-operation.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { readPages } from "./read-pages.mjs";

// Ventas → Shopify (24/10, etapas 1 y 2): espejo de SOLO LECTURA de la tienda. Resumen, "Qué mejorar" (lo que le falta a cada
// producto) y Productos. No cambia nada en Shopify; las propuestas de precios y de variantes vienen en otras etapas.
const money = (value) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }) : "—");
const number = (value) => (typeof value === "number" ? value.toLocaleString("es-AR") : "—");
const argentinaToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "nunca");
const MISSING = /shopify_|does not exist|schema cache/i;
// 30/11 (Felipe): «Productos» y «Precios vs ML» se fusionaron en Productos y canales → Productos (por SKU).
// 30/11: «Qué mejorar» también pasó a Productos → Mejoras (una sola lista); el detalle de un problema se abre acá.
const TABS = [["resumen", "Resumen"], ["faltan", "Faltan en Shopify"], ["operacion", "Operación"], ["ordenar", "Ordenar catálogo"]];

const readAll = (query) => readPages(query);

function downloadCsv(rows) {
  const url = URL.createObjectURL(new Blob([productsCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = `shopify-productos-${argentinaToday()}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  URL.revokeObjectURL(url);
}

let lastShopify = null;

async function callShopify(body, session) {
  const response = await adminFetch({ action: "shopify", ...body }, session?.access_token);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Error ${response.status}`);
  return json;
}

function useShopifyData(supabase, reload) {
  // 02/12 (velocidad): lo último leído queda en memoria; al volver a entrar se ve en el acto y se refresca por detrás.
  const [state, setState] = useState(() => (lastShopify?.supabase === supabase && lastShopify.state) || { status: "loading", products: [], variants: [], days: [], orders: [], checkouts: [] });
  useEffect(() => {
    if (!supabase?.from) { setState({ status: "offline", products: [], variants: [], days: [] }); return undefined; }
    let alive = true;
    // Pedidos y carritos son opcionales: si la tabla todavía no existe, el resto del panel funciona igual.
    const optional = (promise) => Promise.resolve(promise).catch(() => []);
    Promise.all([
      readAll(() => supabase.from("shopify_products").select("*").order("id")),
      readAll(() => supabase.from("shopify_variants").select("*").order("id")),
      readAll(() => supabase.from("shopify_daily").select("day,orders,amount,currency,synced_at").order("day")),
      optional(readAll(() => supabase.from("shopify_orders").select("*").order("id"))),
      optional(readAll(() => supabase.from("shopify_checkouts").select("*").order("id"))),
      optional(readAll(() => supabase.from("ml_items").select("id,sku,price,status,sold_quantity,title,permalink").order("id"))),
    ])
      .then(([products, variants, days, orders, checkouts, mlItems]) => { lastShopify = { supabase, state: { status: "ready", products, variants, days, orders, checkouts, mlItems } }; if (alive) setState(lastShopify.state); })
      .catch((error) => { if (alive && lastShopify?.supabase !== supabase) setState({ status: MISSING.test(String(error?.message || "")) ? "missing" : "error", products: [], variants: [], days: [] }); });
    return () => { alive = false; };
  }, [supabase, reload]);
  return state;
}

function Trend({ value }) {
  if (typeof value !== "number") return <small className="muted">sin comparación</small>;
  return <small className={`ml-trend ${value >= 0 ? "up" : "down"}`}>{`${value >= 0 ? "+" : ""}${(value * 100).toLocaleString("es-AR", { maximumFractionDigits: 0 })} % vs. período anterior`}</small>;
}

function Setup({ status, isAdmin }) {
  return (
    <section className="panel shopify-setup">
      <span className="eyebrow">Falta un paso</span>
      <h2>Conectar Shopify</h2>
      <p className="muted">{status === "missing" ? "Falta crear las tablas: pegar el SQL de supabase/migrations/20261024_shopify.sql en Supabase (SQL Editor → Run)." : "Todavía no hay datos de la tienda."}</p>
      {isAdmin && (
        <ol className="shopify-steps">
          <li>La app de solo lectura ya está creada en el Dev Dashboard de Shopify (con <code>read_products</code>, <code>read_inventory</code> y <code>read_orders</code>) e instalada en la tienda.</li>
          <li>En el Dev Dashboard → tu app → Resumen → tarjeta “Credenciales”: copiá el <strong>ID de cliente</strong> y el <strong>Secreto del cliente</strong>.</li>
          <li>En Vercel (Settings → Environment Variables, Production) cargá <code>SHOPIFY_STORE_DOMAIN</code> (<code>poliplastarg.myshopify.com</code>), <code>SHOPIFY_CLIENT_ID</code> y <code>SHOPIFY_CLIENT_SECRET</code>. El secreto va solo ahí: no lo pegues en un chat ni en una página.</li>
          <li>Volvé a publicar la app (Redeploy) para que tome las variables y tocá “Actualizar ahora”. La app canjea esas credenciales por un token de 24 horas y lo renueva solo.</li>
        </ol>
      )}
    </section>
  );
}

function Products({ rows, issue, setIssue }) {
  const [status, setStatus] = useState("ACTIVE");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("titulo");
  const [vendor, setVendor] = useState("");
  const [type, setType] = useState("");
  const [stock, setStock] = useState("");
  const options = useMemo(() => facets(rows), [rows]);
  const shown = useMemo(() => filterRows(rows, { status, issue, query, sort, vendor, type, stock }), [rows, status, issue, query, sort, vendor, type, stock]);
  const paged = usePaged(shown, 25, [status, issue, query, sort, vendor, type, stock].join("|"));
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">{shown.length} de {rows.length} productos</span><h2>Productos</h2></div>
        <label className="ml-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre, marca o SKU…" aria-label="Buscar producto" /></label>
      </div>
      <div className="ml-tabs ml-filter-tabs" role="tablist" aria-label="Estado">
        {[["", "Todos"], ...Object.entries(SHOPIFY_STATUS).map(([key, [label]]) => [key, label])].map(([key, label]) => (
          <button key={key || "todos"} type="button" role="tab" aria-selected={status === key} className={status === key ? "selected" : ""} onClick={() => setStatus(key)}>{label} ({key ? rows.filter((row) => row.product.status === key).length : rows.length})</button>
        ))}
      </div>
      <div className="ml-toolbar">
        <label className="small">Problema <select value={issue} onChange={(event) => setIssue(event.target.value)}><option value="">Todos</option>{SHOPIFY_ISSUES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="small">Marca <select value={vendor} onChange={(event) => setVendor(event.target.value)}><option value="">Todas</option>{options.vendors.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label className="small">Tipo <select value={type} onChange={(event) => setType(event.target.value)}><option value="">Todos</option>{options.types.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label className="small">Stock <select value={stock} onChange={(event) => setStock(event.target.value)}><option value="">Todo</option><option value="cero">En 0</option><option value="con">Con stock</option></select></label>
        <label className="small ml-sort">Ordenar por <select value={sort} onChange={(event) => setSort(event.target.value)}>{SHOPIFY_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </div>
      {shown.length > 0 && <div className="panel-head-actions"><button type="button" className="secondary" onClick={() => downloadCsv(shown)}>Descargar CSV ({shown.length})</button></div>}
      {shown.length === 0 ? <p className="muted">No hay productos con ese filtro.</p> : (
        <div className="table-scroll"><table className="sales-history-table ml-board-table">
          <thead><tr><th>Producto</th><th>Estado</th><th>Variantes</th><th>Precio</th><th>Stock</th><th>Problemas</th></tr></thead>
          <tbody>{paged.rows.map((row) => {
            const [label, tone] = SHOPIFY_STATUS[row.product.status] || [statusLabel(row.product.status), ""];
            return (
              <tr key={row.product.id}>
                <td><div className="ml-board-title">{row.product.image_url ? <img src={row.product.image_url} alt="" width="40" height="40" loading="lazy" /> : <span className="shopify-noimg" aria-hidden="true" />}<span>{row.product.online_url ? <a href={row.product.online_url} target="_blank" rel="noreferrer">{row.product.title} <ExternalLink size={11} /></a> : row.product.title}<small className="muted"> {[row.product.vendor, row.product.product_type].filter(Boolean).join(" · ")}</small></span></div></td>
                <td data-label="Estado"><span className={`badge ${tone}`}>{label}</span></td>
                <td data-label="Variantes">{row.variants.length}{row.variants.length > 1 ? <small className="muted"> ({[...new Set(row.variants.flatMap((variant) => variant.options.map((option) => option.name)))].filter((name) => name !== "Title").join(" · ") || "—"})</small> : null}</td>
                <td data-label="Precio">{row.minPrice == null ? "—" : row.minPrice === row.maxPrice ? money(row.minPrice) : `${money(row.minPrice)} – ${money(row.maxPrice)}`}</td>
                <td data-label="Stock">{number(row.product.total_inventory)}</td>
                <td data-label="Problemas">{row.issues.length === 0 ? <span className="muted small">—</span> : row.issues.map((key) => <span key={key} className="badge warn" title={issueLabel(key)}>{issueLabel(key)}</span>)}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      <Pager paged={paged} label="productos" />
    </section>
  );
}


function downloadText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  URL.revokeObjectURL(url);
}

function Organize({ products, variants, session, supabase = null }) {
  // 1/12 (Felipe): «No agrupar» descarta una sugerencia y no vuelve (se guarda como decisión GRUPO:<clave>, junto a las
  // de Faltan en Shopify, en crm_system_status shopify-missing-decisions).
  const [dismissed, setDismissed] = useState({});
  const [dismissError, setDismissError] = useState("");
  useEffect(() => {
    let alive = true;
    if (!supabase) return undefined;
    Promise.resolve(supabase.from("crm_system_status").select("detail").eq("key", "shopify-missing-decisions").maybeSingle())
      .then(({ data }) => { if (alive && data?.detail && typeof data.detail === "object") setDismissed(data.detail); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase]);
  const groupKey = (item) => `GRUPO:${String(item.key).trim().toUpperCase()}`.slice(0, 200);
  async function dismiss(item) {
    const key = groupKey(item);
    const before = dismissed;
    setDismissError("");
    setDismissed((current) => ({ ...current, [key]: { state: "no_subir", at: new Date().toISOString() } }));
    try { await callShopify({ op: "missing-decision", skus: [key], state: "no_subir", note: "No agrupar" }, session); }
    catch (error) { setDismissed(before); setDismissError(error.message); }
  }
  // 30/11 (Felipe): por familia y subfamilia (Poliuretano, Penosil, Hogar…), con chips para filtrar.
  const all = useMemo(() => groupProposals(products, variants)
    .filter((item) => !dismissed[groupKey(item)])
    .map((item) => ({ ...item, ...familyOf(item.survivor) }))
    .sort((a, b) => familyRank(a.family) - familyRank(b.family) || a.subfamily.localeCompare(b.subfamily, "es") || b.products.length - a.products.length), [products, variants]);
  const families = useMemo(() => { const counts = new Map(); for (const item of all) counts.set(item.family, (counts.get(item.family) || 0) + 1); return [...counts]; }, [all]);
  const [family, setFamily] = useState("");
  const proposals = family ? all.filter((item) => item.family === family) : all;
  const [open, setOpen] = useState("");
  const [vista, setVista] = useState("todos");
  const paged = usePaged(proposals, 10, `${family}|${proposals.length}`);
  // 01/12 (Felipe): «en ordenar catálogo tienen que estar todos los productos»; sin familia → General con familia sugerida.
  const todos = useMemo(() => products.filter((product) => product.status === "ACTIVE").map((product) => ({ product, ...familiaConSugerencia(product) }))
    .sort((a, b) => (a.family === "General" ? -1 : 0) - (b.family === "General" ? -1 : 0) || familyRank(a.family) - familyRank(b.family) || a.subfamily.localeCompare(b.subfamily, "es") || String(a.product.title).localeCompare(String(b.product.title), "es")), [products]);
  const familiasTodos = useMemo(() => { const counts = new Map(); for (const item of todos) counts.set(item.family, (counts.get(item.family) || 0) + 1); return [...counts]; }, [todos]);
  const [familiaTodos, setFamiliaTodos] = useState("");
  const todosFiltrados = familiaTodos ? todos.filter((item) => item.family === familiaTodos) : todos;
  const pagedTodos = usePaged(todosFiltrados, 30, `${familiaTodos}|${todosFiltrados.length}`);
  const saved = proposals.reduce((total, item) => total + item.products.length - 1, 0);
  const selector = (
    <div className="segmented" role="tablist" aria-label="Ordenar catálogo">
      <button type="button" role="tab" aria-selected={vista === "todos"} className={vista === "todos" ? "selected" : ""} onClick={() => setVista("todos")}>Todos los productos ({todos.length})</button>
      <button type="button" role="tab" aria-selected={vista === "agrupar"} className={vista === "agrupar" ? "selected" : ""} onClick={() => setVista("agrupar")}>Para agrupar ({all.length})</button>
    </div>
  );
  if (vista === "todos") return (
    <div className="stack">
      {selector}
      <div className="family-chips" role="group" aria-label="Familia">
        <button type="button" className={familiaTodos === "" ? "selected" : ""} aria-pressed={familiaTodos === ""} onClick={() => setFamiliaTodos("")}>Todas ({todos.length})</button>
        {familiasTodos.map(([name, count]) => <button key={name} type="button" className={familiaTodos === name ? "selected" : ""} aria-pressed={familiaTodos === name} onClick={() => setFamiliaTodos(name)}>{name} ({count})</button>)}
      </div>
      <section className="panel">
        <ul className="shopify-todos">
          {pagedTodos.rows.map((item) => (
            <li key={item.product.id}>
              <span><strong>{item.product.title}</strong> <span className="muted small">{item.subfamily}</span></span>
              <span>{item.family === "General" ? (item.sugerida ? <span className="badge warn" title="No tiene familia en Shopify">Familia sugerida: {item.sugerida}</span> : <span className="badge" title="No tiene familia en Shopify y no se reconoce ninguna">General</span>) : <span className="badge">{item.family}</span>}</span>
            </li>
          ))}
        </ul>
        <Pager paged={pagedTodos} label="productos" />
      </section>
    </div>
  );
  if (all.length === 0) return <div className="stack">{selector}<Empty title="Nada para agrupar" text="No hay productos que parezcan el mismo con distinto tamaño, color o presentación." /></div>;
  return (
    <div className="stack">
      {selector}
      <p className="muted small">{proposals.length} grupos · {saved} productos menos · se crean como borrador</p>
      {dismissError && <p className="system-message" role="alert">No se pudo guardar: {dismissError}</p>}
      <div className="family-chips" role="group" aria-label="Familia">
        <button type="button" className={family === "" ? "selected" : ""} aria-pressed={family === ""} onClick={() => setFamily("")}>Todas ({all.length})</button>
        {families.map(([name, count]) => <button key={name} type="button" className={family === name ? "selected" : ""} aria-pressed={family === name} onClick={() => setFamily(name)}>{name} ({count})</button>)}
      </div>
      <button type="button" className="ghost" onClick={() => downloadText(`shopify-agrupar-${argentinaToday()}.csv`, proposalsCsv(proposals))}>Descargar propuesta (CSV)</button>
      {paged.rows.map((item, index) => (
        <div key={item.key} className="stack">
        {(index === 0 || paged.rows[index - 1].family !== item.family || paged.rows[index - 1].subfamily !== item.subfamily) && (
          <h3 className="proposal-family">{item.family}<small className="muted"> · {item.subfamily}</small></h3>
        )}
        <section className="panel">
          <button type="button" className="proposal-head" aria-expanded={open === item.key} onClick={() => setOpen(open === item.key ? "" : item.key)}>
            {open === item.key ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            <span className="proposal-name">{item.name}</span>
            <span className="proposal-meta">{item.products.length} productos → 1 · {item.variants.length} variantes · {item.options.map((option) => option.name).join(" / ") || "sin opciones"}</span>
            {item.warnings.length > 0 && <span className="badge warn"><TriangleAlert size={12} aria-hidden="true" /> {item.warnings.length} {item.warnings.length === 1 ? "aviso" : "avisos"}</span>}
          </button>
          {open === item.key && (
            <div>
              {item.warnings.map((warning) => <p key={warning} className="muted small">⚠ {warning}</p>)}
              <p className="muted small">Quedaría como base: {item.survivor.title}</p>
              <button type="button" className="secondary" onClick={() => { if (window.confirm(`«${item.name}» deja de aparecer como sugerencia. ¿Seguimos?`)) dismiss(item); }}>No agrupar (no volver a sugerir)</button>
              <DraftButton session={session} build={() => [proposalSpec(item)]} label="Crear este producto unificado como borrador" confirmText={() => `Se crea «${item.name}» como BORRADOR con ${item.variants.length} variantes, copiando descripción y fotos de «${item.survivor.title}». Los ${item.products.length} productos originales NO se tocan: cuando publiques el nuevo, archivalos vos. ¿Seguimos?`} />
              <ul>{item.variants.map((variant, index) => <li key={index}>{item.options.map((option) => variant.optionValues[option.name]).join(" / ")} — {variant.from.member.product.title}</li>)}</ul>
            </div>
          )}
        </section>
        </div>
      ))}
      <Pager paged={paged} label="grupos" />
    </div>
  );
}

const pct = (value) => (value == null ? "—" : `${Math.round(value * 100)} %`);
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "short" });

// 30/11 (Felipe): sin carritos abandonados ni embudo (Shopify no da datos del comprador: no sirve para recuperar).
function OrderDetail({ item, session }) {
  const [state, setState] = useState({ status: "loading" });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    callShopify({ op: "order-detail", id: item.id }, session)
      .then((result) => { if (alive) setState(result.order ? { status: "ready", brief: orderBrief(result.order, { buyer: result.buyer }) } : { status: "error", error: "Shopify no encontró el pedido." }); })
      .catch((error) => { if (alive) setState({ status: "error", error: error.message }); });
    return () => { alive = false; };
  }, [item.id, session]);
  if (state.status === "loading") return <p className="muted small" role="status">Buscando el pedido en Shopify…</p>;
  if (state.status === "error") return <p className="muted small" role="alert">{state.error}</p>;
  const { brief } = state;
  const message = orderMessage(brief, { days: item.days });
  const wa = orderWhatsApp(brief, message);
  const copy = async () => { try { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  const c = brief.cliente;
  return (
    <div className="order-brief">
      <p className="small"><strong>{brief.name}</strong> · {brief.estado} en Shopify · {brief.entrega} · {money(brief.total)}</p>
      <ul className="small">{brief.items.map((line, index) => <li key={index}>{line.qty} × {line.title}{line.sku ? <span className="muted"> · {line.sku}</span> : null}</li>)}</ul>
      {brief.buyer ? (
        <p className="small">Cliente: <strong>{c.nombre || "sin nombre"}</strong>{c.telefono ? ` · ${c.telefono}` : " · sin teléfono"}{c.email ? ` · ${c.email}` : ""}{c.ciudad ? ` · ${[c.ciudad, c.provincia].filter(Boolean).join(", ")}` : ""}</p>
      ) : (
        <p className="muted small">La app del CRM no tiene permiso para ver los datos del comprador (nombre, teléfono, dirección): se habilita en Shopify (ver «Qué tenés que hacer»). Mientras tanto, el teléfono está en el pedido en Shopify.</p>
      )}
      <textarea className="order-message" readOnly rows={6} value={message} aria-label="Mensaje para el cliente" />
      <div className="order-actions">
        <button type="button" className="secondary" onClick={copy}><Copy size={14} aria-hidden="true" /> {copied ? "Copiado" : "Copiar mensaje"}</button>
        {wa && <a className="secondary" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> Abrir WhatsApp con el mensaje</a>}
        <a className="ghost" href={`https://admin.shopify.com/store/poliplastarg/orders/${String(brief.id).split("/").pop()}`} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" /> Ver en Shopify</a>
      </div>
      <p className="muted small">Nada se envía solo: lo mandás vos desde WhatsApp o por mail.</p>
    </div>
  );
}

function Operation({ orders, session, isAdmin }) {
  const [openId, setOpenId] = useState("");
  const now = Date.now();
  const pending = useMemo(() => pendingOrders(orders, now, { all: true }), [orders]);
  const summary = operationSummary(orders, [], now);
  if (orders.length === 0) return <Empty title="Todavía no hay pedidos" text="Se copian en la próxima actualización de Shopify (Actualizar ahora). Si la llave no tiene permiso para leer pedidos, aparecen vacíos." />;
  return (
    <div className="content-stack">
      <section className="metric-grid ml-metric-grid">
        <article className={`metric-card ${summary.shipping ? "is-urgent" : ""}`}><Truck size={20} /><span>Envíos sin despachar</span><strong>{summary.shipping}</strong><small className="muted">pagos hace más de {SHIP_LIMIT_HOURS} h</small></article>
        <article className={`metric-card ${summary.pickups ? "is-urgent" : ""}`}><PackageCheck size={20} /><span>Retiros sin retirar</span><strong>{summary.pickups}</strong><small className="muted">hace más de {PICKUP_LIMIT_DAYS} días</small></article>
      </section>
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Plata parada · reputación</span><h2>Pedidos para atender</h2></div></div>
        {pending.length === 0 ? <p className="muted small">No hay pedidos pagos sin entregar.</p> : (
          <ul className="ml-alerts">
            {pending.map((item) => (
              <li key={item.id} className={`order-pending ${item.overdue ? "is-urgent" : ""}`}>{item.overdue ? <TriangleAlert size={16} /> : <ShoppingBag size={16} />}<span><strong>{item.name} · {item.kind === "retiro" ? "para retirar" : "para despachar"} · hace {item.days >= 2 ? `${item.days} días` : `${item.hours} h`}{item.overdue ? " (atrasado)" : ""}</strong><small className="muted"> · {money(item.total)}</small>
                {isAdmin && <button type="button" className="ghost order-toggle" aria-expanded={openId === item.id} onClick={() => setOpenId(openId === item.id ? "" : item.id)}>{openId === item.id ? "Ocultar" : "Ver detalle y mensaje"}</button>}
                {openId === item.id && <OrderDetail item={item} session={session} />}</span></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Missing({ supabase, products, variants, session }) {
  const [full, setFull] = useState({ status: "loading", items: [] });
  // 1/12 (Felipe): de qué cuenta de ML sale cada faltante, con su color.
  const [nickname, setNickname] = useState({});
  useEffect(() => {
    let alive = true;
    Promise.resolve(supabase.rpc("ml_account_names")).then(({ data }) => { if (alive && Array.isArray(data)) setNickname(Object.fromEntries(data.map((row) => [String(row.seller_id), row.nickname]))); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState("");
  const [open, setOpen] = useState("");
  const [decisions, setDecisions] = useState({});
  const [decideError, setDecideError] = useState("");
  useEffect(() => {
    let alive = true;
    Promise.resolve(supabase.from("crm_system_status").select("detail").eq("key", "shopify-missing-decisions").maybeSingle())
      .then(({ data }) => { if (alive && data?.detail && typeof data.detail === "object") setDecisions(data.detail); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase]);
  // Decidir sobre un producto: se ve al instante y se guarda en el servidor (vuelve atrás si falla).
  const decide = async (sku, state, note = "") => {
    const before = decisions;
    setDecideError("");
    setDecisions((current) => { const next = { ...current }; if (state === "volver") delete next[sku]; else next[sku] = { state, note, at: new Date().toISOString() }; return next; });
    try { await callShopify({ op: "missing-decision", skus: [sku], state, note }, session); }
    catch (error) { setDecisions(before); setDecideError(error.message); }
  };
  // 28/11: los «casi iguales» (mismo producto con otro formato de SKU) se marcan todos juntos como «Ya existe».
  const decideMany = async (skus, state, note = "") => {
    if (!skus.length) return;
    const before = decisions;
    setDecideError("");
    const at = new Date().toISOString();
    setDecisions((current) => ({ ...current, ...Object.fromEntries(skus.map((sku) => [sku, { state, note, at }])) }));
    try { for (let index = 0; index < skus.length; index += 100) await callShopify({ op: "missing-decision", skus: skus.slice(index, index + 100), state, note }, session); }
    catch (error) { setDecisions(before); setDecideError(error.message); }
  };
  useEffect(() => {
    let alive = true;
    readAll(() => supabase.from("ml_items").select("id,seller_id,sku,title,status,price,sold_quantity,visits_30d,pictures_count,available_quantity,description,attributes,picture_url,thumbnail,permalink").eq("status", "active").order("id"))
      .then((items) => { if (alive) setFull({ status: "ready", items }); })
      .catch((error) => { if (alive) setFull({ status: "error", items: [], error: String(error?.message || error) }); });
    return () => { alive = false; };
  }, [supabase]);
  const result = useMemo(() => missingFromShopify({ products, variants, mlItems: full.items }), [products, variants, full.items]);
  const shown = useMemo(() => filterMissing(result.rows, { query, view, decisions }), [result.rows, query, view, decisions]);
  const paged = usePaged(shown, 25, [query, view].join("|"));
  if (full.status === "loading") return <div className="ml-skeleton" aria-busy="true"><i /><i /><i /></div>;
  if (full.status === "error") return <Empty title="No se pudieron leer las publicaciones de Mercado Libre" text={full.error} />;
  if (!full.items.length) return <Empty title="Faltan las publicaciones de Mercado Libre" text="Configuración → Datos y conexiones → Mercado Libre → Actualizar todo." />;
  const { summary } = result;
  const countOf = (key) => filterMissing(result.rows, { view: key, decisions }).length;
  const chips = [["", "Pendientes"], ["ventas", "Con ventas"], ["grupos", "Se agrupan"], ["sumar", "Se suman a uno existente"], ["dudosos", "Posible duplicado"], ["decididos", "Decididos"]].map(([key, label]) => [key, label, countOf(key)]);
  return (
    <div className="content-stack">
      <section className="metric-grid ml-metric-grid">
        <article className="metric-card"><ShoppingBag size={20} /><span>Están en ML y no en Shopify</span><strong>{number(summary.missing)}</strong><small className="muted">{number(summary.withSales)} con ventas</small></article>
        <article className="metric-card"><Layers size={20} /><span>Se agruparían en</span><strong>{number(summary.groups)}</strong><small className="muted">productos con variantes</small></article>
        <article className={`metric-card ${summary.noSku ? "is-urgent" : ""}`}><TriangleAlert size={20} /><span>Publicaciones sin SKU</span><strong>{number(summary.noSku)}</strong><small className="muted">no se pueden cruzar</small></article>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div><span className="eyebrow">Mercado Libre → Shopify · nada se publica solo</span><h2>Productos que faltan en la tienda</h2></div>
          <label className="ml-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por título o SKU…" aria-label="Buscar" /></label>
        </div>
        <p className="muted small">Publicaciones activas de ML con SKU que ninguna variante de Shopify tiene, de las que más vendieron a las que menos. Cada fila trae precio sugerido (ML − 10 %), título corto, descripción sin links ni teléfonos, SEO, etiquetas, metacampos y con quién se agruparía. Podés crearlos directo como <strong>borrador</strong> en Shopify (de a 40 por vez, siguiendo los filtros) o bajar el CSV para importarlo vos; en los dos casos los revisás en la tienda antes de publicar. Stock inicial 999 si ML tiene stock (tu criterio de stock constante).</p>
        <div className="ml-tabs ml-filter-tabs" role="tablist" aria-label="Filtro">
          {chips.map(([key, label, count]) => <button key={key || "todos"} type="button" role="tab" aria-selected={view === key} className={view === key ? "selected" : ""} onClick={() => setView(key)}>{label} ({count})</button>)}
        </div>
        <div className="ml-toolbar">
          <DraftButton session={session} className="primary" build={() => draftSpecs(shown.filter((row) => !decisions[row.sku])).slice(0, 40)} label={`Crear en Shopify como borrador (${Math.min(draftSpecs(shown.filter((row) => !decisions[row.sku])).length, 40)})`} confirmText={(count) => `Se van a crear ${count} producto(s) como BORRADOR en Shopify (con precio ML − 10 %, descripción, SEO y metacampos). No se publica nada ni se toca lo que ya existe. ¿Seguimos?`} />
          <button type="button" className="ghost" onClick={() => downloadText(`shopify-borradores-${argentinaToday()}.csv`, shopifyImportCsv(shown))}>CSV para importar como borrador</button>
          <button type="button" className="ghost" onClick={() => downloadText(`faltan-en-shopify-${argentinaToday()}.csv`, missingReviewCsv(shown))}>Hoja de revisión (todo lo sugerido)</button>
        </div>
        {view === "dudosos" && (() => {
          const twins = shown.filter((row) => row.twin);
          return twins.length > 0 && (
            <div className="ml-toolbar">
              <span className="muted small">{twins.length} tienen un SKU casi igual a uno de la tienda (por ejemplo PS-EMPU46M-1 y PS-EMPU46MSP-1): casi seguro ya están cargados.</span>
              <button type="button" className="secondary" onClick={() => { if (window.confirm(`Se marcan ${twins.length} como «Ya existe en la tienda». Salen de la lista y no se crean. Se puede deshacer desde «Decididos». ¿Seguimos?`)) decideMany(twins.map((row) => row.sku), "existe", "SKU casi igual"); }}>Marcar los {twins.length} casi iguales como «Ya existe»</button>
            </div>
          );
        })()}
        {decideError && <p className="system-message" role="alert">No se pudo guardar la decisión: {decideError}</p>}
        {shown.length === 0 ? <Empty title="Nada para mostrar" text="Probá con otro filtro." /> : (
          <div className="table-scroll"><table className="sales-history-table ml-board-table">
            <thead><tr><th>Producto en ML</th><th>Vendidas</th><th>Visitas 30 d</th><th>Precio ML</th><th>Shopify sugerido</th><th>Qué hacer</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <FragmentRow key={row.sku} row={row} decision={decisions[row.sku]} onDecide={(state, note) => decide(row.sku, state, note)} open={open === row.sku} toggle={() => setOpen(open === row.sku ? "" : row.sku)} nickname={nickname} />
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="productos" />
      </section>
    </div>
  );
}

function FragmentRow({ row, decision, onDecide, open, toggle, nickname = {} }) {
  const doubtful = Boolean(row.twin || row.lookalike);
  const action = decision ? DECISION_LABEL[decision.state] : doubtful ? "Revisar si ya está cargado" : row.joinsProduct ? `Sumar como variante a «${row.joinsProduct.title}»` : row.group ? `Crear con ${row.group.size} variantes (${row.group.options.join(" / ")})` : "Crear producto nuevo";
  return (
    <>
      <tr>
        <td><strong>{row.title}</strong><div className="muted small">{row.sellerId ? <><AccountTag name={nickname[row.sellerId] || "cuenta"} /> · </> : null}{row.sku}{row.listings > 1 ? ` · ${row.listings} publicaciones` : ""}</div></td>
        <td data-label="Vendidas">{number(row.sold)}</td>
        <td data-label="Visitas 30 d">{number(row.visits)}</td>
        <td data-label="Precio ML">{row.permalink ? <a href={row.permalink} target="_blank" rel="noreferrer">{money(row.mlPrice)}</a> : money(row.mlPrice)}</td>
        <td data-label="Shopify sugerido">{row.price > 0 ? <strong>{money(row.price)}</strong> : "—"}</td>
        <td data-label="Qué hacer"><span className={`badge ${decision ? "" : doubtful ? "warn" : row.joinsProduct ? "" : "ok"}`}>{action}</span> <button type="button" className="ghost" onClick={toggle} aria-expanded={open}>{open ? "Ocultar" : "Ver propuesta"}</button></td>
      </tr>
      {open && (
        <tr className="proposal-detail"><td colSpan={6}>
          <div className="small">
            <div className="decision-row" role="group" aria-label="Qué hacemos con este producto">
              {decision ? (
                <><span>Decidido: <strong>{DECISION_LABEL[decision.state]}</strong>{decision.note ? ` (${decision.note})` : ""}</span> <button type="button" className="ghost" onClick={() => onDecide("volver")}>Volver a mostrar</button></>
              ) : (
                <>
                  <button type="button" className="ghost" onClick={() => onDecide("existe", row.hint?.title || row.lookalike?.title || row.twin?.title || "")}>Ya existe en la tienda</button>
                  <button type="button" className="ghost" onClick={() => onDecide("no_subir")}>No lo vamos a subir</button>
                  <button type="button" className="ghost" onClick={() => onDecide("despues")}>Más tarde</button>
                </>
              )}
            </div>
            {row.hint && !decision && <p className="warn-line">¿Será «{row.hint.title}»{row.hint.status !== "ACTIVE" ? ` (${statusLabel(row.hint.status)})` : ""}? Se parece en el nombre. Si es el mismo, tocá "Ya existe en la tienda".</p>}
            {row.warnings.map((warning) => <p key={warning} className="warn-line">⚠ {warning}</p>)}
            <p><strong>Título sugerido:</strong> {row.title}</p>
            <p><strong>SEO:</strong> {row.seoTitle} — {row.seoDescription || "(sin texto)"}</p>
            <p><strong>Etiquetas:</strong> {row.tags.join(", ") || "—"}</p>
            {row.group && <p><strong>Variantes del grupo:</strong> {row.group.options.map((name, index) => `${name}: ${row.group.values[index]}`).join(" · ")}</p>}
            {row.metafields.length > 0 && <p><strong>Metacampos sugeridos:</strong> {row.metafields.map((field) => `${field.name}: ${field.value}`).join(" · ")}</p>}
            <p><strong>Descripción (de ML, sin links ni teléfonos):</strong></p>
            <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{row.description ? row.description.slice(0, 900) + (row.description.length > 900 ? "…" : "") : "Sin descripción en ML: hay que escribirla."}</p>
            <button type="button" className="ghost" onClick={toggle}>Ocultar propuesta</button>
          </div>
        </td></tr>
      )}
    </>
  );
}

export function ShopifyBoard({ supabase, session, isAdmin, hiddenTabs = null, email = "" }) {
  // Desde el Centro de mejoras se abre directo en Productos con el problema elegido.
  const opened = useMemo(() => { try { const key = sessionStorage.getItem("poliplast-open-shopify"); sessionStorage.removeItem("poliplast-open-shopify"); return key || ""; } catch { return ""; } }, []);
  const openedTab = opened.startsWith("tab:") ? opened.slice(4) : "";
  // «productos» y «precios» ya no son pestañas (30/11): un problema elegido se ve dentro de «Qué mejorar».
  const [pickedTab, setTab] = useState(openedTab && !["productos", "precios"].includes(openedTab) ? openedTab : (opened && !openedTab ? "mejorar" : openedTab ? "mejorar" : "resumen"));
  const allowedTabs = TABS.filter(([key]) => canSee(email, hiddenTabs, "shopify", key));
  const tab = pickedTab === "mejorar" && canSee(email, hiddenTabs, "shopify", "mejorar") ? "mejorar" : allowedTabs.some(([key]) => key === pickedTab) ? pickedTab : allowedTabs[0]?.[0] || "";
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [issue, setIssue] = useState(openedTab ? "" : opened);
  const data = useShopifyData(supabase, reload);
  const rows = useMemo(() => boardRows(data.products, data.variants), [data.products, data.variants]);
  const stats = useMemo(() => summarize(rows), [rows]);
  const today = argentinaToday();
  const [period, setPeriod] = useState(7);
  const [metric, setMetric] = useState("amount");
  const week = useMemo(() => periodTotals(data.days, period, today), [data.days, period, today]);
  const month = useMemo(() => periodTotals(data.days, 30, today), [data.days, today]);
  const series = useMemo(() => dailySeries(data.days, period, today), [data.days, period, today]);
  const syncedAt = data.products.map((product) => product.synced_at).sort().at(-1);

  async function sync() {
    setBusy(true); setMessage("");
    try {
      const result = await callShopify({ op: "sync" }, session);
      setMessage(`Listo: ${result.products} productos, ${result.variants} variantes y ${result.orders} pedidos de 30 días.${result.pedidos?.added ? ` ${result.pedidos.added} pedidos nuevos pasaron a Entregas.` : ""}${result.errors?.length ? ` Aviso: ${result.errors.join(" · ")}` : ""}`);
      setReload((value) => value + 1);
    } catch (error) { setMessage(error.message); }
    setBusy(false);
  }

  // 30/11 (Felipe): si el aviso ya está activo se muestra un tilde verde, no el botón.
  const [hook, setHook] = useState("");
  useEffect(() => {
    if (!isAdmin || !session?.access_token) return undefined;
    let alive = true;
    callShopify({ op: "webhooks-status" }, session).then((result) => { if (alive) setHook(result.active ? "on" : "off"); }).catch(() => { if (alive) setHook("off"); });
    return () => { alive = false; };
  }, [isAdmin, session, reload]);

  // 28/11: aviso de pedidos nuevos → tarjeta verde en Entregas + mail a Brenda e info@ (se activa una vez).
  async function subscribe() {
    setBusy(true); setMessage("");
    try {
      const result = await callShopify({ op: "webhooks" }, session);
      setHook("on");
      setMessage(result.created?.length ? "Listo: Shopify ya avisa cada pedido nuevo." : "");
    } catch (error) { setMessage(error.message); }
    setBusy(false);
  }


  return (
    <div className="content-stack ml-board shopify-board">
      <section className="panel ml-board-head">
        <div className="ml-tabs" role="tablist" aria-label="Sección">
          {allowedTabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} onClick={() => setTab(key)}>{label}</button>)}
        </div>
        <div className="ml-toolbar">
          <span className="muted small">{data.status === "ready" ? `Actualizado ${when(syncedAt)}` : ""}</span>
          {isAdmin && <button type="button" className="secondary" disabled={busy} onClick={sync}><RefreshCw size={14} /> {busy ? "Actualizando…" : "Actualizar ahora"}</button>}
          {/* 01/12 (Felipe): solo un punto: verde = aviso de pedidos activo; rojo = no (tocándolo se activa). Se revisa con «Actualizar ahora». */}
          {isAdmin && hook === "on" && <span className="hook-dot on" role="img" aria-label="Aviso de pedidos activo" title="Aviso de pedidos activo" />}
          {isAdmin && hook === "off" && <button type="button" className="hook-dot off" disabled={busy} onClick={subscribe} aria-label="Aviso de pedidos apagado: tocá para activarlo" title="Aviso de pedidos apagado: tocá para activarlo" />}
        </div>
        {message && <p className="muted small" role="status">{message}</p>}
      </section>
      <div key={tab} className="ml-pane">
        {data.status === "loading" && <div className="ml-skeleton" role="status" aria-label="Cargando Shopify"><i /><i /><i /><i /></div>}
        {data.status === "error" && <Empty text="No se pudieron leer los datos de Shopify." />}
        {data.status === "offline" && <OfflineNotice what="Shopify" />}
        {(data.status === "missing" || (data.status === "ready" && data.products.length === 0)) && <Setup status={data.status} isAdmin={isAdmin} />}
        {data.status === "ready" && data.products.length > 0 && tab === "resumen" && (
          <>
            <section className="metric-grid ml-metric-grid">
              <article className="metric-card"><PackageCheck size={20} /><span>Productos activos</span><strong>{number(stats.active)}</strong><small className="muted">{number(stats.draft)} {stats.draft === 1 ? "borrador" : "borradores"} · {number(stats.other)} {stats.other === 1 ? "otro" : "otros"}</small></article>
              <article className="metric-card"><Layers size={20} /><span>Variantes</span><strong>{number(stats.variants)}</strong><small className="muted">{stats.total ? (stats.variants / stats.total).toLocaleString("es-AR", { maximumFractionDigits: 1 }) : "—"} por producto</small></article>
              <article className={`metric-card ${stats.withIssues ? "is-urgent" : ""}`}><TriangleAlert size={20} /><span>Con algo para mejorar</span><strong>{number(stats.withIssues)}</strong><small className="muted">de {number(stats.total)} productos</small></article>
              <article className="metric-card"><ShoppingBag size={20} /><span>Pedidos ({period} días)</span><strong>{number(week.current.orders)}</strong><Trend value={week.ordersChange} /></article>
              <article className="metric-card"><Wallet size={20} /><span>Facturado ({period} días)</span><strong>{money(week.current.amount)}</strong><Trend value={week.amountChange} /></article>
            </section>
            <section className="panel">
              <div className="panel-head">
                <div><span className="eyebrow">Ventas de la tienda</span><h2>Día por día</h2></div>
                <div className="segmented" role="tablist" aria-label="Período">
                  {[[7, "7 días"], [14, "14 días"], [30, "30 días"], [60, "60 días"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={period === key} className={period === key ? "selected" : ""} onClick={() => setPeriod(key)}>{label}</button>)}
                </div>
              </div>
              <div className="segmented" role="tablist" aria-label="Qué mostrar">
                {[["amount", "Facturado"], ["orders", "Pedidos"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={metric === key} className={metric === key ? "selected" : ""} onClick={() => setMetric(key)}>{label}</button>)}
              </div>
              <DailyChart days={series} metric={metric} currency="ARS" />
              <p className="muted small">Comparado con los {period} días anteriores. Los pedidos se guardan de los últimos 120 días.</p>
            </section>
            {data.days.length === 0 && <p className="muted small">Todavía no hay pedidos guardados: si la llave no tiene el permiso <code>read_orders</code>, aparecen en cero.</p>}
            <p className="muted small">Últimos 30 días: {number(month.current.orders)} pedidos · {money(month.current.amount)} (pedidos no cancelados, con IVA incluido tal cual los cobra Shopify).</p>
            <p className="muted small">Lo que hay que arreglar en la tienda está en Productos y canales → Productos → Mejoras.</p>
          </>
        )}
        {data.status === "ready" && data.products.length > 0 && tab === "mejorar" && <Products rows={rows} issue={issue} setIssue={setIssue} />}
        {data.status === "ready" && data.products.length > 0 && tab === "faltan" && <Missing supabase={supabase} products={data.products} variants={data.variants} session={session} />}
        {data.status === "ready" && data.products.length > 0 && tab === "operacion" && <Operation orders={data.orders || []} session={session} isAdmin={isAdmin} />}
        {data.status === "ready" && data.products.length > 0 && tab === "ordenar" && <Organize products={data.products} variants={data.variants} session={session} supabase={supabase} />}
      </div>
    </div>
  );
}
