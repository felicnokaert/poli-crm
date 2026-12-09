import { moveActive } from "./combobox-nav.mjs";
import { ClientCatalog } from "./ClientCatalog.jsx";
import { QUOTER_TABS, visibleTabs } from "./screen-tabs.mjs";
import { CountPhotoButton, StockPhotoButton } from "./StockPhotoTools.jsx";
import { useEffect, useMemo, useState } from "react";
import { Copy, Mail, MessageCircle, Plus, Printer, Search, Trash2, X } from "lucide-react";
import { loadDollar } from "./product-hub-data.js";
import { loadStock, normCode, stockLabel } from "./quote-stock.mjs";
import { MODES, ars, lineTotals, listGap, pickRow, quoteTotals, rarePrice, usd, wholesaleWarnings } from "./quote-model.mjs";
import { loadBoughtTogether, loadClientHistory } from "./quote-client.mjs";
import { loadRules, ruleRows } from "./quote-rules.mjs";
import { deleteShared, deleteTemplate, loadShared, readTemplates, saveShared, templateFrom } from "./quote-templates.mjs";
import { STATUSES, contabiliumNumber, deleteQuote, existsInContabilium, linesFromItems, listQuotes, missingColumn, quoteNumber, quoteRow, saveContabiliumNumber, saveQuote, setQuoteStatus } from "./quote-store.js";
import { OfflineNotice } from "./StateNotice.jsx";
import QtyInput from "./QtyInput.jsx";
import { FrenoAviso } from "./CobranzaReclamos.jsx";
import { quoteContact, quoteGaps, quoteGapsQuestion, quoteMailLink, quoteMessage, quoteWhatsappLink } from "./quote-send.mjs";
import { COMPANIES, POINTS_OF_SALE, companyLabel } from "./billing-view.mjs";
import { mostradorFromQuote, quoteMarker } from "./quote-to-mostrador.mjs";
import { createOrder, findOrderFromQuote } from "./mostrador-store.js";
import { loadLineData, searchVariants } from "./quote-catalog.js";
import { ObraQuote } from "./ObraQuote.jsx";
import { isObraQuote } from "./obra-quote.mjs";
import Recommended from "./Recommended.jsx";
import { recommendFor } from "./quote-recommend.mjs";

export { loadLineData, searchVariants };

