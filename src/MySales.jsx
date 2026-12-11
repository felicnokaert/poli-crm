// Ventas → Mis ventas (5/12, testeo de Felipe: «a los comerciales Ventas les sale vacío»). Las ventas REALES de
// Contabilium del comercial, con la misma cuenta que Gerencia → Ventas → Por vendedor (dólares sin IVA, POLIOCHO 0003
// repartido por la ficha del cliente). Cada comercial ve SOLO lo suyo; administradores, Gerencia y Jefe de ventas eligen
// el comercial. Abajo, «Mi comisión» (solo la propia, si gerencia la habilitó). Solo lee.
// 6/12 (Felipe: «mejorá el tablero»): números grandes con el cambio contra el período anterior, gráfico de los últimos
// 6 meses y «Ver por» razón social y unidad, familia, cliente o producto (listas por páginas).
import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, Search } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { sellerDirectory } from "./gerencia-model.mjs";
import { assignmentsMap } from "./gerencia-vendedores.mjs";
import { barHeights, compareClients, delta, goalLines, lastMonths, myIds, periodPair, productsOf, salesOf, sellerOptions, shareRows, ticketOf } from "./my-sales.mjs";
import { loadSellerConfig, loadSellerItems, loadVendedoresBoard } from "./my-sales-data.js";
import { CompanyUnitTree, ComplianceCell, usdShort } from "./GerenciaParts.jsx";
import { loadSellerNames } from "./gerencia-data.js";
import { Pager, usePaged } from "./Pager.jsx";
import MyCommission from "./MyCommission.jsx";
import { COMISIONES_VISIBLES } from "./comisiones-flag.mjs";
import SaleDetail, { LinkChip } from "./SaleDetail.jsx";
import { loadSellerComps, useSaleLinks } from "./sale-link-data.js";
import { LINK_STATES, pendingSales, unifiedRows } from "./sale-link.mjs";
import { netAmountInUsd } from "./sales-model.mjs";
import { companyLabel } from "./billing-view.mjs";

const PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];
const PREV_LABEL = { mes: "el mes anterior", trimestre: "el trimestre anterior", anio: "el año anterior" };
const MINE = "__mios";
const EMPTY = [];
const VIEWS = [["comprobantes", "Comprobantes"], ["clientes", "Clientes"], ["razon", "Razón social y unidad"], ["familia", "Familia"], ["productos", "Productos"]];
const DOC_FILTERS = [["todos", "Todos"], ["contabilium", "De Contabilium"], ["manual", "Cargadas a mano"], ...Object.entries(LINK_STATES).map(([id, info]) => [id, info.label])];
const CLIENT_FILTERS = [["todos", "Todos"], ["nuevos", "Nuevos"], ["bajaron", "Compraron menos"], ["dejaron", "Dejaron de comprar"]];

function Delta({ change, money: isMoney = false, label = "" }) {
  if (!change?.dir) return null;
  if (change.dir === "new") return <small className="ms-delta is-new" title={`Contra ${label}`}>nuevo (antes 0)</small>;
  const Icon = change.dir === "up" ? ArrowUpRight : change.dir === "down" ? ArrowDownRight : Minus;
  const diff = isMoney ? usdShort(Math.abs(change.diff)) : Math.abs(change.diff).toLocaleString("es-AR");
  return (
    <small className={`ms-delta is-${change.dir}`} title={`Contra ${label}`} aria-label={`${change.pct} % contra ${label}`}>
      <Icon size={14} aria-hidden="true" />
      {change.pct > 0 ? "+" : ""}{change.pct} % <span className="ms-delta-diff">· {change.diff >= 0 ? "+" : "−"}{diff}</span>
    </small>
  );
}

// Valor corto para arriba de cada barra: «51 mil», «850».
const barLabel = (usd) => { const n = Number(usd) || 0; return Math.abs(n) >= 1000 ? `${Math.round(n / 1000).toLocaleString("es-AR")} mil` : Math.round(n).toLocaleString("es-AR"); };

