import { useEffect, useMemo, useState } from "react";
import { Calculator, Plus, Save, Search, Trash2 } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { loadLineData, searchVariants } from "./QuoteBuilder.jsx";
import { loadDollar } from "./product-hub-data.js";
import { ars, pickRow, rarePrice } from "./quote-model.mjs";
import { CLIENT_TYPES, DEFAULT_PARAMS, RULE_LEVELS, cleanParams, clientTypeFrom, computePrice, costUsd, findClientByCuit, normCuit, migrateMargins, paramsDiff, parseCostPaste, subfamilyKey } from "./pricing-engine.mjs";

// Motor de precios (27/11, idea de Juan). Calculadora para todo el equipo (dentro del cotizador) y, para administración,
// Diego, Juan y David, los parámetros y los costos. El costo y el margen nunca se muestran a quien no maneja precios:
// el servidor le devuelve solo el precio final (lib/pricing-engine.mjs).
const usd = (value) => (Number.isFinite(Number(value)) ? `USD ${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "");
const readOnly = () => Boolean(globalThis.window?.__poliplastReadOnly);

async function call(body) {
  const response = await adminFetch({ action: "pricing-engine", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function usePricingState() {
  const [state, setState] = useState(null);
  const reload = () => call({ op: "get" }).then(setState).catch((error) => setState({ error: error.message, params: cleanParams(DEFAULT_PARAMS), costs: {}, editor: false }));
  useEffect(() => { reload(); }, []);
  return [state, setState, reload];
}

// Busca clientes por NOMBRE o CUIT (02/12, Felipe): en la cartera del CRM y en las fichas de Contabilium.
export function useClientSearch(supabase, clients = []) {
  return async function search(text) {
    const value = String(text || "").trim();
    const digits = normCuit(value);
    const out = [];
    const push = (row) => { if (!out.some((item) => (item.cuit && normCuit(item.cuit) === normCuit(row.cuit)) || item.name === row.name)) out.push(row); };
    if (digits.length >= 8 && digits.length === value.replace(/[\s.-]/g, "").length) {
      const crm = findClientByCuit(clients, digits);
      if (crm) push({ name: crm.name, cuit: crm.cuit, crm, source: "cartera" });
      try {
        const { data } = await supabase.from("contabilium_clientes").select("razon_social,cuit,company").ilike("cuit", `%${digits.slice(-8)}%`).limit(5);
        for (const row of data || []) push({ name: row.razon_social, cuit: row.cuit, source: "Contabilium" });
      } catch { /* sin fichas */ }
      return out.slice(0, 6);
    }
    const words = plainText(value).split(/\s+/).filter((word) => word.length > 1);
    if (!words.length) return [];
    for (const client of clients) {
      const name = plainText(client.name);
      if (words.every((word) => name.includes(word))) push({ name: client.name, cuit: client.cuit || "", crm: client, source: "cartera" });
      if (out.length >= 5) break;
    }
    try {
      let query = supabase.from("contabilium_clientes").select("razon_social,cuit,company");
      for (const word of words.slice(0, 3)) query = query.ilike("razon_social", `%${word}%`);
      const { data } = await query.limit(6);
      for (const row of data || []) push({ name: row.razon_social, cuit: row.cuit, crm: findClientByCuit(clients, row.cuit), source: "Contabilium" });
    } catch { /* sin fichas */ }
    return out.slice(0, 8);
  };
}
const plainText = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Precio de lista en USD sin IVA (si la lista es en pesos, al dólar BNA).
export function listNetUsd(row, rate = 0) {
  if (!row || !(Number(row.net) > 0)) return null;
  if (String(row.currency || "USD").toUpperCase() === "ARS") return rate > 0 ? Number(row.net) / rate : null;
  return Number(row.net);
}

export function PriceCalculator({ supabase, clients = [], state, draftParams = null }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [variant, setVariant] = useState(null);
  const [line, setLine] = useState(null);
  const [who, setWho] = useState("");
  const [matches, setMatches] = useState(null);
  const [found, setFound] = useState(null);
  const [clientType, setClientType] = useState("consumidor");
  const [quantity, setQuantity] = useState("1");
  const [mode, setMode] = useState("minorista");
  const [payments, setPayments] = useState([]);
  const [paymentId, setPaymentId] = useState("");
  const [lists, setLists] = useState([]);
  const [dollar, setDollar] = useState(null);
  const [cost, setCost] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const searchClients = useClientSearch(supabase, clients);
  useEffect(() => { loadDollar().then(setDollar).catch(() => {}); }, []);
  useEffect(() => {
    supabase.from("payment_policies").select("id,name,discount_percent,surcharge_percent,active,sort_order").eq("active", true).order("sort_order").then(({ data }) => setPayments(data || []));
    supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status").then(({ data }) => setLists(data || []));
  }, [supabase]);

  async function find(event) {
    event?.preventDefault();
    setResults(await searchVariants(supabase, query).catch(() => []));
  }
  async function pick(next) {
    setResults(null); setResult(null); setLine(null); setCost(null);
    let subfamily = "";
    try {
      const { data } = await supabase.from("catalog_products").select("subfamily").eq("id", next.product_id).maybeSingle();
      subfamily = data?.subfamily || "";
    } catch { /* sin subfamilia */ }
    setVariant({ ...next, subfamily });
    setLine(await loadLineData(supabase, next, lists).catch(() => null));
    if (state?.editor && next.sku) {
      try {
        const { data: rows } = await supabase.from("product_costs").select("sku,cost,currency,source").eq("sku", String(next.sku).trim().toUpperCase()).limit(1);
        setCost(costUsd(rows?.[0] || null, state.costs?.[String(next.sku).trim().toUpperCase()], dollar?.rate || 0));
      } catch { setCost(null); }
    }
  }
  async function lookClient(event) {
    event?.preventDefault();
    if (String(who).trim().length < 2) { setMatches(null); return; }
    setMatches(await searchClients(who));
  }
  function chooseClient(row) {
    const crm = row.crm || findClientByCuit(clients, row.cuit);
    const type = crm ? clientTypeFrom(crm) : null;
    setFound({ name: row.name, cuit: row.cuit, crm: Boolean(crm), billing: row.source === "Contabilium", type });
    setWho(row.name);
    setMatches(null);
    if (type) setClientType(type);
  }
  const listRow = line ? pickRow(line.rows, mode, Number(quantity) || 1) : null;
  const listNet = listNetUsd(listRow, dollar?.rate || 0);
  async function calculate() {
    if (!variant) return;
    setBusy(true);
    const payment = payments.find((row) => row.id === paymentId) || null;
    const product = { sku: variant.sku, name: variant.name, family: variant.family, subfamily: variant.subfamily, brand: variant.brand };
    try {
      if (state?.editor && state.costs) {
        const computed = computePrice({ listNet, cost: cost?.usd ?? null, product, clientType, quantity, payment, params: draftParams || state.params });
        setResult(computed && !computed.error ? { ...computed, costSource: cost?.source || "" } : computed);
      } else {
        const data = await call({ op: "quote", sku: variant.sku, listNet, product, clientType, quantity, payment, rate: dollar?.rate || 0 });
        setResult(data.result);
      }
    } catch (error) { setResult({ error: error.message }); }
    setBusy(false);
  }

  // Mismo aviso que el cotizador: el precio que da el cálculo (como si fuera la lista minorista) contra ML y Shopify.
  const rare = result && !result.error && line && dollar?.rate ? rarePrice({ rows: [{ from: 1, to: null, wholesale: false, gross: result.gross, net: result.net }], refs: line.refs }, dollar.rate) : null;

  return (
    <section className="panel pricing-calculator">
      <h3><Calculator size={16} /> Calcular precio</h3>
      <p className="muted small">Parte del precio de lista vigente y le aplica las reglas. Sin lista, usa costo + margen.</p>
      <form className="condition-row" onSubmit={find}>
        <label className="wide">Producto o SKU<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ej. 618, PoxiPlast, RE-608" /></label>
        <button type="submit" className="secondary"><Search size={14} /> Buscar</button>
      </form>
      {results && (results.length ? (
        <ul className="pricing-results">{results.map((row) => <li key={row.id}><button type="button" className="link-button" onClick={() => pick(row)}>{row.name}{row.sku ? ` · ${row.sku}` : ""}</button></li>)}</ul>
      ) : <p className="muted small">No encontré ese producto en el catálogo.</p>)}
      {variant && <p><strong>{variant.name}</strong>{variant.sku ? ` · ${variant.sku}` : ""}{variant.family ? <span className="muted small"> · {variant.family}{variant.subfamily ? ` › ${variant.subfamily}` : ""}</span> : null}</p>}
      <form className="condition-row" onSubmit={lookClient}>
        <label className="wide">Cliente (nombre o CUIT)<input value={who} onChange={(event) => { setWho(event.target.value); setFound(null); }} placeholder="Opcional: ej. Baltico o 30-71234567-8" /></label>
        <button type="submit" className="secondary"><Search size={14} /> Buscar cliente</button>
      </form>
      {matches && (matches.length ? (
        <ul className="pricing-results">{matches.map((row, index) => <li key={`${row.name}-${index}`}><button type="button" className="link-button" onClick={() => chooseClient(row)}>{row.name}{row.cuit ? ` · ${row.cuit}` : ""}</button> <span className="muted small">{row.source}</span></li>)}</ul>
      ) : <p className="muted small">No lo encontré: elegí el tipo de cliente a mano.</p>)}
      {found && <p className="muted small">{found.name}{found.cuit ? ` · ${found.cuit}` : ""} · {found.crm ? "está en la cartera" : found.billing ? "está en Contabilium" : ""}{found.type ? ` · tipo: ${CLIENT_TYPES.find((type) => type.id === found.type)?.label}` : " · el tipo no figura: elegilo a mano"}</p>}
      <div className="condition-row">
        <label>Tipo de cliente<select value={clientType} onChange={(event) => setClientType(event.target.value)}>{CLIENT_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}</select></label>
        <label>Lista<select value={mode} onChange={(event) => setMode(event.target.value)}><option value="minorista">Minorista</option><option value="mayorista">Mayorista</option></select></label>
        <label>Cantidad<input inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
        <label>Forma de pago<select value={paymentId} onChange={(event) => setPaymentId(event.target.value)}><option value="">Sin elegir</option>{payments.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <button type="button" className="primary" disabled={!variant || busy} onClick={calculate}><Calculator size={14} /> {busy ? "Calculando…" : "Calcular"}</button>
      </div>
      {variant && line && <p className="muted small">{listNet ? `Precio de lista ${listRow?.list || mode}: ${usd(listNet)} sin IVA${listRow?.fallback ? " (no tiene lista " + mode + ")" : ""}` : "Este producto no tiene precio de lista vigente: se calcula con costo + margen."}</p>}
      {result?.error && <p className="form-notice">{result.error}</p>}
      {result && !result.error && (
        <div className="pricing-result">
          <p><strong>{usd(result.gross)} por unidad</strong> (IVA {result.vat} % incluido; neto {usd(result.net)}){dollar?.rate ? ` · ${ars(result.gross * dollar.rate)} al dólar BNA` : ""}</p>
          {result.quantity > 1 && <p className="muted small">Total por {result.quantity}: {usd(result.totalGross)}{dollar?.rate ? ` · ${ars(result.totalGross * dollar.rate)}` : ""}</p>}
          <ol className="small">{result.steps.map((step, index) => <li key={index}>{step.label}{step.value !== undefined ? ` → ${usd(step.value)}` : ""}</li>)}</ol>
          {rare && <p className="form-notice">⚠ Precio raro: en {rare.channel} sale {ars(rare.price)}, {rare.ratio} veces lo que da el cálculo en pesos.</p>}
        </div>
      )}
      {variant && line && (
        <div className="pricing-refs">
          <p className="small"><strong>Referencias</strong></p>
          <ul className="small pricing-ref-list">
            {state?.editor ? <li><span>Costo</span><span>{cost?.usd ? `${usd(cost.usd)}${cost.source ? ` · ${{ compra: "última compra", contabilium: "Contabilium", manual: "a mano", motor: "motor viejo" }[cost.source] || cost.source}` : ""}` : "sin costo cargado"}{result?.markupOverCost !== undefined ? ` · el precio da ${result.markupOverCost > 0 ? "+" : ""}${result.markupOverCost} % sobre el costo` : ""}</span></li> : null}
            <li><span>Mercado Libre</span><span>{line.refs?.ml ? ars(line.refs.ml.price) : "no publicado"}</span></li>
            <li><span>Shopify</span><span>{line.refs?.shopify ? ars(line.refs.shopify.price) : "no publicado"}</span></li>
          </ul>
        </div>
      )}
    </section>
  );
}

// Familias y subfamilias reales del catálogo (para los selectores de las reglas).
export function useCatalogFamilies(supabase) {
  const [state, setState] = useState({ families: [], subfamilies: [] });
  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = [];
      for (let from = 0; from < 10000; from += 1000) {
        const { data, error } = await supabase.from("catalog_products").select("family,subfamily").range(from, from + 999);
        if (error || !data?.length) break;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      if (!alive) return;
      const families = [...new Set(rows.map((row) => String(row.family || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
      const subfamilies = [...new Set(rows.filter((row) => row.family && row.subfamily).map((row) => subfamilyKey(row.family, row.subfamily)))].sort((a, b) => a.localeCompare(b, "es"));
      setState({ families, subfamilies });
    })().catch(() => {});
    return () => { alive = false; };
  }, [supabase]);
  return state;
}

function RuleKey({ supabase, rule, families, subfamilies, onChange }) {
  const [results, setResults] = useState(null);
  const [text, setText] = useState("");
  if (rule.level === "familia") return <label className="wide">Familia<select value={rule.key} onChange={(event) => onChange(event.target.value)}><option value="">Elegí</option>{[...new Set([...families, rule.key].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}</select></label>;
  if (rule.level === "subfamilia") return <label className="wide">Subfamilia<select value={rule.key} onChange={(event) => onChange(event.target.value)}><option value="">Elegí</option>{[...new Set([...subfamilies, rule.key].filter(Boolean))].map((key) => <option key={key} value={key}>{key.replace("|", " › ")}</option>)}</select></label>;
  if (rule.level === "sku") return (
    <div className="wide pricing-sku-pick">
      <label>Producto (SKU){rule.key ? <strong className="small"> {rule.key}</strong> : null}<input value={text} placeholder="Buscar por nombre o SKU" onChange={(event) => setText(event.target.value)} onKeyDown={async (event) => { if (event.key === "Enter") { event.preventDefault(); setResults(await searchVariants(supabase, text).catch(() => [])); } }} /></label>
      <button type="button" className="secondary" onClick={async () => setResults(await searchVariants(supabase, text).catch(() => []))}><Search size={14} /> Buscar</button>
      {results && <ul className="pricing-results">{results.filter((row) => row.sku).map((row) => <li key={row.id}><button type="button" className="link-button" onClick={() => { onChange(String(row.sku).toUpperCase()); setResults(null); setText(""); }}>{row.name} · {row.sku}</button></li>)}{!results.some((row) => row.sku) && <li className="muted small">Sin productos con SKU.</li>}</ul>}
    </div>
  );
  return <label className="wide">Si dice (viejo: pasalo a familia)<input value={rule.key} onChange={(event) => onChange(event.target.value)} /></label>;
}

function ParamsEditor({ supabase, params, saved, onChange, onSave, status }) {
  const { families, subfamilies } = useCatalogFamilies(supabase);
  const set = (key, value) => onChange({ ...params, [key]: value });
  const setRow = (key, index, field, value) => set(key, params[key].map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  const changes = useMemo(() => paramsDiff(saved, params), [saved, params]);
  const oldText = params.rules.filter((row) => row.level === "texto");
  return (
    <section className="panel">
      <h3>Parámetros</h3>
      <p className="muted small">En USD sin IVA. La base es el precio de lista; el margen sobre costo vale solo si no hay lista.</p>
      <div className="condition-row">
        <label>Ajuste general sobre lista %<input inputMode="decimal" value={params.defaultListPercent} onChange={(event) => set("defaultListPercent", event.target.value)} /></label>
        <label>Margen general sobre costo %<input inputMode="decimal" value={params.defaultMargin} onChange={(event) => set("defaultMargin", event.target.value)} /></label>
        <label>Redondear a USD<input inputMode="decimal" value={params.rounding} onChange={(event) => set("rounding", event.target.value)} /></label>
        <label>IVA %<input inputMode="decimal" value={params.vat} onChange={(event) => set("vat", event.target.value)} /></label>
      </div>
      <h4>Por familia, subfamilia o producto</h4>
      <p className="muted small">Manda la del producto, después la subfamilia y después la familia. Negativo = descuento.</p>
      {oldText.length > 0 && <p className="form-notice">Hay {oldText.length} regla{oldText.length === 1 ? "" : "s"} vieja{oldText.length === 1 ? "" : "s"} por texto ({oldText.map((row) => `«${row.key}»`).join(", ")}): cambiala a una familia.</p>}
      {params.rules.map((row, index) => (
        <div className="condition-row pricing-rule" key={index}>
          <label>Nivel<select value={row.level} onChange={(event) => set("rules", params.rules.map((item, i) => (i === index ? { ...item, level: event.target.value, key: "" } : item)))}>{RULE_LEVELS.filter(([id]) => id !== "texto" || row.level === "texto").map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <RuleKey supabase={supabase} rule={row} families={families} subfamilies={subfamilies} onChange={(value) => setRow("rules", index, "key", value)} />
          <label>Sobre lista %<input inputMode="decimal" value={row.listPercent} onChange={(event) => setRow("rules", index, "listPercent", event.target.value)} /></label>
          <label>Margen s/costo %<input inputMode="decimal" value={row.margin} onChange={(event) => setRow("rules", index, "margin", event.target.value)} /></label>
          <button type="button" className="danger-link" onClick={() => set("rules", params.rules.filter((_, i) => i !== index))}><Trash2 size={14} /> Quitar</button>
        </div>
      ))}
      <button type="button" className="secondary" onClick={() => set("rules", [...params.rules, { level: "familia", key: "", listPercent: 0, margin: params.defaultMargin }])}><Plus size={14} /> Agregar regla</button>
      <h4>Ajuste por tipo de cliente</h4>
      <div className="condition-row">
        {CLIENT_TYPES.map((type) => <label key={type.id}>{type.label} %<input inputMode="decimal" value={params.clientAdjust[type.id]} onChange={(event) => set("clientAdjust", { ...params.clientAdjust, [type.id]: event.target.value })} /></label>)}
      </div>
      <h4>Descuento por cantidad</h4>
      {params.tiers.map((row, index) => (
        <div className="condition-row" key={index}>
          <label>Desde (unidades)<input inputMode="numeric" value={row.from} onChange={(event) => setRow("tiers", index, "from", event.target.value)} /></label>
          <label>Descuento %<input inputMode="decimal" value={row.percent} onChange={(event) => setRow("tiers", index, "percent", event.target.value)} /></label>
          {index > 0 && <button type="button" className="danger-link" onClick={() => set("tiers", params.tiers.filter((_, i) => i !== index))}><Trash2 size={14} /> Quitar</button>}
        </div>
      ))}
      <button type="button" className="secondary" onClick={() => set("tiers", [...params.tiers, { from: (Number(params.tiers.at(-1)?.from) || 1) * 2, percent: 0 }])}><Plus size={14} /> Agregar tramo</button>
      {changes.length > 0 && <div className="pricing-diff"><p className="small"><strong>Qué cambia al guardar</strong></p><ul className="small">{changes.slice(0, 12).map((text) => <li key={text}>{text}</li>)}</ul></div>}
      <button type="button" className="primary" onClick={onSave} disabled={!changes.length}><Save size={14} /> Guardar parámetros</button>
      {status && <p className="form-notice">{status}</p>}
    </section>
  );
}

export function CostsEditor({ costs, onSaved }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const entries = useMemo(() => Object.entries(costs || {}).sort((a, b) => a[0].localeCompare(b[0])), [costs]);
  const costsPaged = usePaged(entries, 25);
  async function save() {
    const { rows, errors } = parseCostPaste(text);
    if (!rows.length) { setStatus("Pegá renglones «SKU;costo en USD»."); return; }
    try {
      const data = await call({ op: "save-costs", rows });
      if (data.readOnly) { setStatus(`Link de prueba: se cargarían ${rows.length} costos, pero no se guardó.`); return; }
      onSaved(data.costs || {});
      setText("");
      setStatus(`Guardados ${rows.length} costos.${errors.length ? ` ${errors.length} renglones no se entendieron: ${errors.slice(0, 3).join(" · ")}` : ""}`);
    } catch (error) { setStatus(`No se pudo guardar: ${error.message}`); }
  }
  return (
    <section className="panel">
      <h3>Costos a mano</h3>
      <p className="muted small">SKU;costo USD sin IVA, uno por renglón.</p>
      <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder={"KT-618-20;180\nRE-608-750;9,40"} />
      <button type="button" className="primary" onClick={save}><Save size={14} /> Guardar costos</button>
      {status && <p className="form-notice">{status}</p>}
      <p className="muted small">{entries.length} productos con costo.</p>
      {entries.length > 0 && (
        <div className="table-scroll"><table><thead><tr><th scope="col">SKU</th><th scope="col">Costo USD</th><th scope="col">Cargó</th></tr></thead>
          <tbody>{costsPaged.rows.map(([sku, row]) => <tr key={sku}><td>{sku}</td><td>{usd(row.usd)}</td><td className="muted small">{String(row.by || "").split("@")[0]} {String(row.at || "").slice(0, 10)}</td></tr>)}</tbody></table></div>
      )}
      <Pager paged={costsPaged} label="costos" />
    </section>
  );
}

// 02/12: lo que se movió al pasar las reglas de texto libre a selectores (los valores no cambiaron).
const OLD_MARGINS = [{ match: "poliuretano", margin: 45 }, { match: "resinplast", margin: 70 }, { match: "penosil", margin: 40 }, { match: "purmac", margin: 35 }];
function MigrationNote() {
  const { changes } = migrateMargins(OLD_MARGINS);
  return (
    <details className="panel pricing-migration">
      <summary>Qué cambió el 02/12</summary>
      <ul className="small">
        <li>La base del cálculo es el <strong>precio de lista vigente</strong> (el del cotizador), no costo + margen.</li>
        <li>Costo + margen queda solo para productos sin precio de lista.</li>
        <li>Las reglas se eligen por familia, subfamilia o SKU (antes, por texto). Mismos números:</li>
        {changes.map((row) => <li key={row.from}>«{row.from}» → {row.to} (margen sobre costo igual; sobre lista 0 %)</li>)}
      </ul>
    </details>
  );
}

// Sección completa dentro de Precios y condiciones.
export function PricingEngine({ supabase, clients = [] }) {
  const [state, setState] = usePricingState();
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  if (!state) return <p className="muted">Cargando…</p>;
  const params = draft || state.params;
  async function saveParams() {
    try {
      const data = await call({ op: "save-params", params: cleanParams({ ...params, example: false }) });
      if (data.readOnly) { setStatus("Link de prueba: así quedaría, pero no se guardó."); return; }
      setState({ ...state, params: data.params });
      setDraft(null);
      setStatus("Guardado: el motor ya usa estos parámetros.");
    } catch (error) { setStatus(`No se pudo guardar: ${error.message}`); }
  }
  return (
    <div className="content-stack">
      {state.error && <p className="form-notice">No se pudo leer el motor ({state.error}); se muestran los valores de ejemplo.</p>}
      {readOnly() && <p className="muted small">Link de prueba: podés cambiar parámetros y ver el cálculo, pero no se guardan.</p>}
      <PriceCalculator supabase={supabase} clients={clients} state={state} draftParams={draft ? cleanParams(draft) : null} />
      {state.editor ? (
        <>
          <MigrationNote />
          <ParamsEditor supabase={supabase} params={params} saved={state.params} onChange={setDraft} onSave={saveParams} status={status} />
          <CostsEditor costs={state.costs} onSaved={(costs) => setState({ ...state, costs })} />
        </>
      ) : null}
    </div>
  );
}
