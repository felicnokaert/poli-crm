// RADAR (03/12, Felipe: «un solo RADAR: Mercado Libre, Shopify y venta por fuera, en un solo lugar, que lo entienda
// cualquiera y con filtros»). Pantalla propia (Menú → Vender → RADAR), la pestaña RADAR de Mercado Libre (solo ese canal)
// y el resumen de Gerencia → Canales (las 5 mejores). La lógica y los puntajes están en src/radar.mjs (que reusa
// ml-radar, shopify-missing, shopify-prices, channel-stock y daily-queues); acá solo se lee y se dibuja.
// No cambia nada en Mercado Libre, Shopify ni Contabilium.
import { useEffect, useMemo, useState } from "react";
import { OfflineNotice } from "./StateNotice.jsx";
import { ArrowRight, ExternalLink } from "lucide-react";
import { AccountTag } from "./MlAccountTag.jsx";
import { mlRadar } from "./ml-radar.mjs";
import { CANAL_IDS, IMPACTOS, RADAR_CANALES, RADAR_TIPOS, directRadar, filterRadarRows, radarCounts, radarJunto, shopifyRadar, tiposDe } from "./radar.mjs";
import { RADAR_TABS } from "./screen-tabs.mjs";
import { readPages } from "./read-pages.mjs";
import { buildCustomerBase } from "./customer-base.mjs";
import { useComprobantes, argentinaToday } from "./CustomerBasePanel.jsx";
import { useClientHealth } from "./hooks/useClientHealth.js";

// Una sola lectura de ml_items con lo que necesitan Mercado Libre (títulos, categoría) y Shopify (SKU, stock, ventas).
const ITEM_COLUMNS = "id,seller_id,title,permalink,status,price,category_id,sku,variation_skus,sold_quantity,visits_30d,pictures_count,available_quantity,picture_url,thumbnail";
const ECONOMICS_COLUMNS = "id,seller_id,units_30d,revenue_30d,fees_30d,shipping_per_unit";
const fecha = (day) => { const [, m, d] = String(day || "").split("-"); return d ? `${d}/${m}` : ""; };
const EMPTY = [];

// Lee solo los canales que la persona ve. Si algo opcional falla, ese canal queda vacío (no tira la pantalla).
async function loadRadar(supabase, { ml, shopify }) {
  const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
  const optional = (promise) => Promise.resolve(promise).catch(() => []);
  const none = Promise.resolve([]);
  const [items, trends, catalog, economics, accounts, products, variants, decisions] = await Promise.all([
    readPages(() => supabase.from("ml_items").select(ITEM_COLUMNS).order("id")),
    ml ? optional(readPages(() => supabase.from("ml_trends").select("category_id,taken_on,category_name,keywords").gte("taken_on", since).order("category_id").order("taken_on"))) : none,
    ml ? optional(readPages(() => supabase.from("ml_catalog_status").select("*").order("item_id"))) : none,
    ml ? optional(readPages(() => supabase.from("ml_item_economics").select(ECONOMICS_COLUMNS).order("id"))) : none,
    Promise.resolve(supabase.rpc("ml_account_names")).then(({ data }) => data || [], () => []),
    shopify ? optional(readPages(() => supabase.from("shopify_products").select("*").order("id"))) : none,
    shopify ? optional(readPages(() => supabase.from("shopify_variants").select("*").order("id"))) : none,
    shopify ? Promise.resolve(supabase.from("crm_system_status").select("detail").eq("key", "shopify-missing-decisions").maybeSingle()).then(({ data }) => (data?.detail && typeof data.detail === "object" ? data.detail : {}), () => ({})) : Promise.resolve({}),
  ]);
  return { items, trends, catalog, economics, accounts, products, variants, decisions };
}