function Kpi({ title, value, children }) {
  return (
    <article className="ms-kpi">
      <span>{title}</span>
      <strong>{value}</strong>
      {children}
    </article>
  );
}

function MonthsChart({ months = [], selectedFrom = "", selectedTo = "" }) {
  if (!months.length) return null;
  const heights = barHeights(months.map((month) => month.usd));
  const best = months.reduce((top, month, index) => (month.usd > (months[top]?.usd ?? -Infinity) ? index : top), 0);
  return (
    <div className="ms-chart" role="img" aria-label={`Ventas de los últimos ${months.length} meses: ${months.map((month) => `${month.label} ${usdShort(month.usd)}`).join(", ")}`}>
      {months.map((month, index) => {
        const inPeriod = month.from <= selectedTo && month.to >= selectedFrom;
        return (
          <div key={month.key} className={`ms-chart-col${inPeriod ? " is-selected" : ""}`} title={`${month.label}: ${money(month.usd, "USD")}`}>
            <span className="ms-chart-value">{index === best || inPeriod ? barLabel(month.usd) : ""}</span>
            <div className="ms-chart-track"><i style={{ height: `${Math.max(heights[index], month.usd > 0 ? 2 : 0)}%` }} /></div>
            <span className="ms-chart-label">{month.label.replace(/ \d{4}$/, "")}</span>
          </div>
        );
      })}
    </div>
  );
}

function ShareBars({ rows = [], empty = "Sin ventas en el período." }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="ms-share">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="ms-share-line"><span>{row.label}</span><strong className="num">{money(row.usd, "USD")}</strong></div>
          <div className="ms-share-track" aria-hidden="true"><i style={{ width: `${Math.min(100, row.pct)}%` }} /></div>
          <small className="muted">{row.pct} % del total</small>
        </li>
      ))}
    </ul>
  );
}

