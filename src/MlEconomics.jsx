import { AccountTag } from "./MlAccountTag.jsx";
import { OfflineNotice } from "./StateNotice.jsx";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { RESTOCK_DAYS, economicsTotals, economicsView, filterEconomics } from "./ml-economics-view.mjs";
import { loadEconomics } from "./ml-economics-data.js";
import { loadDollar } from "./product-hub-data.js";
import { Pager, usePaged } from "./Pager.jsx";
import { readPages } from "./read-pages.mjs";

// Ventas → Mercado Libre → "Stock y ganancia" (23/10): qué reponer y cuánto queda de cada venta después de
// Mercado Libre, contra el precio de lista del cotizador. Solo lee ML; el costo por unidad lo carga Felipe.
// 02/12 (Felipe): la ganancia salió de Mercado Libre y pasó a Gerencia → Canales → Ganancia ML (MlProfit);
// en Mercado Libre queda «Para reponer» (part="restock") dentro de Publicaciones.
const money = (value) => (typeof value === "number" ? `$ ${Math.round(value).toLocaleString("es-AR")}` : "—");
const pct = (value) => (value == null ? "—" : `${value.toLocaleString("es-AR")} %`);

function Title({ item, nickname }) {
  return <><a href={item.permalink} target="_blank" rel="noreferrer">{String(item.title || item.id).slice(0, 60)} <ExternalLink size={11} /></a><div className="small"><AccountTag name={nickname[item.seller_id] || "cuenta"} /></div></>;
}

function CostCell({ row, isAdmin, session, onSaved }) {
  const manualValue = row.costSource === "manual" ? String(row.cost) : "";
  const [value, setValue] = useState(manualValue);
  const [state, setState] = useState("");
  const sourceLabel = row.costSource === "compra" ? "última compra" : row.costSource === "manual" ? "a mano" : row.costEstimated ? "Contabilium (estimado)" : "Contabilium";
  const systemNote = row.systemCost != null ? `Sistema: ${money(row.systemCost)}${row.costVia ? ` (SKU ${row.costVia})` : ""}` : "";
  // 02/12 (Felipe): el costo del sistema se usa solo; el cargado a mano en la publicación gana si existe.
  if (!isAdmin) return row.cost == null ? <span className="muted small">{row.costMissing || "—"}</span> : <span className="ml-cost">{money(row.cost)} <span className="muted small">{sourceLabel}</span></span>;
  async function save() {
    setState("…");
    const response = await adminFetch({ action: "mercadolibre", op: "economics-cost", id: row.item.id, unitCost: value.trim() }, session?.access_token).catch(() => null);
    setState(response?.ok ? "✓" : "error");
    if (response?.ok) onSaved(row.item.id, value.trim() === "" ? null : Number(value.replace(/\./g, "").replace(",", ".")));
  }
  return (
    <span className="ml-cost">
      {row.costSource && row.costSource !== "manual" ? <span>{money(row.cost)} <span className="muted small" title="Sale de Stock → Hoja (panel del producto).">{sourceLabel}</span></span> : null}
      <input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} onBlur={() => { if (value !== manualValue) save(); }} placeholder={row.costSource && row.costSource !== "manual" ? "a mano (opcional)" : "costo + IVA"} aria-label={`Costo a mano de ${row.item.title}`} />
      {row.costSource === "manual" ? <span className="muted small" title="Lo cargado a mano en esta publicación gana sobre el costo del sistema. Borralo para volver al del sistema."> a mano{systemNote ? ` · ${systemNote}` : ""}</span> : null}
      {row.cost == null && row.costMissing ? <span className="muted small"> {row.costMissing}</span> : null}
      {state && <span className="muted small">{state}</span>}
    </span>
  );
}

