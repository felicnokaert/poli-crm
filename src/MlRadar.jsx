// RADAR (oportunidades de Mercado Libre, 03/12). Completo en Mercado Libre → RADAR (MlRadar) y resumido (las 5 mejores,
// con «Ver todo») en Gerencia → Canales (MlRadarResumen). Solo lee lo que ya guardamos (tendencias, catálogo, publicaciones y ventas de 30 días); la lógica y
// los puntajes están en src/ml-radar.mjs. No cambia nada en Mercado Libre.
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { AccountTag } from "./MlAccountTag.jsx";
import { RADAR_CANALES, RADAR_KINDS, filterRadar, mlRadar } from "./ml-radar.mjs";
import { readPages } from "./read-pages.mjs";

const ITEM_COLUMNS = "id,seller_id,title,permalink,status,price,category_id,sku,variation_skus";
const ECONOMICS_COLUMNS = "id,seller_id,units_30d,revenue_30d,fees_30d,shipping_per_unit";
const fecha = (day) => { const [, m, d] = String(day || "").split("-"); return d ? `${d}/${m}` : ""; };

// Lectura (también la usan las capturas con datos de prueba: demo = { trends, catalog, items, economics, accounts }).
async function loadRadar(supabase) {
  const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
  const optional = (promise) => promise.catch(() => []);
  const [trends, catalog, items, economics, accounts] = await Promise.all([
    optional(readPages(() => supabase.from("ml_trends").select("category_id,taken_on,category_name,keywords").gte("taken_on", since).order("category_id").order("taken_on"))),
    optional(readPages(() => supabase.from("ml_catalog_status").select("*").order("item_id"))),
    readPages(() => supabase.from("ml_items").select(ITEM_COLUMNS).order("id")),
    optional(readPages(() => supabase.from("ml_item_economics").select(ECONOMICS_COLUMNS).order("id"))),
    Promise.resolve(supabase.rpc("ml_account_names")).then(({ data }) => data || [], () => []),
  ]);
  return { trends, catalog, items, economics, accounts };
}

// Lectura y cálculo compartidos por la pantalla completa y el resumen de Gerencia.
function useRadar(supabase, demo) {
  const [state, setState] = useState(() => (demo ? { status: "ready", ...demo } : { status: "loading" }));
  useEffect(() => {
    if (demo || !supabase?.from) return undefined;
    let alive = true;
    loadRadar(supabase)
      .then((data) => { if (alive) setState({ status: "ready", ...data }); })
      .catch((error) => { if (alive) setState({ status: "error", error: String(error?.message || error) }); });
    return () => { alive = false; };
  }, [supabase, demo]);
  const nickname = useMemo(() => Object.fromEntries((state.accounts || []).map((account) => [String(account.seller_id), account.nickname])), [state.accounts]);
  const radar = useMemo(() => (state.status === "ready" ? mlRadar({ trends: state.trends, catalog: state.catalog, items: state.items, economics: state.economics, nickname }) : null), [state, nickname]);
  return { state, nickname, radar };
}

// Una oportunidad (misma tarjeta en Mercado Libre y en Gerencia). `canal` queda listo para Shopify o ventas directas.
function RadarCard({ row, nickname, compact = false }) {
  const info = RADAR_KINDS[row.kind];
  return (
    <article className={`panel ml-radar-card is-${row.impact}${compact ? " is-compact" : ""}`}>
      <header>
        <span className={`ml-radar-kind is-${info.tone}`}>{info.label}</span>
        <span className={`ml-radar-score is-${row.impact}`} title="Puntaje de 0 a 100">{row.score}<small>/100 · impacto {row.impact}</small></span>
        {row.account ? <AccountTag name={row.account} /> : row.sellerId && nickname[row.sellerId] ? <AccountTag name={nickname[row.sellerId]} /> : null}
      </header>
      <h3>{row.what}</h3>
      {compact ? null : <p className="ml-radar-why">{row.why}</p>}
      <p className="ml-radar-todo"><strong>Qué hacer:</strong> {row.todo}</p>
      <p className="muted small ml-radar-impact">{row.impactText}{row.link ? <> · <a href={row.link} target="_blank" rel="noreferrer">Ver en {RADAR_CANALES[row.canal] || "Mercado Libre"} <ExternalLink size={12} aria-hidden="true" /></a></> : null}</p>
    </article>
  );
}