function ClientsView({ current = [], previous = [], prevLabel = "" }) {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("todos");
  const rows = useMemo(() => compareClients(current, previous), [current, previous]);
  const counts = useMemo(() => ({
    todos: rows.filter((row) => !row.gone).length,
    nuevos: rows.filter((row) => row.isNew).length,
    bajaron: rows.filter((row) => !row.gone && !row.isNew && row.usd < row.prevUsd).length,
    dejaron: rows.filter((row) => row.gone).length,
  }), [rows]);
  const visible = useMemo(() => {
    const words = text.trim().toLowerCase();
    return rows.filter((row) => (filter === "todos" ? !row.gone : filter === "nuevos" ? row.isNew : filter === "bajaron" ? !row.gone && !row.isNew && row.usd < row.prevUsd : row.gone)
      && (!words || String(row.cliente).toLowerCase().includes(words)));
  }, [rows, filter, text]);
  const paged = usePaged(visible, 20, `${filter}|${text}`);
  return (
    <>
      <div className="billing-filters">
        <label className="search"><Search size={15} aria-hidden="true" /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" /></label>
        <div className="segmented ms-chips" role="group" aria-label="Qué clientes ver">
          {CLIENT_FILTERS.map(([id, label]) => <button key={id} type="button" className={filter === id ? "selected" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} · {counts[id]}</button>)}
        </div>
      </div>
      {visible.length ? (
        <>
          <div className="table-scroll"><table className="sales-history-table gerencia-table ms-table">
            <thead><tr><th scope="col">Cliente</th><th scope="col" className="num">Vendido</th><th scope="col" className="num">{prevLabel ? `En ${prevLabel}` : "Antes"}</th><th scope="col" className="num">Cambio</th><th scope="col" className="num">Comprobantes</th></tr></thead>
            <tbody>
              {paged.rows.map((client) => (
                <tr key={client.key}>
                  <td data-label="Cliente"><strong>{client.cliente}</strong>{client.isNew ? <small className="ms-tag is-new">nuevo</small> : null}{client.gone ? <small className="ms-tag is-gone">dejó de comprar</small> : null}{client.atribuido ? <small className="muted"> · parte facturada por otro</small> : null}</td>
                  <td data-label="Vendido" className="num">{money(client.usd, "USD")}</td>
                  <td data-label={prevLabel ? `En ${prevLabel}` : "Antes"} className="num">{client.prevUsd ? money(client.prevUsd, "USD") : "—"}</td>
                  <td data-label="Cambio" className={`num${!client.prevUsd ? "" : client.usd < client.prevUsd ? " ms-down" : client.usd > client.prevUsd ? " ms-up" : ""}`}>{client.prevUsd ? `${client.usd >= client.prevUsd ? "+" : "−"}${usdShort(Math.abs(client.usd - client.prevUsd))}` : "—"}</td>
                  <td data-label="Comprobantes" className="num">{client.comprobantes || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager paged={paged} label="clientes" />
        </>
      ) : <p className="muted small">No hay clientes con este filtro.</p>}
    </>
  );
}

function ProductsView({ state }) {
  const [text, setText] = useState("");
  const products = useMemo(() => productsOf(state.items || []), [state.items]);
  const total = useMemo(() => products.reduce((sum, row) => sum + Math.max(0, row.usd), 0), [products]);
  const visible = useMemo(() => {
    const words = text.trim().toLowerCase();
    return products.filter((row) => !words || `${row.codigo} ${row.nombre}`.toLowerCase().includes(words));
  }, [products, text]);
  const paged = usePaged(visible, 20, text);
  if (state.loading) return <div className="ml-skeleton" role="status" aria-label="Cargando productos"><i /><i /><i /></div>;
  if (state.error) return <p className="form-notice">No se pudieron leer los productos: {state.error}</p>;
  return (
    <>
      <p className="muted small">Por producto se ve lo facturado a tu nombre (sin la parte de POLIOCHO repartida por la ficha del cliente, que no trae renglones por comercial).</p>
      <div className="billing-filters">
        <label className="search"><Search size={15} aria-hidden="true" /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar producto o código" aria-label="Buscar producto o código" /></label>
      </div>
      {visible.length ? (
        <>
          <div className="table-scroll"><table className="sales-history-table gerencia-table ms-table">
            <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Vendido</th><th scope="col" className="num">% del total</th></tr></thead>
            <tbody>
              {paged.rows.map((row) => (
                <tr key={row.key}>
                  <td data-label="Producto"><strong>{row.nombre}</strong>{row.codigo ? <small className="muted"> · {row.codigo}</small> : null}</td>
                  <td data-label="Cantidad" className="num">{row.cantidad.toLocaleString("es-AR")}</td>
                  <td data-label="Vendido" className="num">{money(row.usd, "USD")}</td>
                  <td data-label="% del total" className="num">{total > 0 ? `${Math.round((Math.max(0, row.usd) / total) * 1000) / 10} %` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager paged={paged} label="productos" />
        </>
      ) : <p className="muted small">{products.length ? "Ningún producto coincide con la búsqueda." : "Sin productos facturados a tu nombre en el período."}</p>}
    </>
  );
}

// 11/12 (Felipe: «lo que se sube a Ventas relacionado por número de comprobante y cliente, y dentro la info»): una sola
// lista con los comprobantes de Contabilium del período y las ventas cargadas a mano que todavía no están en Contabilium
// (las vinculadas ya vienen por Contabilium, marcadas). Más reciente primero; tocar una abre su ficha.
function DocsView({ state, rows = [], onOpen }) {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("todos");
  const counts = useMemo(() => {
    const out = Object.fromEntries(DOC_FILTERS.map(([id]) => [id, 0]));
    for (const row of rows) {
      out.todos += 1;
      if (row.kind === "contabilium") out.contabilium += 1; else out.manual += 1;
      if (row.state in out && row.state !== "contabilium") out[row.state] += 1;
    }
    return out;
  }, [rows]);
  const visible = useMemo(() => {
    const words = text.trim().toLowerCase();
    return rows.filter((row) => (filter === "todos" || (filter === "contabilium" ? row.kind === "contabilium" : filter === "manual" ? row.kind === "manual" : row.state === filter))
      && (!words || `${row.customer} ${row.number} ${row.tipo}`.toLowerCase().includes(words)));
  }, [rows, filter, text]);
  const paged = usePaged(visible, 20, `${filter}|${text}`);
  if (state.loading) return <div className="ml-skeleton" role="status" aria-label="Cargando comprobantes"><i /><i /><i /></div>;
  if (state.error) return <p className="form-notice">No se pudieron leer los comprobantes: {state.error}</p>;
  return (
    <>
      <div className="billing-filters">
        <label className="search"><Search size={15} aria-hidden="true" /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Cliente o número" aria-label="Buscar por cliente o número de comprobante" /></label>
        <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Qué comprobantes ver">
          {DOC_FILTERS.filter(([id]) => id === "todos" || counts[id]).map(([id, label]) => <option key={id} value={id}>{label} · {counts[id]}</option>)}
        </select>
      </div>
      {visible.length ? (
        <>
          <div className="table-scroll"><table className="sales-history-table gerencia-table ms-table ms-docs">
            <thead><tr><th scope="col">Fecha</th><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col" className="num">Neto USD</th><th scope="col">Estado</th></tr></thead>
            <tbody>
              {paged.rows.map((row) => (
                <tr key={row.key} className="ms-doc-row" tabIndex={0} onClick={() => onOpen(row)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(row); } }} aria-label={`Abrir ${row.tipo || "comprobante"} ${row.number || ""} de ${row.customer || ""}`}>
                  <td data-label="Fecha">{row.date ? row.date.split("-").reverse().join("/") : "—"}</td>
                  <td data-label="Comprobante"><strong>{row.tipo} {row.number || "sin número"}</strong>{row.comp?.company ? <small className="muted"> · {companyLabel(row.comp.company)}</small> : row.sale?.unit ? <small className="muted"> · {row.sale.unit}</small> : null}</td>
                  <td data-label="Cliente">{row.customer || "—"}</td>
                  <td data-label="Neto USD" className="num">{row.usd !== null && row.usd !== undefined ? money(row.usd, "USD") : row.sale?.currency === "USD" ? money(row.sale.netAmount, "USD") : row.sale ? money(row.sale.netAmount, "ARS") : "—"}</td>
                  <td data-label="Estado"><LinkChip state={row.state} />{row.kind === "contabilium" && row.sale ? <small className="muted"> cargada a mano</small> : null}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager paged={paged} label="comprobantes" />
        </>
      ) : <p className="muted small">{rows.length ? "Ningún comprobante con este filtro." : "Sin comprobantes en el período."}</p>}
    </>
  );
}

export default function MySales({ supabase = null, email = "", fullName = "", seeAll = false, today = arToday(), manualSales = [], usdRate = 0, appClients = [], onOpenClient = null, onEditSale = null, onSaveSale = null }) {
  const [pick, setPick] = useState(0);
  const [who, setWho] = useState(MINE);
  const [view, setView] = useState("comprobantes");
  const [state, setState] = useState({ loading: true, error: "", data: null, prev: null });
  const [trend, setTrend] = useState({ loading: true, rows: [] });
  const [itemsState, setItemsState] = useState({ loading: false, error: "", items: null, key: "" });
  const [names, setNames] = useState({ names: {}, emails: {} });
  const [config, setConfig] = useState({ overrides: {}, meses: {} });
  const [type, index] = PICKS[pick];
  const { current: period, previous } = useMemo(() => periodPair(type, index, today), [type, index, today]);
  const months = useMemo(() => lastMonths(today, 6), [today]);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      const [info, conf] = await Promise.all([loadSellerNames(supabase), loadSellerConfig(supabase)]);
      if (alive) { setNames(info); setConfig(conf); }
    })();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !period) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      try {
        const [data, prev] = await Promise.all([
          loadVendedoresBoard(supabase, period),
          previous ? loadVendedoresBoard(supabase, previous).catch(() => null) : Promise.resolve(null),
        ]);
        if (alive) setState({ loading: false, error: "", data, prev });
      } catch (failure) {
        if (alive) setState({ loading: false, error: failure?.message || String(failure), data: null, prev: null });
      }
    })();
    return () => { alive = false; };
  }, [supabase, period?.from, period?.to, previous?.from, previous?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  // Los últimos 6 meses, después de lo principal (cada mes se guarda en memoria: el actual ya está leído).
  useEffect(() => {
    if (!supabase || state.loading) return undefined;
    let alive = true;
    (async () => {
      const rows = await Promise.all(months.map((month) => loadVendedoresBoard(supabase, month).catch(() => null)));
      if (alive) setTrend({ loading: false, rows });
    })();
    return () => { alive = false; };
  }, [supabase, months, state.loading]);

  const directory = useMemo(() => sellerDirectory({ names: names.names, emails: names.emails, overrides: config.overrides }), [names, config.overrides]);
  const mine = useMemo(() => myIds(email, { ...names, fullName }), [email, names, fullName]);
  const options = useMemo(() => (seeAll ? sellerOptions(directory) : []), [seeAll, directory]);
  const picked = who === MINE ? null : options.find((option) => option.key === who) || null;
  const ids = picked ? picked.ids : mine;
  const idsKey = [...ids].sort().join(",");
  const sellerKey = picked ? picked.key : (directory.get([...mine][0] || "")?.key || String(email).toLowerCase());
  const summarize = (data) => (data ? salesOf(data.rows, { ids, directory, assignments: assignmentsMap(data.assignments?.rows || []) }) : null);
  const summary = useMemo(() => summarize(state.data), [state.data, idsKey, directory]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevSummary = useMemo(() => summarize(state.prev), [state.prev, idsKey, directory]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthRows = useMemo(() => months.map((month, i) => ({ ...month, usd: summarize(trend.rows[i])?.usd || 0 })), [months, trend.rows, idsKey, directory]); // eslint-disable-line react-hooks/exhaustive-deps
  const goals = useMemo(() => (summary ? goalLines(summary, config.meses, sellerKey, period) : []), [summary, config.meses, sellerKey, period]);
  const itemsKey = `${period?.from}|${period?.to}|${idsKey}`;
  // Ventas cargadas a mano (solo las propias: son del espacio de quien mira) y su vínculo con Contabilium.
  const ownSales = picked ? EMPTY : manualSales || EMPTY;
  const { links } = useSaleLinks(supabase, ownSales);
  const periodSales = useMemo(() => ownSales.filter((sale) => { const date = String(sale.date || "").slice(0, 10); return period && date >= period.from && date <= period.to; }), [ownSales, period?.from, period?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = useMemo(() => pendingSales(periodSales, links), [periodSales, links]);
  const pendingUsd = pending.reduce((sum, sale) => sum + netAmountInUsd(sale, usdRate), 0);
  const pendingArsSinTc = usdRate > 0 ? 0 : pending.filter((sale) => sale.currency !== "USD" && Number(sale.netAmount) > 0).length;
  const [docsState, setDocsState] = useState({ loading: false, error: "", comps: null, key: "" });
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    if (view !== "comprobantes" || !supabase || !period || docsState.key === itemsKey) return undefined;
    let alive = true;
    setDocsState({ loading: true, error: "", comps: null, key: itemsKey });
    (async () => {
      try {
        const comps = ids.size ? await loadSellerComps(supabase, period, ids) : [];
        if (alive) setDocsState({ loading: false, error: "", comps, key: itemsKey });
      } catch (failure) {
        if (alive) setDocsState({ loading: false, error: failure?.message || String(failure), comps: null, key: itemsKey });
      }
    })();
    return () => { alive = false; };
  }, [view, supabase, itemsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const docRows = useMemo(() => unifiedRows({ comps: docsState.comps || [], sales: ownSales, links, from: period?.from, to: period?.to }), [docsState.comps, ownSales, links, period?.from, period?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  // Si la venta abierta cambia (se confirmó o desvinculó), la ficha se actualiza con el vínculo nuevo.
  useEffect(() => {
    if (!detail?.sale) return;
    const fresh = ownSales.find((sale) => sale.id === detail.sale.id);
    const link = links?.get(detail.sale.id);
    if (fresh && link && (fresh !== detail.sale || link.state !== detail.state || link.comp !== detail.comp)) setDetail({ ...detail, sale: fresh, comp: link.comp || detail.comp, state: link.state, candidates: link.candidates || [] });
  }, [ownSales, links]); // eslint-disable-line react-hooks/exhaustive-deps
  const openRow = (row) => {
    const link = row.sale ? links?.get(row.sale.id) : null;
    setDetail({ kind: row.kind, sale: row.sale, comp: row.comp || link?.comp || null, state: row.state, candidates: link?.candidates || [] });
  };

  // Productos: se leen recién cuando se elige «Productos».
  useEffect(() => {
    if (view !== "productos" || !supabase || !period || !ids.size || itemsState.key === itemsKey) return undefined;
    let alive = true;
    setItemsState({ loading: true, error: "", items: null, key: itemsKey });
    (async () => {
      try {
        const items = await loadSellerItems(supabase, period, ids);
        if (alive) setItemsState({ loading: false, error: "", items, key: itemsKey });
      } catch (failure) {
        if (alive) setItemsState({ loading: false, error: failure?.message || String(failure), items: null, key: itemsKey });
      }
    })();
    return () => { alive = false; };
  }, [view, supabase, itemsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!supabase) return <OfflineNotice what="Tus ventas de Contabilium" />;
  const notLinked = !picked && !mine.size;
  const title = picked ? `Ventas de ${picked.name}` : "Mis ventas";
  const prevLabel = previous ? `${PREV_LABEL[type]}${previous.partial ? " (mismos días)" : ""}` : "";
  const prevShort = previous?.label || "";
  return (
    <div className="content-stack my-sales">
      <section className="panel">
        <div className="panel-head">
          <div><span className="eyebrow">Contabilium · dólares sin IVA · {period?.label}</span><h2>{title}</h2></div>
          <div className="billing-filters ms-filters">
            <select value={pick} onChange={(event) => setPick(Number(event.target.value))} aria-label="Período">
              {PICKS.map(([, , label], i) => <option key={label} value={i}>{label}</option>)}
            </select>
            {seeAll ? (
              <select value={who} onChange={(event) => setWho(event.target.value)} aria-label="Comercial">
                <option value={MINE}>{mine.size ? "Las mías" : "Elegí un comercial"}</option>
                {options.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}
              </select>
            ) : null}
          </div>
        </div>
        {notLinked ? <p className="form-notice">Tu cuenta todavía no está unida a un vendedor de Contabilium. Pedile a un administrador que cargue tu mail en Datos → Contabilium → Vendedores.{seeAll ? " Mientras tanto, elegí un comercial arriba." : ""}</p> : null}
        {notLinked ? null : state.error ? <p className="form-notice">No se pudieron leer las ventas: {state.error}</p> : state.loading || !summary ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
          <>
            <div className="ms-kpis">
              <Kpi title="Vendido" value={money(summary.usd, "USD")}>
                <Delta change={prevSummary ? delta(summary.usd, prevSummary.usd) : null} money label={prevLabel} />
                {summary.atribuido >= 0.5 ? <small className="muted">incluye {money(summary.atribuido, "USD")} de clientes tuyos facturados por otro</small> : null}
                {pending.length ? <small className="muted ms-pending" title="Ventas que cargaste a mano y Contabilium todavía no tiene. Las que ya están en Contabilium no se suman dos veces.">+ {money(pendingUsd, "USD")} cargadas a mano, todavía sin Contabilium ({pending.length}){pendingArsSinTc ? `; ${pendingArsSinTc} en pesos sin tipo de cambio no se suman` : ""} · con esas: {money(summary.usd + pendingUsd, "USD")}</small> : null}
              </Kpi>
              <Kpi title="Clientes que compraron" value={summary.clients.length.toLocaleString("es-AR")}>
                <Delta change={prevSummary ? delta(summary.clients.length, prevSummary.clients.length) : null} label={prevLabel} />
              </Kpi>
              <Kpi title="Ticket promedio" value={money(ticketOf(summary), "USD")}>
                <Delta change={prevSummary ? delta(ticketOf(summary), ticketOf(prevSummary)) : null} money label={prevLabel} />
                <small className="muted">{summary.comprobantes} comprobantes</small>
              </Kpi>
              <Kpi title="Cumplimiento del objetivo" value={goals.length ? `${goals[0].pct} %` : "—"}>
                <ComplianceCell lines={goals} />
              </Kpi>
            </div>
            <p className="muted small">Facturas y COT menos notas de crédito; cada factura en pesos al dólar de esa factura, sin impuesto interno, envíos, fletes ni intereses. Mercado Libre no cuenta. Lo que facturó POLIOCHO (0003) cuenta para el comercial que se le asignó a esa venta en Ventas → Ventas 0003; si no se asignó, se reparte según el vendedor de la ficha del cliente.{prevShort ? ` Comparado con ${prevShort}${previous?.partial ? " hasta el mismo día" : ""}.` : ""}</p>
          </>
        )}
      </section>
      {notLinked || state.error || state.loading || !summary ? null : (
        <>
          <section className="panel ms-trend">
            <div className="panel-head"><div><span className="eyebrow">Tendencia · dólares sin IVA</span><h3>Últimos 6 meses</h3></div></div>
            {trend.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando meses"><i /><i /></div> : <MonthsChart months={monthRows} selectedFrom={period?.from} selectedTo={period?.to} />}
          </section>
          <section className="panel">
            <div className="panel-head"><div><span className="eyebrow">Desglose · {period?.label}</span><h3>Ver por</h3></div></div>
            <div className="segmented ms-views" role="tablist" aria-label="Ver las ventas por">
              {VIEWS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>{label}</button>)}
            </div>
            {view === "comprobantes" ? <DocsView state={docsState.key === itemsKey ? docsState : { loading: true }} rows={docRows} onOpen={openRow} /> : null}
            {view === "clientes" ? <ClientsView current={summary.clients} previous={prevSummary?.clients || []} prevLabel={prevShort} /> : null}
            {view === "razon" ? (Object.keys(summary.byCompanyUnidad || {}).length ? <CompanyUnitTree byCompanyUnidad={summary.byCompanyUnidad} /> : <p className="muted small">Sin ventas en el período.</p>) : null}
            {view === "familia" ? <ShareBars rows={shareRows(summary.byFamilia)} /> : null}
            {view === "productos" ? <ProductsView state={itemsState.key === itemsKey ? itemsState : { loading: true }} /> : null}
          </section>
        </>
      )}
      {detail ? (
        <SaleDetail
          row={detail}
          supabase={supabase}
          clients={appClients}
          sellerNames={names.names}
          onOpenClient={onOpenClient}
          onEdit={onEditSale ? (sale) => { setDetail(null); onEditSale(sale); } : null}
          onSaveSale={onSaveSale}
          onClose={() => setDetail(null)}
        />
      ) : null}
      {notLinked || !COMISIONES_VISIBLES ? null : <MyCommission supabase={supabase} persona={sellerKey} name={picked?.name || ""} today={today} />}
    </div>
  );
}
