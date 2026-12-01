import { useEffect, useMemo, useState } from "react";
import { Copy, Plus, Printer, Search, Trash2, X } from "lucide-react";
import { currentListPrices } from "./assistant-prices.mjs";
import { loadDollar } from "./product-hub-data.js";
import { loadStock, normCode, stockLabel } from "./quote-stock.mjs";
import { MODES, ars, channelRefs, lineTotals, pickRow, quoteTotals, rarePrice, usd, whatsappText, wholesaleWarnings } from "./quote-model.mjs";
import { loadBoughtTogether, loadClientHistory } from "./quote-client.mjs";
import { loadRules, ruleRows } from "./quote-rules.mjs";
import { deleteShared, deleteTemplate, loadShared, readTemplates, saveShared, templateFrom } from "./quote-templates.mjs";
import { STATUSES, linesFromItems, listQuotes, quoteNumber, quoteRow, saveQuote, setQuoteStatus } from "./quote-store.js";

// Poliplast App (26/11): el cotizador adentro de la app, con el diseño de la app. Lee el catálogo y las listas de
// precios de siempre (en USD), muestra de referencia el precio en Mercado Libre y Shopify por SKU, avisa el mínimo
// mayorista y arma el texto para WhatsApp. No guarda ventas: una cotización no es una venta.
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export async function searchVariants(supabase, text) {
  const words = plain(text).split(/[^a-z0-9.-]+/).filter((word) => word.length > 1).slice(0, 3);
  if (!words.length) return [];
  let query = supabase.from("catalog_variants").select("id,sku,name,product_id,unit,attributes").eq("active", true);
  for (const word of words) query = query.or(`name.ilike.%${word}%,sku.ilike.%${word}%`);
  let { data: variants } = await query.limit(20);
  if (!variants?.length) {
    let products = supabase.from("catalog_products").select("id");
    for (const word of words) products = products.ilike("name", `%${word}%`);
    const { data } = await products.limit(10);
    if (data?.length) ({ data: variants } = await supabase.from("catalog_variants").select("id,sku,name,product_id,unit,attributes").eq("active", true).in("product_id", data.map((row) => row.id)).limit(20));
  }
  if (!variants?.length) return [];
  const { data: products } = await supabase.from("catalog_products").select("id,name,brand,family").in("id", [...new Set(variants.map((variant) => variant.product_id))]);
  const byId = new Map((products || []).map((product) => [product.id, product]));
  return variants.map((variant) => {
    const product = byId.get(variant.product_id) || {};
    const base = product.name || "";
    return { ...variant, brand: product.brand || "", family: product.family || "", name: base && !plain(variant.name).includes(plain(base)) ? `${base} · ${variant.name}` : variant.name };
  });
}

export async function loadLineData(supabase, variant, lists) {
  const [prices, photo, ml, shop] = await Promise.all([
    supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").eq("variant_id", variant.id),
    supabase.from("catalog_product_photos").select("url").eq("product_id", variant.product_id).limit(1),
    variant.sku ? supabase.from("ml_items").select("title,permalink,status,price,sold_quantity,sku,variation_skus").eq("sku", variant.sku).limit(20) : { data: [] },
    variant.sku ? supabase.from("shopify_variants").select("sku,price,compare_at_price").eq("sku", variant.sku).limit(5) : { data: [] },
  ]);
  const [entry] = currentListPrices({ variants: [variant], prices: prices.data || [], lists, today: today() });
  return { rows: entry?.rows || [], photo: photo.data?.[0]?.url || "", refs: channelRefs(variant.sku, { mlItems: ml.data || [], shopVariants: shop.data || [] }) };
}