export function MlRadar({ supabase = null, demo = null }) {
  const { state, nickname, radar } = useRadar(supabase, demo);
  const [kind, setKind] = useState("");
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);

  if (!demo && !supabase) return <p className="muted">Se necesita estar conectado.</p>;
  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando RADAR"><i /><i /><i /></div>;
  if (state.status === "error") return <p className="muted">No se pudo leer Mercado Libre: {state.error}</p>;
  const rows = filterRadar(radar.rows, { kind, text });
  const shown = all ? rows : rows.slice(0, 30);
  return (
    <div className="ml-radar">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">RADAR · oportunidades</span>
            <h2>Qué conviene hacer en Mercado Libre</h2>
            <p className="muted small">Búsquedas que crecen y no cubrimos, catálogos que podemos ganar y títulos para mejorar. Con lo que ya guardamos{radar.latestTrend ? ` (tendencias al ${fecha(radar.latestTrend)})` : ""}; no cambia nada en Mercado Libre.</p>
          </div>
        </div>
        <div className="gerencia-kpi-grid ml-radar-kpis">
          <button type="button" className={`gerencia-kpi${kind === "" ? " is-selected" : ""}`} onClick={() => setKind("")}><span>Oportunidades</span><strong>{radar.counts.total}</strong><div className="gerencia-kpi-sub"><small>{radar.counts.alto} de impacto alto</small></div></button>
          {Object.entries(RADAR_KINDS).map(([id, info]) => (
            <button key={id} type="button" className={`gerencia-kpi${kind === id ? " is-selected" : ""}`} onClick={() => setKind(kind === id ? "" : id)}><span>{info.label}</span><strong>{radar.counts[id]}</strong></button>
          ))}
        </div>
        {radar.faltan.length ? (
          <div className="form-notice small ml-radar-faltan">
            <strong>{radar.enough ? "Para medir mejor falta:" : "Todavía no hay datos suficientes para RADAR:"}</strong>
            <ul>{radar.faltan.map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
        ) : null}
        <div className="ml-radar-tools">
          <input type="search" aria-label="Buscar en RADAR" placeholder="Buscar (producto, búsqueda…)" value={text} onChange={(event) => setText(event.target.value)} />
        </div>
      </section>
      {radar.enough && !rows.length ? <section className="panel"><p className="muted">{text || kind ? "Nada con ese filtro." : "Sin oportunidades claras hoy: lo que se busca ya lo cubrimos y los catálogos que perdemos están lejos."}</p></section> : null}
      <div className="ml-radar-list">
        {shown.map((row) => <RadarCard key={row.id} row={row} nickname={nickname} />)}
      </div>
      {rows.length > 30 ? <button type="button" className="secondary" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver todas (${rows.length})`}</button> : null}
    </div>
  );
}

// Gerencia → Canales: las 5 mejores oportunidades y «Ver todo» (lleva a Mercado Libre → RADAR si la persona lo ve).
export function MlRadarResumen({ supabase = null, demo = null, max = 5, onVerTodo = null }) {
  const { state, nickname, radar } = useRadar(supabase, demo);
  if (!demo && !supabase) return null;
  return (
    <section className="panel ml-radar-resumen" aria-label="RADAR">
      <div className="panel-head">
        <div>
          <span className="eyebrow">RADAR</span>
          <h2>Las {max} mejores oportunidades en Mercado Libre</h2>
          {radar ? <p className="muted small">{radar.counts.total} oportunidades, {radar.counts.alto} de impacto alto. Solo propone: no cambia nada en Mercado Libre.</p> : null}
        </div>
        {onVerTodo ? <button type="button" className="secondary" onClick={onVerTodo}>Ver todo</button> : null}
      </div>
      {state.status === "loading" ? <div className="ml-skeleton" role="status" aria-label="Cargando RADAR"><i /><i /></div> : null}
      {state.status === "error" ? <p className="muted">No se pudo leer Mercado Libre: {state.error}</p> : null}
      {radar && !radar.rows.length ? <p className="muted">{radar.enough ? "Sin oportunidades claras hoy." : "Todavía no hay datos suficientes para RADAR."}</p> : null}
      {radar && radar.rows.length ? <div className="ml-radar-list">{radar.rows.slice(0, max).map((row) => <RadarCard key={row.id} row={row} nickname={nickname} compact />)}</div> : null}
    </section>
  );
}
