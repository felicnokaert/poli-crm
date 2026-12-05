// Facturación (28/11): comprobantes de Contabilium (facturas y notas de crédito juntas, 1/12) y saldos por cobrar, con filtros, orden y páginas.
// Solo lee la copia de Contabilium (contabilium_comprobantes): no emite ni cambia nada.
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { isDraftComprobante, withoutDrafts } from "./contabilium-draft.mjs";
import { accessAllows, tabSubs } from "./team-access.mjs";
import { AGING, COMPANIES, KINDS, agingMatches, companyLabel, currencyOf, billingTotals, groupForPeriod, kindFilter, kindPrefix, money, periodLabel, pointsOfSale, signed, splitPointOfSale, periodRange } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { arToday } from "./ar-date.mjs";
import { STALE_DAYS, balanceMatches, balanceWeight, clientBalances, plural, sumBalances } from "./client-balances.mjs";
import { loadSaldoCuits, loadSaldos } from "./balances-data.js";
import { BalanceList, SaldosCorteNote } from "./BalanceDetail.jsx";
import { adminFetch } from "./admin-api.mjs";
import { isCuit11 } from "./bcra-view.mjs";
// 05/12 (Felipe, cobranzas): reclamos y bloqueo de despacho en cada cliente que debe (misma cuenta que Ventas → Deudores).
import { clientShare } from "./seller-balances.mjs";
import { cobranzaState, gestionKey, groupGestiones } from "./cobranza-reclamos.mjs";
import { loadGestiones } from "./cobranza-data.js";
import { NivelChip, ReclamosResumen } from "./CobranzaReclamos.jsx";

// 04/12: reporte de saldos de Contabilium (clientes y proveedores) y preguntas para administración.
const SaldosReporte = lazy(() => import("./SaldosReporte.jsx"));
const AdminQuestions = lazy(() => import("./AdminQuestions.jsx"));
// 04/12: control del tipo de cambio de los comprobantes en dólares y los LP (agente contador).
// 05/12: «Controles» = tipo de cambio + importes que no cierran + punto de venta inesperado.
const Controles = lazy(() => import("./Controles.jsx"));
const OPEN_FACTURACION_KEY = "poliplast-open-facturacion";
function openedTab(subs) {
  try {
    let wanted = sessionStorage.getItem(OPEN_FACTURACION_KEY);
    if (wanted === "Control de tipo de cambio") wanted = "Controles"; // nombre viejo (04/12)
    if (wanted) sessionStorage.removeItem(OPEN_FACTURACION_KEY);
    if (wanted && subs.includes(wanted)) return wanted;
  } catch { /* sin sessionStorage */ }
  return subs[0] || "";
}
// 04/12: aviso quincenal a comerciales y sus respuestas («¿por qué no pagó?»).
const AvisoDeudasPanel = lazy(() => import("./AvisoDeudasPanel.jsx"));

const SIZE = 25;
const PERIODS = [["30", "30 días"], ["60", "60 días"], ["90", "90 días"], ["365", "12 meses"], ["", "Todo"]];
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");

export default function Facturacion({ supabase = null, access = null }) {
  const subs = tabSubs("facturacion").filter((sub) => !access || accessAllows(access, "facturacion", sub));
  const [tab, setTab] = useState(() => openedTab(subs));
  if (!supabase) return <OfflineNotice what="Facturación" />;
  return (
    <div className="content-stack billing">
      {subs.length > 1 && (
        <div className="segmented" role="tablist" aria-label="Facturación">
          {subs.map((sub) => <button key={sub} type="button" role="tab" aria-selected={tab === sub} className={tab === sub ? "selected" : ""} onClick={() => setTab(sub)}>{sub}</button>)}
        </div>
      )}
      {tab === "Saldos" ? <Balances supabase={supabase} />
        : tab === "Reporte de saldos" ? <Suspense fallback={<p className="muted">Cargando…</p>}><SaldosReporte supabase={supabase} canSave={!access || access.role === "admin" || Boolean(access.owner)} /></Suspense>
        : tab === "Controles" ? <Suspense fallback={<p className="muted">Cargando…</p>}><Controles supabase={supabase} /></Suspense>
        : tab === "Respuestas de comerciales" ? <Suspense fallback={<p className="muted">Cargando…</p>}><AvisoDeudasPanel supabase={supabase} /></Suspense>
        : tab === "Preguntas" ? <Suspense fallback={<p className="muted">Cargando…</p>}><AdminQuestions supabase={supabase} /></Suspense>
        : <Vouchers key={tab} supabase={supabase} />}
    </div>
  );
}