export function QuoteBuilder({ supabase, userId = "", clients = [], initialClient = null, sellerName = "", onQuoted = null, onFollowUp = null, onCloseFollowUp = null, isAdmin = false }) {
  const [screen, setScreen] = useState("historial"); // 01/12 (Felipe): la pantalla principal es el historial
  const [saved, setSaved] = useState(null); // { id, number, status }
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState([]);
  const [payments, setPayments] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [dollar, setDollar] = useState(null);
  const [client, setClient] = useState(initialClient?.company || "");
  const [mode, setMode] = useState("minorista");
  const [paymentId, setPaymentId] = useState("");
  const [validDays, setValidDays] = useState(7);
  const [text, setText] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState([]);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState("");
  const [stock, setStock] = useState({ map: new Map(), at: "" });
  const [history12, setHistory12] = useState(null); // lo que compró el cliente (Contabilium)
  const [together, setTogether] = useState([]);
  const [preview, setPreview] = useState(false);
  const [rules, setRules] = useState([]);
  const [localTemplates, setLocalTemplates] = useState(() => readTemplates()); // viejas, solo en este navegador
  const [shared, setShared] = useState([]);
  const templates = useMemo(() => [...shared, ...localTemplates.map((item) => ({ ...item, mine: true, shared: false }))], [shared, localTemplates]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status").then(({ data }) => setLists(data || []));
    supabase.from("payment_policies").select("id,name,customer_text,discount_percent,surcharge_percent,active,sort_order").eq("active", true).order("sort_order").then(({ data }) => setPayments(data || []));
    supabase.from("wholesale_order_policies").select("brand,threshold_net_usd,mix_products,active").then(({ data }) => setPolicies(data || []));
    loadDollar().then(setDollar);
    loadStock(supabase).then(setStock);
    loadRules(supabase).then(setRules);
    loadShared(supabase, userId).then((rows) => { if (rows) setShared(rows); });
    listQuotes(supabase).then(setHistory).catch(() => setHistory([]));
  }, [supabase]);

  useEffect(() => {
    if (!supabase || text.trim().length < 2) { setResults([]); return undefined; }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => searchVariants(supabase, text).then((rows) => { if (alive) { setResults(rows); setSearching(false); } }), 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, text]);

  const [pickedCuit, setPickedCuit] = useState("");
  const chosenCuit = useMemo(() => pickedCuit || clients.find((item) => plain(item.company) === plain(client))?.cuit || "", [clients, client, pickedCuit]);
  // Lo que ya compró el cliente (copia de Contabilium), cuando se deja de escribir el nombre.
  useEffect(() => {
    if (!supabase || client.trim().length < 4) { setHistory12(null); return undefined; }
    let alive = true;
    const timer = setTimeout(() => loadClientHistory(supabase, client, { cuit: chosenCuit }).then((data) => { if (alive) setHistory12(data); }).catch(() => { if (alive) setHistory12(null); }), 700);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, client, chosenCuit]);
  const lineCodes = lines.map((line) => line.sku).filter(Boolean).join("|");
  useEffect(() => {
    if (!supabase || !lineCodes) { setTogether([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => loadBoughtTogether(supabase, lineCodes.split("|")).then((rows) => { if (alive) setTogether(rows); }).catch(() => { if (alive) setTogether([]); }), 600);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, lineCodes]);

  // El modo de cada renglón sigue al general hasta que se cambie a mano en el renglón.
  // Una cotización guardada abre con el precio congelado (el del momento) hasta «Actualizar precios de hoy».
  // Reglas comerciales por cantidad (commercial_rules) antes que la lista, como el cotizador de siempre.
  const byRule = useMemo(() => ruleRows(lines, rules, { rate: dollar?.rate || 0 }), [lines, rules, dollar]);
  const priced = useMemo(() => lines.map((line) => ({ ...line, row: line.frozenRow || byRule.get(line.key) || pickRow(line.rows, line.mode, line.quantity) })), [lines, byRule]);
  const frozen = lines.some((line) => line.frozenRow);
  const payment = payments.find((item) => item.id === paymentId) || null;
  const totals = quoteTotals(priced, { payment });
  const warnings = wholesaleWarnings(priced, policies);

  const add = async (variant) => {
    setText("");
    setResults([]);
    const key = `${variant.id}-${Date.now()}`;
    setLines((current) => [...current, { key, ...variant, quantity: 1, mode, rows: [], loading: true }]);
    const data = await loadLineData(supabase, variant, lists);
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...data, loading: false } : line)));
  };
  // Sumar un producto por su código (desde lo que compró el cliente o lo que se suele comprar junto).
  const addByCode = async (code) => {
    const rows = await searchVariants(supabase, code);
    const exact = rows.find((row) => normCode(row.sku) === normCode(code));
    if (exact || rows[0]) add(exact || rows[0]);
    else setMessage(`El código ${code} no está en el catálogo.`);
  };
  // Plantillas: un grupo de productos con cantidades; los precios se toman del día al cargarla.
  const applyTemplate = async (id) => {
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    const stamp = Date.now();
    const fresh = template.items.map((item, index) => ({ ...item, key: `${item.id}-${stamp}-${index}`, mode: item.mode || mode, rows: [], loading: true }));
    setLines((current) => [...current, ...fresh]);
    const data = await Promise.all(fresh.map((line) => loadLineData(supabase, line, lists).catch(() => ({ rows: [] }))));
    setLines((current) => current.map((line) => { const at = fresh.findIndex((item) => item.key === line.key); return at < 0 ? line : { ...line, ...data[at], loading: false }; }));
    setMessage(`Plantilla «${template.name}» cargada con los precios de hoy.`);
  };
  // Se guardan compartidas (todo el equipo las ve). Las viejas del navegador se pueden «Compartir».
  const shareTemplate = async (template) => {
    try {
      const saved = await saveShared(supabase, template);
      setShared((current) => [...current, saved].sort((a, b) => a.name.localeCompare(b.name)));
      return saved;
    } catch (failure) { setMessage(`No se pudo guardar la plantilla: ${failure.message || failure}`); return null; }
  };
  const keepTemplate = async () => {
    const name = window.prompt("Nombre de la plantilla (por ejemplo «Kit techo 100 m²»). La va a ver todo el equipo:");
    if (!name || !name.trim()) return;
    if (await shareTemplate(templateFrom(name, lines))) setMessage(`Plantilla «${name.trim()}» guardada para todo el equipo.`);
  };
  const moveLocal = async (template) => {
    if (await shareTemplate(template)) { setLocalTemplates(deleteTemplate(template.id)); setMessage(`«${template.name}» ahora la ve todo el equipo.`); }
  };
  const dropTemplate = async (template) => {
    if (!window.confirm(`¿Borrar la plantilla «${template.name}»${template.shared ? " para todo el equipo" : ""}?`)) return;
    if (!template.shared) { setLocalTemplates(deleteTemplate(template.id)); return; }
    try { await deleteShared(supabase, template.id); setShared((current) => current.filter((item) => item.id !== template.id)); }
    catch (failure) { setMessage(`No se pudo borrar: ${failure.message || failure}`); }
  };
  const update = (key, change) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change, ...("quantity" in change || "mode" in change ? { frozenRow: null } : {}) } : line)));
  const changeMode = (value) => { setMode(value); setLines((current) => current.map((line) => ({ ...line, mode: value }))); };

  const persist = async (status) => {
    if (!userId) { setMessage("Para guardar hace falta haber entrado con tu cuenta."); return null; }
    setBusy(true);
    try {
      const number = saved?.number || quoteNumber();
      const row = quoteRow({ id: saved?.id, number, userId, client, mode, payment, validDays, dollar, status });
      const result = await saveQuote(supabase, { quote: row, lines: priced });
      const next = { id: result.id, number: result.quote_number, status: result.status };
      // Precios congelados desde que se guarda.
      setLines((current) => current.map((line, index) => ({ ...line, frozenRow: priced[index]?.row || line.frozenRow || null })));
      if (status === "enviada" && saved?.status !== "enviada") onFollowUp?.({ number: next.number, client });
      setSaved(next);
      return next;
    } catch (failure) {
      setMessage(`No se pudo guardar: ${failure.message || failure}`);
      return null;
    } finally { setBusy(false); }
  };
  const copy = async () => {
    const result = await persist(saved?.status === "aceptada" || saved?.status === "rechazada" ? saved.status : "enviada");
    const textOut = whatsappText({ client, lines: priced, totals, dollar, payment, validDays, seller: sellerName }) + (result ? `\nPresupuesto ${result.number}` : "");
    try { await navigator.clipboard.writeText(textOut); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setMessage("No se pudo copiar: seleccioná el texto a mano."); }
  };
  const refreshPrices = async () => {
    setBusy(true);
    const fresh = await Promise.all(lines.map((line) => (line.id ? loadLineData(supabase, { id: line.id, product_id: line.product_id, sku: line.sku }, lists).catch(() => null) : null)));
    setLines((current) => current.map((line, index) => (fresh[index] ? { ...line, ...fresh[index], frozenRow: null } : { ...line, frozenRow: null })));
    setBusy(false);
    setMessage("Precios actualizados a la lista de hoy. Guardá para que quede así.");
  };
  const loadHistory = async () => {
    setHistory(null);
    try { setHistory(await listQuotes(supabase)); } catch (failure) { setHistory([]); setMessage(`No se pudo leer el historial: ${failure.message || failure}`); }
  };
  const openQuote = (entry, duplicate = false) => {
    setClient(entry.quote.client_name || "");
    setMode(entry.summary.mode);
    setPaymentId(payments.some((item) => item.id === entry.quote.payment_method) ? entry.quote.payment_method : "");
    setValidDays(entry.quote.valid_days || 7);
    setLines(linesFromItems(entry.items).map((line) => (duplicate ? { ...line, frozenRow: null } : line)));
    setSaved(duplicate ? null : { id: entry.quote.id, number: entry.quote.quote_number, status: entry.quote.status });
    setMessage(duplicate ? "Copia nueva con los precios de hoy: todavía no está guardada." : "");
    setScreen("nueva");
  };
  const changeStatus = async (entry, status) => {
    try {
      await setQuoteStatus(supabase, entry.quote.id, status, userId);
      if (status === "aceptada" || status === "rechazada" || status === "facturada") onCloseFollowUp?.(entry.quote.quote_number);
      if (status === "enviada" && entry.quote.status !== "enviada") onFollowUp?.({ number: entry.quote.quote_number, client: entry.quote.client_name });
      setHistory((current) => current.map((row) => (row.quote.id === entry.quote.id ? { ...row, quote: { ...row.quote, status } } : row)));
    } catch (failure) {
      const text = String(failure.message || failure);
      setMessage(status === "facturada" && /check|constraint/i.test(text) ? "«Facturado» todavía no está habilitado en la base: falta un cambio que se aplica con el OK de Felipe." : `No se pudo cambiar el estado: ${text}`);
    }
  };
  const startNew = () => { setLines([]); setSaved(null); setClient(""); setPickedCuit(""); setMessage(""); setScreen("nueva"); };
  const markQuoted = () => {
    const found = clients.find((item) => plain(item.company) === plain(client));
    if (!found || !onQuoted) { setMessage("Para marcar «Coticé hoy», elegí un cliente de tu cartera."); return; }
    onQuoted(found.id);
    setMessage(`Listo: ${found.company} queda con «Coticé hoy» (no es una venta).`);
  };

  if (!supabase) return <section className="panel"><p className="muted">Presupuestos necesita la conexión con la base.</p></section>;
  const statusLabel = Object.fromEntries(STATUSES);
  const backToHistory = () => { setScreen("historial"); loadHistory(); };
  if (screen === "historial") return (
    <div className="quote-builder content-stack">
      <div className="quote-top">
        <h2>Presupuestos</h2>
        <button type="button" className="primary" onClick={startNew}><Plus size={16} /> Nuevo presupuesto</button>
      </div>
      <section className="panel">
        {history === null ? <p className="muted">Cargando…</p> : history.length === 0 ? <p className="muted">Todavía no hay presupuestos guardados. Tocá «Nuevo presupuesto» para armar el primero.</p> : (
          <ul className="quote-history">
            {history.map((entry) => (
              <li key={entry.quote.id}>
                <div className="quote-history-main">
                  <strong>{entry.quote.client_name || "Sin cliente"}</strong>
                  <span className="muted small">{entry.quote.quote_number} · {entry.summary.issued} · vence {entry.summary.expires} · {entry.summary.lines} producto{entry.summary.lines === 1 ? "" : "s"}{entry.summary.first ? ` (${entry.summary.first}${entry.summary.lines > 1 ? "…" : ""})` : ""}</span>
                </div>
                <strong className="quote-history-total">{usd(entry.summary.totals.gross)}</strong>
                <select aria-label="Estado" className={`quote-status st-${entry.quote.status}`} value={entry.quote.status} onChange={(event) => changeStatus(entry, event.target.value)}>
                  {STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <div className="quote-history-actions">
                  <button type="button" className="secondary" onClick={() => openQuote(entry)}>Abrir</button>
                  <button type="button" className="secondary" onClick={() => openQuote(entry, true)}>Duplicar</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {message && <p className="muted small" role="status">{message}</p>}
    </div>
  );
  return (
    <div className="quote-builder content-stack">
      <div className="quote-top">
        <button type="button" className="secondary" onClick={backToHistory}>← Historial</button>
        <h2>{saved ? `Presupuesto ${saved.number}` : "Nuevo presupuesto"}</h2>
      </div>
      {saved && <p className="quote-saved small">Guardada como <b>{saved.number}</b> · {statusLabel[saved.status] || saved.status}{frozen ? " · precios del día del presupuesto" : ""} {frozen && <button type="button" className="danger-link" disabled={busy} onClick={refreshPrices}>Actualizar precios de hoy</button>}</p>}
      <section className="panel quote-head">
        <label className="quote-client-field">Cliente
          <ClientPicker supabase={supabase} clients={clients} value={client} onChange={(name, cuit = "") => { setClient(name); setPickedCuit(cuit); }} />
        </label>
        {templates.length > 0 && (
          <div className="quote-templates">
            <span className="muted small">Plantillas:</span>
            {templates.map((item) => (
              <span key={item.id} className="quote-template">
                <button type="button" className="secondary" title={item.shared ? `De ${item.by || "el equipo"}` : "Solo en este navegador"} onClick={() => applyTemplate(item.id)}>{item.name} <span className="muted small">· {item.items.length}{item.shared ? "" : " · solo acá"}</span></button>
                {!item.shared && <button type="button" className="ghost small" onClick={() => moveLocal(item)}>Compartir</button>}
                {(item.mine || isAdmin) && <button type="button" className="ghost" aria-label={`Borrar plantilla ${item.name}`} onClick={() => dropTemplate(item)}><X size={14} /></button>}
              </span>
            ))}
          </div>
        )}
        <div className="quote-search">
          <Search size={18} />
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscá un producto por nombre o SKU (ej. 618, PU-46, balde 10)" aria-label="Buscar producto" />
        </div>
        {(searching || results.length > 0) && (
          <ul className="quote-results">
            {searching && !results.length && <li className="muted small">Buscando…</li>}
            {results.map((variant) => (
              <li key={variant.id}><button type="button" onClick={() => add(variant)}><strong>{variant.name}</strong><span className="muted small">{variant.sku || "sin SKU"}{variant.brand ? ` · ${variant.brand}` : ""}</span><StockBadge stock={stock} sku={variant.sku} /></button></li>
            ))}
          </ul>
        )}
      </section>

      {history12 && <ClientHistory data={history12} onAdd={addByCode} />}

      <section className="panel quote-conditions">
        <h3>Condiciones</h3>
        <div className="quote-fields">
          <label>Lista de precios
            <div className="segmented" role="tablist" aria-label="Lista de precios">
              {MODES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "selected" : ""} onClick={() => changeMode(id)}>{label}</button>)}
            </div>
          </label>
          <label>Forma de pago
            <select value={paymentId} onChange={(event) => setPaymentId(event.target.value)}>
              <option value="">Sin elegir</option>
              {payments.map((item) => <option key={item.id} value={item.id}>{item.name}{Number(item.discount_percent) ? ` (−${Number(item.discount_percent)} %)` : ""}{Number(item.surcharge_percent) ? ` (+${Number(item.surcharge_percent)} %)` : ""}</option>)}
            </select>
          </label>
          <label>Válido por
            <select value={validDays} onChange={(event) => setValidDays(Number(event.target.value))}>{[3, 7, 15, 30].map((days) => <option key={days} value={days}>{days} días</option>)}</select>
          </label>
        </div>
        <p className="quote-effect small" role="status">{conditionsEffect({ mode, payment, totals, validDays, hasLines: priced.length > 0 })}</p>
      </section>

      {priced.length === 0 ? (
        <section className="panel quote-empty"><p className="muted">Buscá un producto para empezar.</p></section>
      ) : (
        <section className="panel quote-lines">
          {priced.map((line) => {
            const total = lineTotals(line);
            return (
              <article key={line.key} className="quote-line">
                {line.photo ? <img src={line.photo} alt="" loading="lazy" /> : <div className="quote-photo-empty" aria-hidden="true" />}
                <div className="quote-line-main">
                  <strong>{line.name}</strong>
                  <span className="muted small">{line.sku || "sin SKU"}{line.brand ? ` · ${line.brand}` : ""}{line.row ? ` · ${line.row.list}` : ""}{line.row?.fallback ? " (no hay lista de ese tipo)" : ""}</span>
                  <StockBadge stock={stock} sku={line.sku} />
                  {line.loading && <span className="muted small">Cargando precio…</span>}
                  {!line.loading && !line.row && <span className="quote-warn small">Sin precio vigente en las listas.</span>}
                  <span className="quote-refs small">
                    {line.refs?.ml ? <a href={line.refs.ml.permalink} target="_blank" rel="noreferrer">Mercado Libre {ars(line.refs.ml.price)}</a> : <span className="muted">Sin publicación activa en ML</span>}
                    {line.refs?.shopify ? <span>Shopify {ars(line.refs.shopify.price)}</span> : null}
                    {dollar?.rate && line.row ? <span className="muted">Lista en pesos {ars(line.row.gross * dollar.rate)}</span> : null}
                  </span>
                  {(() => { const rare = rarePrice(line, dollar?.rate); return rare ? <span className="quote-warn small" title="Revisá el precio de lista o si el SKU es de otro tamaño o pack.">⚠ Precio raro: {rare.channel} {ars(rare.price)} contra la lista minorista {ars(rare.listArs)} ({String(rare.ratio).replace(".", ",")} veces)</span> : null; })()}
                </div>
                <div className="quote-line-controls">
                  <select aria-label="Lista del renglón" value={line.mode} onChange={(event) => update(line.key, { mode: event.target.value })}>{MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                  <input type="number" min="1" inputMode="numeric" aria-label="Cantidad" value={line.quantity} onChange={(event) => update(line.key, { quantity: Math.max(1, Number(event.target.value) || 1) })} />
                  <div className="quote-line-price">
                    <span>{line.row ? `${usd(line.row.gross)} c/u` : "—"}</span>
                    <strong>{usd(total.gross)}</strong>
                  </div>
                  <button type="button" className="ghost" aria-label={`Quitar ${line.name}`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}><Trash2 size={16} /></button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {together.length > 0 && (
        <section className="panel quote-together">
          <h3>Se suele comprar junto</h3>
          <p className="muted small">En las facturas del último año donde salió alguno de estos productos.</p>
          <div className="quote-chips">{together.map((item) => <button key={item.code} type="button" className="secondary" onClick={() => addByCode(item.code)}><Plus size={14} /> {item.name || item.code} <span className="muted small">· {item.times} veces</span></button>)}</div>
        </section>
      )}

      {warnings.map((warning) => (
        <p key={warning.brand} className="demo-msg quote-warn" role="status">Mayorista {warning.brand}: el mínimo es {usd(warning.min)} neto y vas {usd(warning.net)} (faltan {usd(warning.missing)}). Si no se llega, va a precio minorista.</p>
      ))}

      {priced.length > 0 && (
        <section className="metric-grid quote-totals">
          <article className="metric-card"><span>Neto (+ IVA)</span><strong>{usd(totals.net)}</strong><small>IVA {usd(totals.vat)}</small></article>
          <article className="metric-card is-strong"><span>Total final</span><strong>{usd(totals.gross)}</strong><small>{payment ? payment.name : "IVA incluido"}</small></article>
          <article className="metric-card"><span>En pesos</span><strong>{dollar?.rate ? ars(totals.gross * dollar.rate) : "—"}</strong><small>{dollar?.rate ? `Dólar BNA ${ars(dollar.rate)}` : "Sin cotización del dólar"}</small></article>
        </section>
      )}
      {priced.length > 0 && (
        <div className="quote-actions">
          <button type="button" className="primary" disabled={busy} onClick={copy}><Copy size={16} /> {copied ? "Copiado ✓" : "Copiar para WhatsApp"}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => persist(saved?.status || "borrador")}>{busy ? "Guardando…" : "Guardar"}</button>
          <button type="button" className="secondary" onClick={keepTemplate}>Guardar como plantilla</button>
          <button type="button" className="secondary" onClick={() => setPreview(true)}><Printer size={16} /> Imprimir o PDF</button>
          <button type="button" className="secondary" onClick={markQuoted}>Coticé hoy</button>
          <button type="button" className="secondary" onClick={startNew}>Empezar otra</button>
        </div>
      )}
      {message && <p className="muted small" role="status">{message}</p>}
      {preview && <QuotePrint client={client} lines={priced} totals={totals} dollar={dollar} payment={payment} validDays={validDays} seller={sellerName} number={saved?.number || ""} onClose={() => setPreview(false)} />}
    </div>
  );
}

// Lo que cambian las condiciones, en palabras y con el número (Felipe 01/12: «que se vea el efecto en el total»).
export function conditionsEffect({ mode, payment, totals, validDays, hasLines }) {
  const parts = [mode === "mayorista" ? "Precio mayorista (respeta el mínimo de compra de cada marca)" : "Precio minorista"];
  if (payment) {
    const pct = Number(payment.discount_percent) || 0;
    const plus = Number(payment.surcharge_percent) || 0;
    if (pct && hasLines) parts.push(`${payment.name}: ${pct} % menos (ahorra ${usd(totals.gross / totals.factor - totals.gross)})`);
    else if (plus && hasLines) parts.push(`${payment.name}: ${plus} % más (suma ${usd(totals.gross - totals.gross / totals.factor)})`);
    else parts.push(pct ? `${payment.name}: ${pct} % menos` : plus ? `${payment.name}: ${plus} % más` : `${payment.name}: sin cambio de precio`);
  } else parts.push("forma de pago sin elegir");
  parts.push(`el precio se mantiene ${validDays} días`);
  return `${parts.join(" · ")}.`;
}

const shortDay = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");

// Lo que compró el cliente según Contabilium (solo lectura). Sin datos no se muestra.
export function ClientHistory({ data, onAdd }) {
  if (!data.found) return <section className="panel quote-client"><p className="muted small">Este nombre no aparece en las facturas de Contabilium de los últimos 2 años.</p></section>;
  return (
    <section className="panel quote-client">
      <h3>Lo que ya sabemos de {data.names[0] || "este cliente"}</h3>
      <div className="quote-client-facts small">
        <span>Última compra <b>{shortDay(data.lastPurchase)}</b></span>
        <span>Compras en 12 meses <b>{data.purchases12}</b></span>
        <span>Facturado 12 meses <b>{usd(data.usd12)}</b> <span className="muted">neto</span></span>
        {data.saldo > 0 && <span className="quote-warn">Saldo pendiente <b>{ars(data.saldo)}</b></span>}
        {data.lastQuote && <span>Última cotización en Contabilium <b>{shortDay(data.lastQuote)}</b></span>}
        <span className="muted">{data.companies.join(", ")}</span>
      </div>
      {data.products.length > 0 && (
        <>
          <p className="muted small">Lo que más compró (tocá para sumarlo):</p>
          <div className="quote-chips">{data.products.map((item) => <button key={item.code} type="button" className="secondary" onClick={() => onAdd(item.code)}><Plus size={14} /> {item.name || item.code} <span className="muted small">· {item.times} {item.times === 1 ? "vez" : "veces"}, última {shortDay(item.last)}</span></button>)}</div>
        </>
      )}
      {data.lastInvoices?.length > 0 && (
        <details className="quote-invoices" open>
          <summary>Últimas {data.lastInvoices.length} facturas</summary>
          <ul>
            {data.lastInvoices.map((invoice) => (
              <li key={invoice.id}>
                <div className="quote-invoice-head small"><b>{shortDay(invoice.fecha)}</b> <span>{invoice.tipo} {invoice.numero}</span> <span className="muted">{invoice.company}</span> {invoice.usd > 0 && <b className="quote-invoice-total">{usd(invoice.usd)} neto</b>}</div>
                {invoice.lines.length ? (
                  <ul className="quote-invoice-lines small">
                    {invoice.lines.map((line, index) => (
                      <li key={`${line.code}-${index}`}>
                        <span>{line.qty} × {line.name || line.code}</span>
                        <span className="muted">{line.unitUsd ? `${usd(line.unitUsd)} c/u` : ""}</span>
                        {line.code && <button type="button" className="ghost small" onClick={() => onAdd(line.code)} aria-label={`Sumar ${line.name || line.code}`}><Plus size={14} /></button>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted small">Sin detalle de productos en la copia de Contabilium.</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// Vista para imprimir o guardar en PDF (el navegador ofrece «Guardar como PDF»). Siempre en claro.
export function QuotePrint({ client, lines, totals, dollar, payment, validDays, seller, number, onClose }) {
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  return (
    <div className="quote-print-layer" role="dialog" aria-modal="true" aria-label="Vista para imprimir">
      <div className="quote-print-bar">
        <button type="button" className="primary" onClick={() => window.print()}><Printer size={16} /> Imprimir o guardar PDF</button>
        <button type="button" className="secondary" onClick={onClose}><X size={16} /> Cerrar</button>
      </div>
      <article className="quote-print">
        <header>
          <img src="/poliplast-logo.png" alt="Grupo Poliplast" onError={(event) => { event.currentTarget.style.display = "none"; }} />
          <div>
            <h1>Presupuesto{number ? ` ${number}` : ""}</h1>
            <p>Fecha {shortDay(today)} · válida por {validDays} días</p>
            {client && <p>Cliente: <b>{client}</b></p>}
          </div>
        </header>
        <table>
          <thead><tr><th>Producto</th><th>Cant.</th><th>Precio c/u</th><th>Subtotal</th></tr></thead>
          <tbody>
            {lines.filter((line) => line.row).map((line) => (
              <tr key={line.key}>
                <td><div className="quote-print-product">{line.photo ? <img src={line.photo} alt="" /> : null}<span><b>{line.name}</b>{line.sku ? <small> {line.sku}</small> : null}</span></div></td>
                <td>{line.quantity}</td>
                <td>{usd(line.row.gross)}</td>
                <td>{usd(lineTotals(line).gross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="quote-print-totals">
          <p>Neto {usd(totals.net)} + IVA {usd(totals.vat)}</p>
          <p className="quote-print-total">Total {usd(totals.gross)}</p>
          {dollar?.rate ? <p>Equivale a {ars(totals.gross * dollar.rate)} al dólar BNA {ars(dollar.rate)}</p> : null}
          {payment?.name ? <p>Forma de pago: {payment.name}{payment.customer_text ? ` (${payment.customer_text})` : ""}</p> : null}
        </div>
        <footer>
          <p>Precios en dólares, IVA incluido, válidos por {validDays} días y sujetos a stock.</p>
          {seller ? <p>{seller} · Grupo Poliplast</p> : <p>Grupo Poliplast</p>}
        </footer>
      </article>
    </div>
  );
}

// 01/12 (Felipe: «busco cliente y nada»): busca en la cartera Y en las fichas de Contabilium (todas las empresas).
function ClientPicker({ supabase, clients = [], value, onChange }) {
  const [found, setFound] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const term = value.trim();
    if (!open || term.length < 2) { setFound([]); return undefined; }
    let alive = true;
    const own = clients.filter((item) => plain(item.company).includes(plain(term))).slice(0, 6).map((item) => ({ name: item.company, cuit: item.cuit || "", from: "cartera" }));
    setFound(own);
    if (!supabase?.from) return undefined;
    const safe = term.replace(/[%,()*]/g, " ").trim();
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase.from("contabilium_clientes").select("company,razon_social,cuit").or(`razon_social.ilike.%${safe}%,cuit.ilike.%${safe.replace(/\D/g, "") || safe}%`).limit(20);
        if (!alive) return;
        const seen = new Set(own.map((item) => plain(item.name)));
        const extra = [];
        for (const row of data || []) {
          const name = String(row.razon_social || "").trim();
          if (!name || seen.has(plain(name))) continue;
          seen.add(plain(name));
          extra.push({ name, cuit: row.cuit || "", from: row.company || "Contabilium" });
        }
        setFound([...own, ...extra].slice(0, 15));
      } catch { /* queda lo de la cartera */ }
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, clients, value, open]);
  return (
    <span className="client-picker">
      <input value={value} onChange={(event) => { onChange(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)} placeholder="Empresa, nombre o CUIT" autoComplete="off" />
      {open && found.length ? (
        <ul className="client-picker-list" role="listbox">
          {found.map((item) => (
            <li key={`${item.name}|${item.cuit}`}><button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(item.name, item.cuit); setOpen(false); }}>
              <strong>{item.name}</strong><span className="muted small">{item.cuit ? `CUIT ${item.cuit} · ` : ""}{item.from === "cartera" ? "tu cartera" : item.from}</span>
            </button></li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}

// Stock de Contabilium por depósito (V. Domínico y Mar del Plata), sin dato no muestra nada.
function StockBadge({ stock, sku }) {
  const label = sku ? stockLabel(stock.map.get(normCode(sku))) : null;
  if (!label) return null;
  const when = stock.at ? new Date(stock.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  return <span className={`stock-badge ${label.tone === "ok" ? "is-ok" : "is-none"}`} title={when ? `Contabilium, actualizado ${when}` : "Contabilium"}>{label.text}</span>;
}