// demo = { items, trends, catalog, economics, accounts, products, variants, decisions, comprobantes } (capturas y pruebas).
function useRadar(supabase, { canales = CANAL_IDS, clients = EMPTY, demo = null } = {}) {
  const ve = (canal) => canales.includes(canal);
  const needsChannels = ve("ml") || ve("shopify");
  const [state, setState] = useState(() => (demo ? { status: "ready", ...demo } : needsChannels ? { status: "loading" } : { status: "ready" }));
  const key = canales.join(",");
  useEffect(() => {
    if (demo || !needsChannels || !supabase?.from) return undefined;
    let alive = true;
    setState({ status: "loading" });
    loadRadar(supabase, { ml: ve("ml"), shopify: ve("shopify") })
      .then((data) => { if (alive) setState({ status: "ready", ...data }); })
      .catch((error) => { if (alive) setState({ status: "error", error: String(error?.message || error) }); });
    return () => { alive = false; };
  }, [supabase, demo, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Venta directa: la misma lectura de facturación que usa Prospección → Hoy (queda en memoria y se comparte).
  const billing = useComprobantes(ve("directa") && !demo ? supabase : null);
  const comprobantes = demo ? demo.comprobantes || EMPTY : billing.rows;
  const directaStatus = !ve("directa") ? "off" : demo ? "ready" : billing.status;
  // 05/12: Salud del cliente (los grandes que bajan) como fuente de la venta directa.
  const health = useClientHealth(ve("directa") && !demo ? supabase : null, clients);
  const nickname = useMemo(() => Object.fromEntries((state.accounts || []).map((account) => [String(account.seller_id), account.nickname])), [state.accounts]);
  const ml = useMemo(() => (ve("ml") && state.status === "ready" ? mlRadar({ trends: state.trends || EMPTY, catalog: state.catalog || EMPTY, items: state.items || EMPTY, economics: state.economics || EMPTY, nickname }) : null), [state, nickname, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const shopify = useMemo(() => (ve("shopify") && state.status === "ready" ? shopifyRadar({ products: state.products || EMPTY, variants: state.variants || EMPTY, mlItems: state.items || EMPTY, decisions: state.decisions || {} }) : null), [state, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = argentinaToday();
  const directa = useMemo(() => {
    if (directaStatus !== "ready") return null;
    const { byClient } = buildCustomerBase(comprobantes, clients, { today });
    return directRadar({ clients, base: byClient, today, health: health.index });
  }, [directaStatus, comprobantes, clients, today, health.index]);
  const junto = useMemo(() => radarJunto({ ml, shopify, directa }), [ml, shopify, directa]);
  // Lo que falta para medir bien (de Mercado Libre, y si Shopify o la facturación no tienen datos).
  const faltan = [...(ml?.faltan || [])];
  if (ve("shopify") && state.status === "ready" && !(state.products || []).length) faltan.push("No hay productos de Shopify copiados (Shopify → Actualizar).");
  if (directaStatus === "ready" && !comprobantes.length) faltan.push("No hay facturación de Contabilium leída: la venta directa no se puede medir.");
  if (directaStatus === "ready" && !clients.length) faltan.push("No hay empresas en la cartera: la venta directa necesita las fichas de Clientes.");
  return { state, nickname, junto, faltan, latestTrend: ml?.latestTrend || null, directaStatus };
}

// Una oportunidad: la misma tarjeta en todos los canales y en Gerencia.
export function RadarCard({ row, nickname = {}, compact = false, onGo = null, showCanal = true }) {
  const info = RADAR_TIPOS[row.kind] || { label: row.kind, tone: "" };
  const account = row.account || (row.sellerId && nickname[row.sellerId]) || "";
  return (
    <article className={`panel ml-radar-card radar-card is-${row.impact}${compact ? " is-compact" : ""}`}>
      <header>
        {showCanal ? <span className={`radar-canal is-${row.canal}`}>{RADAR_CANALES[row.canal]}</span> : null}
        <span className={`ml-radar-kind is-${info.tone}`}>{info.label}</span>
        <span className={`ml-radar-score is-${row.impact}`} title="Puntaje de 0 a 100: cuánto conviene ocuparse">{row.score}<small>/100 · impacto {row.impact}</small></span>
        {account ? <AccountTag name={account} /> : null}
      </header>
      <h3>{row.what}</h3>
      {compact ? null : <p className="ml-radar-why"><strong>Por qué:</strong> {row.why}</p>}
      <p className="ml-radar-todo"><strong>Qué hacer:</strong> {row.todo}</p>
      <div className="radar-card-foot">
        <p className="muted small ml-radar-impact">{row.impactText}{row.link ? <> · <a href={row.link} target="_blank" rel="noreferrer">Ver en {row.canal === "shopify" ? "Mercado Libre" : RADAR_CANALES[row.canal] || "Mercado Libre"} <ExternalLink size={12} aria-hidden="true" /></a></> : null}</p>
        {onGo && row.go ? <button type="button" className="secondary radar-go" onClick={() => onGo(row.go)}>Resolver <ArrowRight size={14} aria-hidden="true" /></button> : null}
      </div>
    </article>
  );
}

// Pantalla completa. canales = los que la persona ve (permisos radar.ml / radar.shopify / radar.directa).
// En Mercado Libre → RADAR se usa con canales={["ml"]}: sin pestañas de canal.
export function Radar({ supabase = null, clients = EMPTY, canales = CANAL_IDS, onGo = null, demo = null, title = "" }) {
  const { state, nickname, junto, faltan, latestTrend, directaStatus } = useRadar(supabase, { canales, clients, demo });
  const solo = canales.length === 1 ? canales[0] : "";
  const [canal, setCanal] = useState("");
  const [kind, setKind] = useState("");
  const [impact, setImpact] = useState("");
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const activeCanal = solo || canal;
  const delCanal = useMemo(() => filterRadarRows(junto.rows, { canal: activeCanal }), [junto.rows, activeCanal]);
  const counts = useMemo(() => radarCounts(delCanal), [delCanal]);
  const rows = useMemo(() => filterRadarRows(delCanal, { kind, impact, text }), [delCanal, kind, impact, text]);
  const tipos = tiposDe(canales, activeCanal);

  if (!demo && !supabase) return <OfflineNotice what="El RADAR" />;
  if (!canales.length) return <p className="muted">No tenés canales del RADAR habilitados.</p>;
  const loading = state.status === "loading" && !junto.rows.length;
  const shown = all ? rows : rows.slice(0, 30);
  const tabs = RADAR_TABS.filter((tab) => !tab.que || canales.includes(tab.id));
  const pickCanal = (id) => { setCanal(id === "todos" ? "" : id); setKind(""); };
  const heading = title || (solo ? `Qué conviene hacer en ${RADAR_CANALES[solo]}` : "Qué conviene hacer para vender más");
  return (
    <div className="ml-radar radar">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">RADAR · oportunidades</span>
            <h2>{heading}</h2>
            <p className="muted small">Lo más conveniente primero (puntaje de 0 a 100). Cada tarjeta dice qué es, por qué, qué hacer y lleva a la pantalla donde se resuelve. Usa lo que ya guardamos{latestTrend ? ` (tendencias al ${fecha(latestTrend)})` : ""}; no cambia nada en los canales.</p>
          </div>
        </div>
        {!solo && tabs.length > 2 ? (
          <div className="segmented radar-canales" role="tablist" aria-label="Canal del RADAR">
            {tabs.map((tab) => {
              const id = tab.id === "todos" ? "" : tab.id;
              const count = id ? junto.counts.canal[id] || 0 : junto.counts.total;
              return <button key={tab.id} type="button" role="tab" aria-selected={canal === id} className={canal === id ? "selected" : ""} onClick={() => pickCanal(tab.id)}>{tab.label} <span className="radar-count">{count}</span></button>;
            })}
          </div>
        ) : null}
        <div className="gerencia-kpi-grid ml-radar-kpis radar-kpis">
          <button type="button" className={`gerencia-kpi${impact === "" ? " is-selected" : ""}`} aria-pressed={impact === ""} onClick={() => setImpact("")}><span>Oportunidades</span><strong>{counts.total}</strong><div className="gerencia-kpi-sub"><small>todas</small></div></button>
          {Object.entries(IMPACTOS).map(([id, label]) => (
            <button key={id} type="button" className={`gerencia-kpi radar-kpi-${id}${impact === id ? " is-selected" : ""}`} aria-pressed={impact === id} onClick={() => setImpact(impact === id ? "" : id)}><span>Impacto {label.toLowerCase()}</span><strong>{counts[id] || 0}</strong></button>
          ))}
        </div>
        <div className="ml-radar-tools radar-tools">
          <label className="radar-field"><span className="small muted">Tipo</span>
            <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo de oportunidad">
              <option value="">Todos los tipos</option>
              {tipos.map(([id, info]) => <option key={id} value={id}>{!activeCanal && !solo ? `${RADAR_CANALES[info.canal]} · ` : ""}{info.label} ({counts.tipo[id] || 0})</option>)}
            </select>
          </label>
          <label className="radar-field radar-search"><span className="small muted">Buscar</span>
            <input type="search" aria-label="Buscar en RADAR" placeholder="Producto, cliente, búsqueda…" value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          {kind || impact || text ? <button type="button" className="ghost" onClick={() => { setKind(""); setImpact(""); setText(""); }}>Limpiar filtros</button> : null}
        </div>
        {faltan.length ? (
          <details className="form-notice small ml-radar-faltan">
            <summary><strong>Para medir mejor falta ({faltan.length})</strong></summary>
            <ul>{faltan.map((line) => <li key={line}>{line}</li>)}</ul>
          </details>
        ) : null}
        {state.status === "error" ? <p className="muted small">No se pudo leer Mercado Libre o Shopify: {state.error}</p> : null}
        {directaStatus === "loading" && (!activeCanal || activeCanal === "directa") ? <p className="muted small">Leyendo la facturación para la venta directa…</p> : null}
        {directaStatus === "error" && (!activeCanal || activeCanal === "directa") ? <p className="muted small">No se pudo leer la facturación: la venta directa queda sin datos.</p> : null}
      </section>
      {loading ? <div className="ml-skeleton" role="status" aria-label="Cargando RADAR"><i /><i /><i /></div> : null}
      {!loading && !rows.length ? <section className="panel"><p className="muted">{kind || impact || text ? "Nada con ese filtro." : "Sin oportunidades claras hoy en este canal."}</p></section> : null}
      <div className="ml-radar-list">
        {shown.map((row) => <RadarCard key={row.id} row={row} nickname={nickname} onGo={onGo} showCanal={!solo && !activeCanal} />)}
      </div>
      {rows.length > 30 ? <button type="button" className="secondary" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver todas (${rows.length})`}</button> : null}
    </div>
  );
}

// Mercado Libre → RADAR: el mismo módulo filtrado a Mercado Libre.
export function MlRadar({ supabase = null, demo = null }) {
  return <Radar supabase={supabase} demo={demo} canales={["ml"]} />;
}

// Gerencia → Canales: las 5 mejores de los canales que la persona ve y «Ver todo» (abre el módulo RADAR).
export function RadarResumen({ supabase = null, clients = EMPTY, canales = CANAL_IDS, demo = null, max = 5, onVerTodo = null, onGo = null }) {
  const { state, nickname, junto, directaStatus } = useRadar(supabase, { canales, clients, demo });
  if ((!demo && !supabase) || !canales.length) return null;
  const top = junto.rows.slice(0, max);
  const waiting = state.status === "loading" || directaStatus === "loading";
  const nombres = canales.map((id) => RADAR_CANALES[id]).join(", ").replace(/, ([^,]*)$/, " y $1");
  return (
    <section className="panel ml-radar-resumen" aria-label="RADAR">
      <div className="panel-head">
        <div>
          <span className="eyebrow">RADAR</span>
          <h2>Las {max} mejores oportunidades</h2>
          <p className="muted small">{nombres}: {junto.counts.total} oportunidades, {junto.counts.alto || 0} de impacto alto. Solo propone: no cambia nada en los canales.</p>
        </div>
        {onVerTodo ? <button type="button" className="secondary" onClick={onVerTodo}>Ver todo</button> : null}
      </div>
      {waiting && !top.length ? <div className="ml-skeleton" role="status" aria-label="Cargando RADAR"><i /><i /></div> : null}
      {state.status === "error" ? <p className="muted">No se pudo leer Mercado Libre o Shopify: {state.error}</p> : null}
      {!waiting && !top.length ? <p className="muted">Sin oportunidades claras hoy.</p> : null}
      {top.length ? <div className="ml-radar-list">{top.map((row) => <RadarCard key={row.id} row={row} nickname={nickname} compact onGo={onGo} />)}</div> : null}
    </section>
  );
}