// 07/12: en el celular (≤600 px) los desplegables de filtros quedan plegados detrás de «Filtros (N activos)».
// En la compu el contenedor usa display: contents y se ve todo como siempre.
function FilterSelects({ active = 0, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="secondary billing-filters-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Ocultar filtros" : "Filtros"}{active ? ` (${active} ${active === 1 ? "activo" : "activos"})` : ""}
      </button>
      <div className={`billing-filter-selects${open ? " is-open" : ""}`}>{children}</div>
    </>
  );
}

// Comprobantes: la base pagina (25 por página) y filtra; nunca se trae todo.
function Vouchers({ supabase, fixedKind = "" }) {
  const [company, setCompany] = useState("");
  const [pos, setPos] = useState("");
  const [kind, setKind] = useState(fixedKind || "facturas-nc");
  const [period, setPeriod] = useState("30");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("fecha");
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: "" });
  useEffect(() => { const timer = setTimeout(() => setQuery(text.trim()), 350); return () => clearTimeout(timer); }, [text]);
  useEffect(() => { setPage(1); }, [company, pos, kind, period, query, order]);
  useEffect(() => { setPos(""); }, [company]);
  useEffect(() => {
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      try {
        let request = supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente,total,saldo,moneda", { count: "exact" });
        const picked = splitPointOfSale(pos, company);
        if (picked.company) request = request.eq("company", picked.company);
        if (picked.pv) request = request.like("numero", `${picked.pv}-%`);
        const prefix = kindPrefix(kind);
        if (prefix) request = request.like("tipo", `${prefix}%`);
        else if (kindFilter(kind)) request = request.or(kindFilter(kind));
        const { from } = periodRange(period);
        if (from) request = request.gte("fecha", from);
        if (query) request = /^[\d-]+$/.test(query) ? request.ilike("numero", `%${query}%`) : request.ilike("cliente", `%${query}%`);
        request = order === "total" ? request.order("total", { ascending: false }) : request.order("fecha", { ascending: false }).order("numero", { ascending: false });
        const { data, error, count } = await request.range((page - 1) * SIZE, page * SIZE - 1);
        if (error) throw error;
        if (alive) setState({ rows: data || [], total: count || 0, loading: false, error: "" });
      } catch (failure) {
        if (alive) setState({ rows: [], total: 0, loading: false, error: failure.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, company, pos, kind, period, query, order, page]);
  const pages = Math.max(1, Math.ceil(state.total / SIZE));
  const paged = { page, pages, total: state.total, from: state.total ? (page - 1) * SIZE + 1 : 0, to: Math.min(state.total, page * SIZE), setPage };
  return (
    <section className="panel">
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Cliente o número de comprobante" aria-label="Buscar" /></label>
        <FilterSelects active={[company, pos, !fixedKind && kind !== "facturas-nc" ? kind || "todos" : "", order !== "fecha" ? order : ""].filter(Boolean).length}>
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={pos} onChange={(event) => setPos(event.target.value)} aria-label="Punto de venta"><option value="">Todos los puntos de venta</option>{pointsOfSale(company).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        {!fixedKind && <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
        <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="fecha">Más nuevos primero</option><option value="total">Mayor importe primero</option></select>
        </FilterSelects>
        <div className="segmented" role="tablist" aria-label="Período">{PERIODS.map(([id, label]) => <button key={id || "todo"} type="button" role="tab" aria-selected={period === id} className={period === id ? "selected" : ""} onClick={() => setPeriod(id)}>{label}</button>)}</div>
      </div>
      <BillingTotals supabase={supabase} company={company} pos={pos} kind={kind} period={period} query={query} />
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading && !state.rows.length ? <p className="muted">Cargando…</p> : state.rows.length === 0 ? <p className="muted">No hay comprobantes con esos filtros.</p> : (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col" className="num">Total</th><th scope="col" className="num">Saldo</th></tr></thead>
          <tbody>{state.rows.map((row) => {
            const currency = currencyOf(row.moneda);
            return (
              <tr key={`${row.company}-${row.id}`}>
                <td data-label="Fecha">{shortDate(row.fecha)}</td>
                <td data-label="Comprobante"><strong>{row.tipo}</strong> {row.numero}{isDraftComprobante(row) && <> <span className="badge warn" title="Guardado en Contabilium sin emitir: no cuenta como venta">Borrador</span></>}</td>
                <td data-label="Cliente">{row.cliente || "—"}</td>
                <td data-label="Empresa" className="small">{companyLabel(row.company)}</td>
                <td data-label="Total" className={`num${signed(row) < 0 ? " billing-credit" : ""}`}>{money(signed(row), currency)}</td>
                <td data-label="Saldo" className={`num${Number(row.saldo) > 0.5 ? " billing-due" : " muted"}`}>{Number(row.saldo) > 0.5 ? money(row.saldo, currency) : "—"}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      <Pager paged={paged} label="comprobantes" />
    </section>
  );
}

// Totales del período con los mismos filtros (la suma la hace la base: billing_totals) y un gráfico del neto.
function BillingTotals({ supabase, company, pos, kind, period, query }) {
  const [state, setState] = useState({ rows: [], loading: true, error: "" });
  const [currency, setCurrency] = useState("USD");
  const [picked, setPicked] = useState("");
  const group = groupForPeriod(period);
  useEffect(() => {
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      try {
        const picked = splitPointOfSale(pos, company);
        const { from } = periodRange(period);
        const { data, error } = await supabase.rpc("billing_totals", { p_company: picked.company || "", p_pv: picked.pv || "", p_kind: kind || "", p_from: from || null, p_group: group, p_q: query || "" });
        if (error) throw error;
        if (alive) setState({ rows: data || [], loading: false, error: "" });
      } catch (failure) {
        if (alive) setState({ rows: [], loading: false, error: failure.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, company, pos, kind, period, query, group]);
  const totals = useMemo(() => billingTotals(state.rows), [state.rows]);
  const currencies = ["USD", "ARS"].filter((cur) => totals[cur]);
  const shown = totals[currency] ? currency : currencies[0] || currency;
  const t = totals[shown];
  if (state.error) return <p className="form-notice">No se pudieron calcular los totales: {state.error}</p>;
  if (state.loading && !state.rows.length) return <div className="billing-totals is-loading" aria-busy="true"><div className="billing-kpi" /><div className="billing-kpi" /><div className="billing-kpi" /><div className="billing-kpi" /></div>;
  if (!t) return null;
  const max = Math.max(1, ...t.series.map((point) => Math.abs(point.neto)));
  const best = t.series.reduce((top, point) => (point.neto > (top?.neto ?? -Infinity) ? point : top), null);
  return (
    <div className="billing-summary">
      <div className="billing-summary-head">
        <strong>Totales del período</strong>
        {currencies.length > 1 && (
          <div className="segmented small" role="tablist" aria-label="Moneda">
            {currencies.map((cur) => <button key={cur} type="button" role="tab" aria-selected={shown === cur} className={shown === cur ? "selected" : ""} onClick={() => setCurrency(cur)}>{cur === "USD" ? "En dólares" : "En pesos"}</button>)}
          </div>
        )}
      </div>
      <div className="billing-totals">
        <div className="billing-kpi"><span>Facturado</span><strong>{money(t.facturado, shown)}</strong></div>
        <div className="billing-kpi"><span>Notas de crédito</span><strong className="billing-credit">{money(t.creditos, shown)}</strong></div>
        <div className="billing-kpi is-main"><span>Neto</span><strong>{money(t.neto, shown)}</strong></div>
        <div className="billing-kpi"><span>Comprobantes</span><strong>{t.cantidad.toLocaleString("es-AR")}</strong></div>
      </div>
      {t.series.length > 1 && (
        <div className="billing-chart" role="img" aria-label={`Neto facturado por ${group === "day" ? "día" : group === "week" ? "semana" : group === "month" ? "mes" : "año"}`}>
          {t.series.map((point) => {
            // 1/12 (Felipe): en el celular no hay mouse; al TOCAR una barra se ve su valor (y se marca).
            const active = picked ? point.periodo === picked : best && point.periodo === best.periodo;
            return (
              <button key={point.periodo} type="button" className={`billing-bar${active ? " is-active" : ""}`} title={`${periodLabel(point.periodo, group)}: ${money(point.neto, shown)}`} aria-label={`${periodLabel(point.periodo, group)}: ${money(point.neto, shown)}`} aria-pressed={point.periodo === picked} onClick={() => setPicked(point.periodo === picked ? "" : point.periodo)}>
                {active && <small className="billing-bar-value">{money(point.neto, shown)}</small>}
                <span className={point.neto < 0 ? "is-negative" : ""} style={{ height: `${Math.max(2, Math.round((Math.abs(point.neto) / max) * 100))}%` }} />
                <em>{periodLabel(point.periodo, group)}</em>
              </button>
            );
          })}
        </div>
      )}
      {picked && <p className="billing-picked small"><strong>{periodLabel(picked, group)}</strong> · Neto {money(t.series.find((p) => p.periodo === picked)?.neto || 0, shown)} <button type="button" className="link-button" onClick={() => setPicked("")}>Quitar</button></p>}
      {currencies.length > 1 && <p className="muted small">Pesos y dólares se suman por separado (cada comprobante en su moneda).</p>}
    </div>
  );
}

// Saldos por cliente (02/12): lo que nos deben y lo que tienen a favor, con el desglose de comprobantes y el CUIT.
// La cuenta es la de src/client-balances.mjs (las notas de crédito restan; pesos y dólares no se suman).
function Balances({ supabase }) {
  const today = arToday();
  const [state, setState] = useState({ rows: [], loading: true, error: "" });
  const [cuits, setCuits] = useState(null);
  const [company, setCompany] = useState("");
  const [aging, setAging] = useState("");
  const [text, setText] = useState("");
  const [order, setOrder] = useState("saldo");
  const [mode, setMode] = useState("deben");
  const [open, setOpen] = useState("");
  // 3/12: semáforo de CUIT (BCRA) como columna chica. Se lee la caché; consultar es a pedido (botón), de a 15.
  const [bcra, setBcra] = useState(() => new Map());
  const [bcraBusy, setBcraBusy] = useState("");
  useEffect(() => {
    let alive = true;
    loadSaldos(supabase)
      .then((rows) => { if (alive) setState({ rows, loading: false, error: "" }); })
      .catch((failure) => { if (alive) setState({ rows: [], loading: false, error: failure.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase]);
  const balances = useMemo(() => clientBalances(state.rows, { today }), [state.rows, today]);
  const [gestiones, setGestiones] = useState(() => new Map());
  useEffect(() => {
    let alive = true;
    (async () => { const result = await loadGestiones(supabase); if (alive && !result.missing) setGestiones(groupGestiones(result.rows)); })();
    return () => { alive = false; };
  }, [supabase]);
  const cobranza = useMemo(() => {
    const map = new Map();
    for (const client of balances.clients) {
      if (!client.owes) continue;
      const share = clientShare(client);
      if (share) map.set(client.key, cobranzaState(share, gestiones.get(gestionKey(client.company, client.clienteId)) || [], today));
    }
    return map;
  }, [balances, gestiones, today]);
  useEffect(() => {
    let alive = true;
    if (!balances.clients.length) return undefined;
    loadSaldoCuits(supabase, balances.clients).then((map) => { if (alive) setCuits(map); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase, balances]);
  useEffect(() => {
    let alive = true;
    const list = [...new Set([...(cuits?.values?.() || [])].filter(isCuit11))];
    if (!list.length || !supabase?.from) return undefined;
    (async () => {
      const map = new Map();
      for (let from = 0; from < list.length; from += 150) {
        try {
          const { data, error } = await supabase.from("bcra_deudores").select("cuit,estado,situacion_max,cheques_sin_pagar,consultado_at").in("cuit", list.slice(from, from + 150));
          if (error) return;
          for (const row of data || []) map.set(row.cuit, row);
        } catch { return; }
      }
      if (alive) setBcra(map);
    })();
    return () => { alive = false; };
  }, [supabase, cuits]);
  // Lo que cumple los filtros (sin mirar «nos deben / a favor»): de acá salen las tarjetas.
  const matching = useMemo(() => balances.clients.filter((client) => (!company || client.company === company) && balanceMatches(client, text, cuits?.get(client.key))), [balances, company, text, cuits]);
  const sums = useMemo(() => sumBalances(matching), [matching]);
  const filtered = useMemo(() => {
    const list = matching.filter((client) => (mode === "favor" ? client.hasFavor : client.owes && agingMatches(client.days, aging)));
    if (mode === "favor") return list.sort((a, b) => (b.favor.USD + b.favor.ARS / 1500) - (a.favor.USD + a.favor.ARS / 1500));
    return list.sort(order === "dias" ? (a, b) => b.days - a.days : (a, b) => balanceWeight(b) - balanceWeight(a));
  }, [matching, mode, aging, order]);
  const paged = usePaged(filtered, SIZE, `${company}|${aging}|${text}|${order}|${mode}`);
  return (
    <section className="panel">
      <p className="muted small">Lo que debe cada cliente según Contabilium: facturas, notas de débito y COT con saldo, <strong>menos</strong> sus notas de crédito sin usar. Pesos y dólares van separados. Tocá un cliente para ver qué comprobantes debe.</p>
      <SaldosCorteNote />
      <div className="metric-grid billing-totals balance-cards">
        <article className="metric-card"><span>Por cobrar en dólares</span><strong>{money(sums.debe.USD, "USD")}</strong><small>{plural(sums.enDolares, "cliente", "clientes")}</small></article>
        <article className="metric-card"><span>Por cobrar en pesos</span><strong>{money(sums.debe.ARS, "ARS")}</strong><small>{plural(sums.enPesos, "cliente", "clientes")}</small></article>
      </div>
      {state.loading || state.error ? null : <p className="small">{plural(sums.deben, "cliente nos debe", "clientes nos deben")}. Todo junto en dólares: <strong>≈ {money(sums.usdEq, "USD")}</strong> <span className="muted">(cada comprobante en pesos al dólar de ese comprobante, ya descontado lo que está a favor{sums.usdEqPartial ? "; falta el dólar de algún comprobante" : ""}).</span>{sums.conFavor ? <span className="muted balance-favor-note"> A favor de clientes: {[sums.favor.USD ? money(sums.favor.USD, "USD") : "", sums.favor.ARS ? money(sums.favor.ARS, "ARS") : ""].filter(Boolean).join(" · ")} ({plural(sums.conFavor, "cliente", "clientes")}).</span> : null}</p>}
      {sums.stale ? <p className="form-notice balance-stale-note">⚠ {plural(sums.stale, "saldo no se volvió a leer", "saldos no se volvieron a leer")} de Contabilium en los últimos {STALE_DAYS} días: pueden estar ya cobrados. Están marcados en el desglose.</p> : null}
      <div className="segmented small" role="tablist" aria-label="Qué ver">
        <button type="button" role="tab" aria-selected={mode === "deben"} className={mode === "deben" ? "selected" : ""} onClick={() => setMode("deben")}>Nos deben ({sums.deben})</button>
        <button type="button" role="tab" aria-selected={mode === "favor"} className={mode === "favor" ? "selected" : ""} onClick={() => setMode("favor")}>A favor ({sums.conFavor})</button>
      </div>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente o CUIT" aria-label="Buscar cliente o CUIT" /></label>
        <FilterSelects active={[company, mode === "deben" ? aging : "", mode === "deben" && order !== "saldo" ? order : ""].filter(Boolean).length}>
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        {mode === "deben" ? <select value={aging} onChange={(event) => setAging(event.target.value)} aria-label="Antigüedad">{AGING.map(([id, label]) => <option key={id || "todas"} value={id}>{label}</option>)}</select> : null}
        {mode === "deben" ? <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="saldo">Mayor saldo primero</option><option value="dias">Más viejo primero</option></select> : null}
        </FilterSelects>
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Leyendo saldos…</p> : filtered.length === 0 ? <p className="muted">Nada con esos filtros.</p> : (
        <BalanceList clients={paged.rows} cuits={cuits} bcra={bcra} mode={mode} open={open} onToggle={setOpen} companyLabel={companyLabel} renderMeta={(client) => (cobranza.get(client.key) ? <><NivelChip state={cobranza.get(client.key)} /><ReclamosResumen state={cobranza.get(client.key)} /></> : null)} />
      )}
      <Pager paged={paged} label="clientes" />
      {mode === "deben" && cuits ? (
        <p className="small bcra-batch">
          <button type="button" className="secondary" disabled={Boolean(bcraBusy) && bcraBusy !== "listo"} onClick={async () => {
            const pending = paged.rows.map((client) => cuits.get(client.key)).filter((cuit) => isCuit11(cuit) && !bcra.has(cuit)).slice(0, 15);
            if (!pending.length) { setBcraBusy("listo"); return; }
            setBcraBusy("consultando");
            try {
              const response = await adminFetch({ action: "bcra", op: "lote", cuits: pending });
              const body = await response.json().catch(() => ({}));
              const next = new Map(bcra);
              for (const row of body.rows || []) next.set(row.cuit, row);
              setBcra(next);
              setBcraBusy(response.ok ? (body.errors ? `${body.errors} sin respuesta del BCRA` : "listo") : body.error || "No se pudo consultar.");
            } catch (failure) { setBcraBusy(failure?.message || "No se pudo consultar."); }
          }}>{bcraBusy === "consultando" ? "Consultando BCRA…" : "Consultar BCRA de esta página"}</button>
          <span className="muted"> {bcraBusy && bcraBusy !== "consultando" ? (bcraBusy === "listo" ? "Listo." : bcraBusy) : "Semáforo de la Central de Deudores (lo que informan los bancos). Se guarda 7 días."}</span>
        </p>
      ) : null}
    </section>
  );
}