// Poliplast App (26/11): el cotizador adentro de la app, con el diseño de la app. Lee el catálogo y las listas de
// precios de siempre (en USD), muestra de referencia el precio en Mercado Libre y Shopify por SKU, avisa el mínimo
// mayorista y arma el texto para WhatsApp. No guarda ventas: una cotización no es una venta.
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function QuoteBuilder({ supabase, userId = "", clients = [], initialClient = null, sellerName = "", onQuoted = null, onFollowUp = null, onCloseFollowUp = null, isAdmin = false, who = "", onOpenClient = null, canMostrador = false, onOpenMostrador = null, photo = null, allowsTab = null }) {
  const [screen, setScreen] = useState("historial");
  // 9/12: pestañas de Presupuestos (Mis presupuestos · Catálogo para clientes), desde src/screen-tabs.mjs.
  const quoterTabs = visibleTabs(QUOTER_TABS, allowsTab);
  const [quoterTab, setQuoterTab] = useState("presupuestos"); // 01/12 (Felipe): la pantalla principal es el historial
  const [obraEntry, setObraEntry] = useState(null); // 7/12: presupuesto de obra abierto (null = nuevo)
  const [saved, setSaved] = useState(null); // { id, number, status, cbCompany, cbNumber }
  const [cbInput, setCbInput] = useState("");
  const [cbFound, setCbFound] = useState(null); // ¿el número cargado figura en la copia de Contabilium?
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState([]);
  const [payments, setPayments] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [dollar, setDollar] = useState(null);
  const [client, setClient] = useState(initialClient?.company || "");
  const [mode, setMode] = useState("minorista");
  // 02/12 (Felipe): unidad de negocio y punto de venta del presupuesto (para Contabilium, más adelante).
  const [unit, setUnit] = useState("");
  const [pv, setPv] = useState("");
  const [unitFrom, setUnitFrom] = useState(""); // "factura" si se completó solo con la última factura del cliente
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
  const [pickedExtra, setPickedExtra] = useState({}); // mail y teléfono de la ficha de Contabilium elegida
  const carteraClient = useMemo(() => clients.find((item) => plain(item.company) === plain(client)) || null, [clients, client]);
  const contact = useMemo(() => quoteContact(carteraClient, pickedExtra), [carteraClient, pickedExtra]);
  const chosenCuit = useMemo(() => pickedCuit || clients.find((item) => plain(item.company) === plain(client))?.cuit || "", [clients, client, pickedCuit]);
  // Lo que ya compró el cliente (copia de Contabilium), cuando se deja de escribir el nombre.
  useEffect(() => {
    if (!supabase || client.trim().length < 4) { setHistory12(null); return undefined; }
    let alive = true;
    const timer = setTimeout(() => loadClientHistory(supabase, client, { cuit: chosenCuit }).then((data) => { if (alive) setHistory12(data); }).catch(() => { if (alive) setHistory12(null); }), 700);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, client, chosenCuit]);
  // Si todavía no se eligió, se propone la empresa y el punto de venta de la última factura del cliente.
  useEffect(() => {
    const last = history12?.lastInvoices?.[0];
    if (!last?.company || unit || saved) return;
    setUnit(last.company);
    setPv((POINTS_OF_SALE[last.company] || []).includes(last.pv) ? last.pv : "");
    setUnitFrom("factura");
  }, [history12]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // 9/12: «Recomendado» = lo que lleva lo que está en el presupuesto (ficha técnica) + lo que se suele llevar, con cantidad.
  const recommended = recommendFor(lines.map((line) => ({ sku: line.sku, quantity: line.quantity })), together);
  const warnings = wholesaleWarnings(priced, policies);

  // 02/12 (Felipe): desde una factura se copia la CANTIDAD de esa factura (se puede cambiar después). El precio es
  // siempre el de la lista vigente de hoy (loadLineData), no el que figura en la factura.
  const add = async (variant, quantity = 1) => {
    setText("");
    setResults([]);
    const key = `${variant.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setLines((current) => [...current, { key, ...variant, quantity: Number(quantity) > 0 ? Number(quantity) : 1, mode, rows: [], loading: true }]);
    const data = await loadLineData(supabase, variant, lists);
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...data, loading: false } : line)));
  };
  // Sumar un producto por su código (desde lo que compró el cliente o lo recomendado).
  const addByCode = async (code, quantity = 1) => {
    const rows = await searchVariants(supabase, code);
    const exact = rows.find((row) => normCode(row.sku) === normCode(code));
    if (exact || rows[0]) { await add(exact || rows[0], quantity); return true; }
    setMessage(`El código ${code} no está en el catálogo.`);
    return false;
  };
  // Toda una factura de una vez, cada producto con su cantidad.
  const addInvoice = async (invoice) => {
    const withCode = invoice.lines.filter((line) => line.code);
    const done = await Promise.all(withCode.map((line) => addByCode(line.code, line.qty).catch(() => false)));
    const missing = withCode.filter((_, index) => !done[index]).map((line) => line.code);
    setMessage(missing.length ? `Se sumaron ${done.filter(Boolean).length} productos. No están en el catálogo: ${missing.join(", ")}.` : `Se sumaron los ${done.length} productos de la factura con sus cantidades y el precio de lista vigente.`);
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
      const row = quoteRow({ id: saved?.id, number, userId, client, mode, payment, validDays, dollar, status, unit, pv, cuit: chosenCuit });
      const result = await saveQuote(supabase, { quote: row, lines: priced });
      const next = { id: result.id, number: result.quote_number, status: result.status, cbCompany: saved?.cbCompany || "", cbNumber: saved?.cbNumber || "" };
      // Precios congelados desde que se guarda.
      setLines((current) => current.map((line, index) => ({ ...line, frozenRow: priced[index]?.row || line.frozenRow || null })));
      if (status === "enviada" && saved?.status !== "enviada") onFollowUp?.({ number: next.number, client });
      setSaved(next);
      if (!result.unitSaved && (unit || pv)) setMessage("Guardado, pero la unidad de negocio y el punto de venta todavía no se guardan: falta un cambio en la base.");
      return next;
    } catch (failure) {
      setMessage(`No se pudo guardar: ${failure.message || failure}`);
      return null;
    } finally { setBusy(false); }
  };
  const sendStatus = () => (saved?.status === "aceptada" || saved?.status === "rechazada" || saved?.status === "facturada" ? saved.status : "enviada");
  const messageFor = (number = "") => quoteMessage({ greet: contact.name || client, client, number, lines: priced, totals, dollar, payment, validDays, seller: sellerName });
  // Se abre la pestaña en el mismo toque (si no, el navegador la bloquea) y se completa al guardar.
  // 09/12: antes de mandar o copiar, si está incompleto se pregunta (window.confirm es sincrónico: la pestaña se sigue abriendo en el mismo toque).
  const readyToSend = () => { const gaps = quoteGaps({ client, lines: priced, warnings, validDays, dollar, rare: (line) => rarePrice(line, dollar?.rate) }); return !gaps.length || window.confirm(quoteGapsQuestion(gaps)); };
  const openOut = async (kind) => {
    if (!readyToSend()) return;
    const win = window.open("", "_blank");
    const result = await persist(sendStatus());
    const textOut = messageFor(result?.number || saved?.number || "");
    const url = kind === "mail" ? quoteMailLink({ to: contact.email, number: result?.number || saved?.number || "", text: textOut, account: who }) : quoteWhatsappLink(contact, textOut);
    if (win && url) win.location.href = url; else if (url) window.location.href = url; else win?.close();
    if (kind === "mail") setMessage("Se abrió Gmail con el texto. Para mandar el PDF: «Imprimir o PDF», guardalo y adjuntalo.");
  };
  const copy = async () => {
    if (!readyToSend()) return;
    const result = await persist(sendStatus());
    const textOut = messageFor(result?.number || "");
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
    if (isObraQuote(entry.quote)) {
      // Presupuesto de obra: se abre en su propio editor. Duplicar = mismo cálculo, presupuesto nuevo.
      setObraEntry(duplicate ? { quote: { ...entry.quote, id: null, quote_number: "", status: "borrador" }, duplicate: true } : entry);
      setScreen("obra");
      return;
    }
    setClient(entry.quote.client_name || "");
    setMode(entry.summary.mode);
    setUnit(entry.summary.unit || "");
    setPv(entry.summary.pv || "");
    setUnitFrom("");
    setPickedCuit(entry.summary.cuit || "");
    setPaymentId(payments.some((item) => item.id === entry.quote.payment_method) ? entry.quote.payment_method : "");
    setValidDays(entry.quote.valid_days || 7);
    setLines(linesFromItems(entry.items).map((line) => (duplicate ? { ...line, frozenRow: null } : line)));
    setSaved(duplicate ? null : { id: entry.quote.id, number: entry.quote.quote_number, status: entry.quote.status, cbCompany: entry.summary.cbCompany, cbNumber: entry.summary.cbNumber });
    setCbInput(duplicate ? "" : entry.summary.cbNumber || "");
    setMessage(duplicate ? "Copia nueva con los precios de hoy: todavía no está guardada." : "");
    setScreen("nueva");
  };
  const changeStatus = async (entry, status) => {
    try {
      await setQuoteStatus(supabase, entry.quote.id, status, userId);
      if (status === "aceptada" || status === "rechazada" || status === "facturada") onCloseFollowUp?.(entry.quote.quote_number);
      if (status === "enviada" && entry.quote.status !== "enviada") onFollowUp?.({ number: entry.quote.quote_number, client: entry.quote.client_name });
      setHistory((current) => (current || []).map((row) => (row.quote.id === entry.quote.id ? { ...row, quote: { ...row.quote, status } } : row)));
      return true;
    } catch (failure) {
      const text = String(failure.message || failure);
      setMessage(status === "facturada" && /check|constraint/i.test(text) ? "«Facturado» todavía no está habilitado en la base: falta un cambio que se aplica con el OK de Felipe." : `No se pudo cambiar el estado: ${text}`);
      return false;
    }
  };
  // Estado elegido ADENTRO del presupuesto (02/12, Felipe): en la lista solo se muestra.
  const changeSavedStatus = async (status) => {
    if (!saved?.id) return;
    if (await changeStatus({ quote: { id: saved.id, quote_number: saved.number, status: saved.status, client_name: client } }, status)) setSaved((current) => ({ ...current, status }));
  };
  // ¿Figura en Contabilium? Se mira al abrir el presupuesto y al cargar el número.
  useEffect(() => {
    if (!supabase || !saved?.cbNumber) { setCbFound(null); return undefined; }
    let alive = true;
    existsInContabilium(supabase, saved.cbCompany || unit, saved.cbNumber).then((found) => { if (alive) setCbFound(found); }).catch(() => { if (alive) setCbFound(null); });
    return () => { alive = false; };
  }, [supabase, saved?.cbNumber, saved?.cbCompany]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepCbNumber = async () => {
    if (!saved?.id) return;
    const numero = cbInput.trim() ? contabiliumNumber(cbInput, pv) : "";
    if (cbInput.trim() && !numero) { setMessage("Escribí el número completo (ej. 0006-00001234) o elegí antes el punto de venta."); return; }
    if (numero && !unit) { setMessage("Elegí la unidad de negocio para saber en qué empresa buscarlo."); return; }
    try {
      await saveContabiliumNumber(supabase, saved.id, { company: numero ? unit : "", numero }, userId);
      setSaved((current) => ({ ...current, cbCompany: numero ? unit : "", cbNumber: numero }));
      setCbInput(numero);
      setMessage(numero ? `Número ${numero} guardado: está en la app y en Contabilium.` : "Se quitó el número de Contabilium.");
    } catch (failure) {
      setMessage(missingColumn(failure) ? "Todavía no se puede guardar el número de Contabilium: falta un cambio en la base." : `No se pudo guardar el número: ${failure.message || failure}`);
    }
  };
  const removeQuote = async () => {
    if (!saved?.id) return;
    const quote = { id: saved.id, contabilium_company: saved.cbCompany, contabilium_numero: saved.cbNumber, business_unit: unit };
    if (saved.cbNumber && cbFound) { setMessage(`No se puede borrar: ya está en Contabilium (N.º ${saved.cbNumber}).`); return; }
    if (!window.confirm(`¿Borrar el presupuesto ${saved.number}? No se puede deshacer.`)) return;
    setBusy(true);
    try {
      const result = await deleteQuote(supabase, quote);
      if (!result.ok) { setMessage(result.reason); return; }
      setSaved(null);
      setMessage("");
      backToHistory();
    } catch (failure) { setMessage(`No se pudo borrar: ${failure.message || failure}`); }
    finally { setBusy(false); }
  };
  const startNew = () => { setLines([]); setSaved(null); setClient(""); setPickedCuit(""); setPickedExtra({}); setUnit(""); setPv(""); setUnitFrom(""); setCbInput(""); setCbFound(null); setMessage(""); setScreen("nueva"); };
  // 5/12 (testeo de Felipe): «Mandar al depósito (Mostrador)» desde un presupuesto guardado. Crea el pedido de Vender →
  // Mostrador con el cliente, CUIT, teléfono, renglones (precio del presupuesto) y la condición de pago. No toca Contabilium.
  const [mostradorOrder, setMostradorOrder] = useState(null);
  const sendToMostrador = async () => {
    if (!saved?.id || !supabase) return;
    const { order, missing, withoutPrice } = mostradorFromQuote({ number: saved.number, client, cuit: chosenCuit, phone: contact.phone, mode, payment, lines: priced, seller: sellerName || who });
    if (missing.length) { setMessage(`Para mandarlo al depósito falta ${missing.join(" y ")}.`); return; }
    const already = await findOrderFromQuote(supabase, quoteMarker(saved.number));
    const ask = already
      ? `Este presupuesto ya se mandó al depósito (pedido N.º ${already.numero}). ¿Mandar otro pedido igual?`
      : `¿Mandar el presupuesto ${saved.number} al depósito de ${order.deposito} como pedido de Mostrador?${withoutPrice ? ` Ojo: ${withoutPrice} producto(s) van sin precio.` : ""}`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    const result = await createOrder(supabase, order, sellerName || who);
    setBusy(false);
    if (result.error) { setMessage(`No se pudo mandar al depósito: ${result.error}`); return; }
    setMostradorOrder(result.order);
    setMessage(`Listo: pedido N.º ${result.order?.numero ?? ""} enviado al depósito (${order.deposito}). Lo seguís en Vender → Mostrador.`);
  };
  const markQuoted = () => {
    const found = clients.find((item) => plain(item.company) === plain(client));
    if (!found || !onQuoted) { setMessage("Para marcar «Coticé hoy», elegí un cliente de tu cartera."); return; }
    onQuoted(found.id);
    setMessage(`Listo: ${found.company} queda con «Coticé hoy» (no es una venta).`);
  };

  if (!supabase) return <OfflineNotice what="Presupuestos" />;
  const statusLabel = Object.fromEntries(STATUSES);
  const backToHistory = () => { setScreen("historial"); loadHistory(); };
  if (screen === "obra") return (
    <ObraQuote key={obraEntry?.quote?.id || (obraEntry ? "copia" : "nuevo")} supabase={supabase} userId={userId} clients={clients} sellerName={sellerName} who={who}
      entry={obraEntry} Picker={ClientPicker} onBack={backToHistory} onFollowUp={onFollowUp} />
  );
  const tabBar = quoterTabs.length > 1 && (
    <div className="segmented quote-tabs" role="tablist" aria-label="Presupuestos">
      {quoterTabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={quoterTab === item.id} className={quoterTab === item.id ? "selected" : ""} onClick={() => setQuoterTab(item.id)}>{item.label}</button>)}
    </div>
  );
  if (screen === "historial" && quoterTab === "catalogo" && quoterTabs.some((item) => item.id === "catalogo")) return (
    <div className="quote-builder content-stack">
      {tabBar}
      <ClientCatalog supabase={supabase} />
    </div>
  );
  if (screen === "historial") return (
    <div className="quote-builder content-stack">
      {tabBar}
      <div className="quote-top">
        <h2 className="quote-top-title">Mis presupuestos</h2>
        <span className="quote-top-actions">
          <button type="button" className="primary" onClick={startNew}><Plus size={16} /> Nuevo presupuesto</button>
          <button type="button" className="secondary" onClick={() => { setObraEntry(null); setScreen("obra"); }} title="Obras de poliurea o espuma, carrozados y frigoríficos de Imperpur: materiales, mano de obra, traslado y margen"><Plus size={16} /> Presupuesto de obra</button>
        </span>
      </div>
      <section className="panel">
        {history === null ? <p className="muted">Cargando…</p> : history.length === 0 ? <p className="muted">Todavía no hay presupuestos guardados. Tocá «Nuevo presupuesto» para armar el primero.</p> : (
          <ul className="quote-history">
            {history.map((entry) => (
              <li key={entry.quote.id}>
                <div className="quote-history-main">
                  <strong>{entry.quote.client_name || "Sin cliente"}{isObraQuote(entry.quote) ? <span className="quote-obra-tag"> Obra</span> : null}</strong>
                  <span className="muted small">{entry.quote.quote_number} · {entry.summary.issued} · vence {entry.summary.expires} · {entry.summary.lines} producto{entry.summary.lines === 1 ? "" : "s"}{entry.summary.first ? ` (${entry.summary.first}${entry.summary.lines > 1 ? "…" : ""})` : ""}</span>
                </div>
                <strong className="quote-history-total">{usd(entry.summary.totals.gross)}</strong>
                <span className={`quote-status quote-status-chip st-${entry.quote.status}`}>{statusLabel[entry.quote.status] || entry.quote.status}</span>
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
      {saved && (
        <section className="panel quote-saved-panel">
          <div className="quote-saved small">
            <span>Guardado como <b>{saved.number}</b>{frozen ? " · precios del día del presupuesto" : ""}</span>
            {frozen && <button type="button" className="danger-link" disabled={busy} onClick={refreshPrices}>Actualizar precios de hoy</button>}
          </div>
          <div className="quote-saved-row">
            <label>Estado
              <select className={`quote-status st-${saved.status}`} value={saved.status} onChange={(event) => changeSavedStatus(event.target.value)}>
                {STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label>N.º en Contabilium
              <span className="quote-cb-input">
                <input value={cbInput} onChange={(event) => setCbInput(event.target.value)} placeholder={pv ? `${pv}-00001234` : "0006-00001234"} inputMode="numeric" />
                <button type="button" className="secondary" onClick={keepCbNumber}>Guardar</button>
              </span>
            </label>
            {canMostrador ? <button type="button" className="secondary" disabled={busy || !priced.length} onClick={sendToMostrador} title="Crea el pedido para el depósito con estos productos y precios">Mandar al depósito (Mostrador)</button> : null}
            {mostradorOrder && onOpenMostrador ? <button type="button" className="link-button" onClick={onOpenMostrador}>Ver el pedido en Mostrador</button> : null}
            <button type="button" className="danger-link quote-delete" disabled={busy || Boolean(saved.cbNumber && cbFound)} title={saved.cbNumber && cbFound ? "Ya está en Contabilium" : ""} onClick={removeQuote}><Trash2 size={14} /> Borrar presupuesto</button>
          </div>
          {saved.cbNumber && <p className={`small quote-cb-state ${cbFound ? "is-both" : ""}`}>{cbFound ? `Está en la app y en Contabilium (N.º ${saved.cbNumber}).` : cbFound === false ? `N.º ${saved.cbNumber} cargado; todavía no aparece en la copia de Contabilium.` : `N.º ${saved.cbNumber} cargado.`}</p>}
        </section>
      )}
      <section className="panel quote-head">
        <label className="quote-client-field">Cliente
          <ClientPicker supabase={supabase} clients={clients} value={client} onChange={(name, cuit = "", extra = {}) => { setClient(name); setPickedCuit(cuit); setPickedExtra(extra || {}); }} />
        </label>
        <FrenoAviso supabase={supabase} cuit={chosenCuit} cliente={client} />
        <div className="quote-setup">
          <label>Lista de precios
            <div className="segmented" role="tablist" aria-label="Lista de precios">
              {MODES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "selected" : ""} onClick={() => changeMode(id)}>{label}</button>)}
            </div>
          </label>
          <label>Unidad de negocio
            <select value={unit} onChange={(event) => { const next = event.target.value; setUnit(next); setUnitFrom(""); if (!(POINTS_OF_SALE[next] || []).includes(pv)) setPv(""); }}>
              <option value="">Elegir…</option>
              {COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label>Punto de venta
            <select value={pv} disabled={!unit} onChange={(event) => { setPv(event.target.value); setUnitFrom(""); }}>
              <option value="">{unit ? "Elegir…" : "Primero la unidad"}</option>
              {(POINTS_OF_SALE[unit] || []).map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
        </div>
        {unitFrom === "factura" && unit && <p className="muted small quote-setup-hint">{companyLabel(unit)}{pv ? ` · ${pv}` : ""}: como su última factura. Cambialo si va por otra.</p>}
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

      {history12 && <ClientHistory data={history12} onAdd={addByCode} onAddInvoice={addInvoice} />}

      <section className="panel quote-conditions">
        <h3>Condiciones</h3>
        <div className="quote-fields">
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
                  <span className="muted small">{line.sku || "sin SKU"}{line.brand ? ` · ${line.brand}` : ""}{line.row ? ` · ${line.row.list}` : ""}</span>
                  {!line.loading && !line.frozenRow && listGap(line.rows, line.mode) && <span className="quote-list-gap small">{listGap(line.rows, line.mode)}</span>}
                  <StockBadge stock={stock} sku={line.sku} />
                  {/* 6/12 (Felipe): ver o sumar la foto del producto y «Contar con foto» (para que en Mar del Plata cuenten lo que tienen) */}
                  {photo && line.sku ? <span className="quote-line-fotos">
                    <StockPhotoButton compact supabase={supabase} sku={line.sku} name={line.name} who={photo.who} email={photo.email} canUpload={photo.canUpload} />
                    <CountPhotoButton compact sku={line.sku} name={line.name} label="🔢 Contar" desde="presupuestos" />
                  </span> : null}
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
                  <QtyInput aria-label="Cantidad" value={line.quantity} onChange={(qty) => update(line.key, { quantity: qty })} />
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

      <Recommended items={recommended} onAdd={(item, qty) => addByCode(item.sku, qty)} />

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
          {contact.mobile && <button type="button" className="secondary" disabled={busy} onClick={() => openOut("whatsapp")} title={`WhatsApp a ${contact.phone}`}><MessageCircle size={16} /> Abrir WhatsApp</button>}
          {contact.email ? <button type="button" className="secondary" disabled={busy} onClick={() => openOut("mail")} title={`Mail a ${contact.email}`}><Mail size={16} /> Enviar por mail</button>
            : carteraClient && onOpenClient ? <button type="button" className="ghost" onClick={() => onOpenClient(carteraClient.id)}><Mail size={16} /> Cargar mail</button> : null}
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

// Resumen de una línea de lo que sabemos del cliente (se ve con el bloque plegado).
export function clientHistoryLine(data) {
  if (!data?.found) return "";
  const parts = [];
  if (data.lastPurchase) parts.push(`última compra ${shortDay(data.lastPurchase)}`);
  parts.push(`${data.purchases12 || 0} ${data.purchases12 === 1 ? "compra" : "compras"} en 12 meses`);
  if (data.usd12) parts.push(`${usd(data.usd12)} neto`);
  if (data.saldo > 0) parts.push(`saldo ${ars(data.saldo)}`);
  return parts.join(" · ");
}

const CLIENT_OPEN_KEY = "poliplast-quote-client-open";
const readOpen = () => { try { return localStorage.getItem(CLIENT_OPEN_KEY) === "1"; } catch { return false; } };

// Lo que compró el cliente según Contabilium (solo lectura). Sin datos no se muestra.
// 04/12 (Felipe: «le encanta pero es invasivo para quien arma el presupuesto»): arranca PLEGADO con un resumen de una línea;
// al tocarlo se abre con todo (productos, últimas facturas) y la app recuerda en este navegador si lo dejaste abierto.
export function ClientHistory({ data, onAdd, onAddInvoice = null }) {
  const [open, setOpen] = useState(readOpen);
  if (!data.found) return <section className="panel quote-client"><p className="muted small">Este nombre no aparece en las facturas de Contabilium de los últimos 2 años.</p></section>;
  const toggle = (event) => { const next = event.currentTarget.open; setOpen(next); try { localStorage.setItem(CLIENT_OPEN_KEY, next ? "1" : "0"); } catch { /* sin almacenamiento */ } };
  return (
    <details className="panel quote-client" open={open} onToggle={toggle}>
      <summary className="quote-client-summary">
        <b>Lo que ya sabemos de {data.names[0] || "este cliente"}</b>
        <span className="muted small">{clientHistoryLine(data)}</span>
        {data.saldo > 0 && !open && <span className="quote-warn small">Tiene saldo pendiente</span>}
      </summary>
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
          <p className="muted small">Se suma con la cantidad de la factura y el precio de lista vigente (no el de la factura).</p>
          <ul>
            {data.lastInvoices.map((invoice) => (
              <li key={invoice.id}>
                <div className="quote-invoice-head small">
                  <b>{shortDay(invoice.fecha)}</b>
                  <span className="quote-invoice-type">{invoice.tipo || "—"}</span>
                  <span>{companyLabel(invoice.company)}</span>
                  <span className="muted">PV {invoice.pv || "—"} · Nº {invoice.nro || invoice.numero || "—"}</span>
                  {invoice.usd > 0 && <b className="quote-invoice-total">{usd(invoice.usd)} neto</b>}
                </div>
                {invoice.lines.length ? (
                  <ul className="quote-invoice-lines small">
                    {invoice.lines.map((line, index) => (
                      <li key={`${line.code}-${index}`}>
                        <span>{line.qty} × {line.name || line.code}</span>
                        <span className="muted">{line.unitUsd ? `${usd(line.unitUsd)} c/u` : ""}</span>
                        {line.code && <button type="button" className="ghost small" onClick={() => onAdd(line.code, line.qty)} aria-label={`Sumar ${line.qty} × ${line.name || line.code}`} title={`Sumar ${line.qty} (precio de lista vigente)`}><Plus size={14} /></button>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted small">Sin detalle de productos en la copia de Contabilium.</p>}
                {onAddInvoice && invoice.lines.filter((line) => line.code).length > 1 && <button type="button" className="secondary small quote-invoice-all" onClick={() => onAddInvoice(invoice)}><Plus size={14} /> Sumar los {invoice.lines.filter((line) => line.code).length} productos</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </details>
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
export function ClientPicker({ supabase, clients = [], value, onChange }) {
  const [found, setFound] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => { setActive(-1); }, [value]);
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
        const { data } = await supabase.from("contabilium_clientes").select("company,razon_social,cuit,email,telefono").or(`razon_social.ilike.%${safe}%,cuit.ilike.%${safe.replace(/\D/g, "") || safe}%`).limit(20);
        if (!alive) return;
        const seen = new Set(own.map((item) => plain(item.name)));
        const extra = [];
        for (const row of data || []) {
          const name = String(row.razon_social || "").trim();
          if (!name || seen.has(plain(name))) continue;
          seen.add(plain(name));
          extra.push({ name, cuit: row.cuit || "", from: row.company || "Contabilium", email: row.email || "", telefono: row.telefono || "" });
        }
        setFound([...own, ...extra].slice(0, 10));
      } catch { /* queda lo de la cartera */ }
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, clients, value, open]);
  const choose = (item) => { onChange(item.name, item.cuit, { email: item.email || "", telefono: item.telefono || "" }); setOpen(false); setActive(-1); };
  const onKeyDown = (event) => {
    if (!found.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); setActive((current) => moveActive(current, event.key, found.length)); }
    else if (event.key === "Enter" && open && active >= 0) { event.preventDefault(); choose(found[active]); }
    else if (event.key === "Escape") setOpen(false);
  };
  return (
    <span className="client-picker">
      <input value={value} onChange={(event) => { onChange(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)} onKeyDown={onKeyDown} placeholder="Empresa, nombre o CUIT" autoComplete="off" role="combobox" aria-expanded={open && found.length > 0} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `client-op-${active}` : undefined} />
      {open && found.length ? (
        <ul className="client-picker-list" role="listbox">
          {found.map((item, index) => (
            <li key={`${item.name}|${item.cuit}`} id={`client-op-${index}`} role="option" aria-selected={index === active}><button type="button" tabIndex={-1} className={index === active ? "is-active" : ""} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(item)}>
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