// 1/12 (Felipe: «Para reponer no es dinero»): part="restock" muestra solo lo que hay que reponer (va en Publicaciones);
// por defecto, la ganancia (Dinero).
export function MlEconomics({ supabase, session, isAdmin, items = [], seller = "", nickname = {}, part = "money" }) {
  const [state, setState] = useState({ status: "loading", economics: [], skus: {}, listPrices: {} });
  useEffect(() => {
    let alive = true;
    Promise.all([loadEconomics(supabase), loadDollar()])
      .then(([data, dollar]) => { if (alive) setState({ status: "ready", ...data, dollar }); })
      .catch((error) => { if (alive) setState({ status: /ml_item_economics|does not exist|schema cache/i.test(String(error?.message || "")) ? "missing" : "error", economics: [], skus: {}, listPrices: {} }); });
    return () => { alive = false; };
  }, [supabase]);
  const view = useMemo(() => economicsView({ items, economics: state.economics, listPrices: state.listPrices, skus: state.skus, seller, dollar: state.dollar, productCosts: state.productCosts || {}, costStatus: state.costStatus || {} }), [items, state, seller]);
  function onSaved(id, cost) { setState((current) => ({ ...current, economics: current.economics.some((row) => row.id === id) ? current.economics.map((row) => (row.id === id ? { ...row, unit_cost: cost } : row)) : [...current.economics, { id, unit_cost: cost }] })); }

  if (state.status === "loading") return <p className="muted" role="status">Calculando stock y ganancia…</p>;
  if (state.status === "missing") return <p className="muted">Falta la tabla de ganancia de Mercado Libre en la base.</p>;
  if (state.status === "error") return <p className="muted">No se pudo leer stock y ganancia.</p>;
  if (part === "restock") return (
    <div className="content-stack">
      <section className="panel">
        <div className="panel-head"><div><h2>Para reponer ({view.restock.length})</h2><p className="muted small">Sin stock con ventas, o el stock alcanza {RESTOCK_DAYS} días o menos al ritmo de los últimos 30 días.</p></div></div>
        {view.restock.length === 0 ? <p className="muted">Nada para reponer por ahora.</p> : (
          <div className="table-scroll"><table className="sales-history-table">
            <thead><tr><th>Publicación</th><th>Stock</th><th>Vende por día</th><th>Alcanza</th></tr></thead>
            <tbody>{view.restock.map((row) => <tr key={row.item.id}><td><Title item={row.item} nickname={nickname} /></td><td>{row.stock ?? "—"}</td><td>{row.perDay.toLocaleString("es-AR")}</td><td><strong>{row.restock}</strong></td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
  return <MlProfitTable state={state} view={view} isAdmin={isAdmin} session={session} nickname={nickname} onSaved={onSaved} />;
}

const STATUS_LABEL = { active: "activa", paused: "pausada", closed: "cerrada", under_review: "en revisión", inactive: "inactiva" };

// La tabla de ganancia (02/12: vive en Gerencia → Canales → Ganancia ML). TODAS las publicaciones, con filtros;
// las que no vendieron en 30 días dicen «sin ventas en 30 días».
function MlProfitTable({ state, view, isAdmin, session, nickname, onSaved, accounts = [] }) {
  const [seller, setSeller] = useState("");
  const [ventas, setVentas] = useState("");
  const [costo, setCosto] = useState("");
  const [estado, setEstado] = useState("active");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterEconomics(view.rows, { seller, ventas, costo, estado, query }), [view.rows, seller, ventas, costo, estado, query]);
  const totals = useMemo(() => economicsTotals(shown), [shown]);
  const paged = usePaged(shown, 25, [seller, ventas, costo, estado, query].join("|"));
  const statuses = [...new Set(view.rows.map((row) => row.item.status).filter(Boolean))];
  return (
    <div className="content-stack">
      <section className="gerencia-kpi-grid ml-profit-kpis">
        <article className="gerencia-kpi"><span>Facturado 30 días</span><strong>{money(totals.revenue)}</strong></article>
        <article className="gerencia-kpi"><span>Comisiones</span><strong>{money(totals.fees)}</strong></article>
        <article className="gerencia-kpi"><span>Envíos</span><strong>{money(totals.shipping)}</strong></article>
        <article className="gerencia-kpi"><span>Queda</span><strong>{money(totals.net)}</strong></article>
        <article className="gerencia-kpi"><span>Ganancia sobre costo</span><strong>{totals.withMargin ? money(totals.margin) : "—"}</strong><div className="gerencia-kpi-sub"><small className="muted">sin IVA · {totals.withMargin} de {totals.selling} con costo</small></div></article>
        {state.costsHidden
          ? <article className="gerencia-kpi"><span>Costos</span><strong>—</strong><div className="gerencia-kpi-sub"><small className="muted">los ven administradores, gerencia y jefe de depósito</small></div></article>
          : <article className={`gerencia-kpi${totals.withoutCost ? " is-warn" : ""}`}><span>Vendieron sin costo</span><strong>{totals.withoutCost}</strong><div className="gerencia-kpi-sub"><small className="muted">no entran en la ganancia</small></div></article>}
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2>Ganancia por publicación ({shown.length})</h2><p className="muted small">Precios con IVA; costo + IVA; lista del cotizador al dólar BNA{state.dollar ? ` $ ${state.dollar.rate.toLocaleString("es-AR")}` : ""}.</p></div></div>
        <div className="cleanup-filters ml-list-filters">
          {accounts.length > 1 && <label>Cuenta<select value={seller} onChange={(event) => setSeller(event.target.value)}><option value="">Todas</option>{accounts.map((account) => <option key={account.seller_id} value={account.seller_id}>{account.nickname || account.seller_id}</option>)}</select></label>}
          <label>Ventas<select value={ventas} onChange={(event) => setVentas(event.target.value)}><option value="">Todas</option><option value="con">Con ventas</option><option value="sin">Sin ventas en 30 días</option></select></label>
          <label>Costo<select value={costo} onChange={(event) => setCosto(event.target.value)}><option value="">Todos</option><option value="con">Con costo</option><option value="sin">Sin costo</option></select></label>
          <label>Estado<select value={estado} onChange={(event) => setEstado(event.target.value)}><option value="">Todos</option>{statuses.map((key) => <option key={key} value={key}>{STATUS_LABEL[key] || key}</option>)}</select></label>
          <label>Buscar<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Título, MLA o SKU" /></label>
        </div>
        {shown.length === 0 ? <p className="muted">No hay publicaciones con ese filtro.</p> : (
          <div className="table-scroll"><table className="sales-history-table ml-board-table ml-profit-table">
            <thead><tr><th>Publicación</th><th className="num">Vendidas</th><th className="num">Precio</th><th className="num">Comisión</th><th className="num">Envío</th><th className="num">Queda</th><th className="num">Lista</th><th>Costo</th><th className="num">Margen + IVA</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.item.id}>
                <td><Title item={row.item} nickname={nickname} />{row.item.status !== "active" && <span className="muted small"> · {STATUS_LABEL[row.item.status] || row.item.status}</span>}</td>
                <td data-label="Vendidas" className="num">{row.units || 0}</td>
                <td data-label="Precio" className="num">{money(row.unitPrice)}</td>
                {row.units === 0 ? <td colSpan={3} data-label="30 días" className="muted small">sin ventas en 30 días</td> : (<>
                  <td data-label="Comisión" className="num">{money(row.feePerUnit)}<div className="muted small">{pct(row.feePct)}</div></td>
                  <td data-label="Envío" className="num">{row.shipping == null ? <span className="muted small">sin medir</span> : money(row.shipping)}</td>
                  <td data-label="Queda" className="num"><strong>{money(row.net)}</strong><div className="muted small">{pct(row.netPct)}</div></td>
                </>)}
                <td data-label="Lista" className="num">{row.list ? <>{money(row.list.gross)}{row.vsList != null && <div className={`small ${row.vsList < 0 ? "ml-below" : "muted"}`}>{row.vsList > 0 ? "+" : ""}{pct(row.vsList)}</div>}</> : <span className="muted small">{row.sku ? (state.listPrices[row.sku] ? "sin dólar" : "sin precio") : "sin SKU"}</span>}</td>
                <td data-label="Costo"><CostCell row={row} isAdmin={isAdmin} session={session} onSaved={onSaved} /></td>
                <td data-label="Margen + IVA" className="num">{row.margin == null ? (row.marginMissing ? <span className="muted small">{row.marginMissing}</span> : "—") : row.checkCost ? <span className="ml-below small" title="Casi siempre es un costo en dólares o por pack: cargalo en pesos, + IVA, por unidad.">Revisar costo</span> : <>{money(row.margin)}<div className="muted small">{pct(row.marginPct)}</div></>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="publicaciones" />
      </section>
    </div>
  );
}

const PROFIT_COLUMNS = "id,seller_id,title,permalink,status,price,currency,sold_quantity,available_quantity,sku,variation_skus";

// Gerencia → Canales → Ganancia ML (02/12): carga sola las publicaciones (todas, no solo las que vendieron).
export function MlProfit({ supabase, session = null, isAdmin = false }) {
  const [state, setState] = useState({ status: "loading", economics: [], skus: {}, listPrices: {}, items: [], accounts: [] });
  useEffect(() => {
    let alive = true;
    if (!supabase?.from) return undefined;
    Promise.all([
      loadEconomics(supabase, { allStatuses: true }),
      loadDollar(),
      readPages(() => supabase.from("ml_items").select(PROFIT_COLUMNS).order("id")),
      Promise.resolve(supabase.rpc("ml_account_names")).then(({ data }) => data || [], () => []),
    ])
      .then(([data, dollar, items, accounts]) => { if (alive) setState({ status: "ready", ...data, dollar, items, accounts }); })
      .catch((error) => { if (alive) setState({ status: /ml_item_economics|does not exist|schema cache/i.test(String(error?.message || "")) ? "missing" : "error", economics: [], skus: {}, listPrices: {}, items: [], accounts: [] }); });
    return () => { alive = false; };
  }, [supabase]);
  const nickname = useMemo(() => Object.fromEntries(state.accounts.map((account) => [account.seller_id, account.nickname])), [state.accounts]);
  const view = useMemo(() => economicsView({ items: state.items, economics: state.economics, listPrices: state.listPrices, skus: state.skus, dollar: state.dollar, productCosts: state.productCosts || {}, costStatus: state.costStatus || {}, statuses: null }), [state]);
  function onSaved(id, cost) { setState((current) => ({ ...current, economics: current.economics.some((row) => row.id === id) ? current.economics.map((row) => (row.id === id ? { ...row, unit_cost: cost } : row)) : [...current.economics, { id, unit_cost: cost }] })); }
  if (!supabase) return <OfflineNotice what="Stock y ganancia" />;
  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando ganancia"><i /><i /><i /></div>;
  if (state.status === "missing") return <p className="muted">Falta la tabla de ganancia de Mercado Libre en la base.</p>;
  if (state.status === "error") return <p className="muted">No se pudo leer la ganancia de Mercado Libre.</p>;
  return <MlProfitTable state={state} view={view} isAdmin={isAdmin} session={session} nickname={nickname} onSaved={onSaved} accounts={state.accounts} />;
}
