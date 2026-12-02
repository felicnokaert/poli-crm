// Facturación (28/11): comprobantes de Contabilium (facturas y notas de crédito juntas, 1/12) y saldos por cobrar, con filtros, orden y páginas.
// Solo lee la copia de Contabilium (contabilium_comprobantes): no emite ni cambia nada.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { isDraftComprobante, withoutDrafts } from "./contabilium-draft.mjs";
import { accessAllows, tabSubs } from "./team-access.mjs";
import { AGING, COMPANIES, KINDS, agingMatches, balancesByClient, companyLabel, currencyOf, billingTotals, groupForPeriod, kindFilter, kindPrefix, money, periodLabel, pointsOfSale, signed, splitPointOfSale, periodRange } from "./billing-view.mjs";

const SIZE = 25;
const PERIODS = [["30", "30 días"], ["60", "60 días"], ["90", "90 días"], ["365", "12 meses"], ["", "Todo"]];
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");

export default function Facturacion({ supabase = null, access = null }) {
  const subs = tabSubs("facturacion").filter((sub) => !access || accessAllows(access, "facturacion", sub));
  const [tab, setTab] = useState(subs[0] || "");
  if (!supabase) return <section className="panel"><p className="muted">Facturación necesita la conexión en línea.</p></section>;
  return (
    <div className="content-stack billing">
      {subs.length > 1 && (
        <div className="segmented" role="tablist" aria-label="Facturación">
          {subs.map((sub) => <button key={sub} type="button" role="tab" aria-selected={tab === sub} className={tab === sub ? "selected" : ""} onClick={() => setTab(sub)}>{sub}</button>)}
        </div>
      )}
      {tab === "Saldos" ? <Balances supabase={supabase} /> : <Vouchers key={tab} supabase={supabase} />}
    </div>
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
        let request = supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente,total,saldo,moneda:raw->>IDMoneda", { count: "exact" });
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
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={pos} onChange={(event) => setPos(event.target.value)} aria-label="Punto de venta"><option value="">Todos los puntos de venta</option>{pointsOfSale(company).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        {!fixedKind && <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
        <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="fecha">Más nuevos primero</option><option value="total">Mayor importe primero</option></select>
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

// Saldos por cobrar: facturas y notas de débito con saldo, agrupadas por cliente (las más viejas primero).
function Balances({ supabase }) {
  const [state, setState] = useState({ rows: [], loading: true, error: "" });
  const [company, setCompany] = useState("");
  const [aging, setAging] = useState("");
  const [text, setText] = useState("");
  const [order, setOrder] = useState("saldo");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const all = [];
        for (let from = 0; from < 10000; from += 1000) {
          const { data, error } = await withoutDrafts(supabase.from("contabilium_comprobantes").select("company,cliente_id,cliente,tipo,fecha,saldo,moneda:raw->>IDMoneda").gt("saldo", 0.5).or("tipo.like.FC%,tipo.like.ND%")).order("fecha").range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        if (alive) setState({ rows: all, loading: false, error: "" });
      } catch (failure) {
        if (alive) setState({ rows: [], loading: false, error: failure.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const groups = useMemo(() => balancesByClient(state.rows), [state.rows]);
  const filtered = useMemo(() => {
    const words = text.trim().toLowerCase();
    const list = groups.filter((group) => (!company || group.company === company) && agingMatches(group.days, aging) && (!words || group.cliente.toLowerCase().includes(words)));
    return list.sort(order === "dias" ? (a, b) => b.days - a.days : (a, b) => (b.currency === "USD" ? b.saldo * 1500 : b.saldo) - (a.currency === "USD" ? a.saldo * 1500 : a.saldo));
  }, [groups, company, aging, text, order]);
  const totals = useMemo(() => filtered.reduce((acc, group) => { acc[group.currency] = (acc[group.currency] || 0) + group.saldo; return acc; }, {}), [filtered]);
  const paged = usePaged(filtered, SIZE, `${company}|${aging}|${text}|${order}`);
  return (
    <section className="panel">
      <p className="muted small">Facturas y notas de débito con saldo pendiente según Contabilium, por cliente. Se actualiza con la copia diaria de Contabilium.</p>
      <div className="metric-grid billing-totals">
        <article className="metric-card"><span>Por cobrar en pesos</span><strong>{money(totals.ARS || 0, "ARS")}</strong><small>{filtered.filter((group) => group.currency === "ARS").length} clientes</small></article>
        <article className="metric-card"><span>Por cobrar en dólares</span><strong>{money(totals.USD || 0, "USD")}</strong><small>{filtered.filter((group) => group.currency === "USD").length} clientes</small></article>
      </div>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" /></label>
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={aging} onChange={(event) => setAging(event.target.value)} aria-label="Antigüedad">{AGING.map(([id, label]) => <option key={id || "todas"} value={id}>{label}</option>)}</select>
        <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="saldo">Mayor saldo primero</option><option value="dias">Más viejo primero</option></select>
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Leyendo saldos…</p> : filtered.length === 0 ? <p className="muted">Nada pendiente con esos filtros.</p> : (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col" className="num">Comprobantes</th><th scope="col" className="num">Más viejo</th><th scope="col" className="num">Saldo</th></tr></thead>
          <tbody>{paged.rows.map((group) => (
            <tr key={group.key}>
              <td data-label="Cliente"><strong>{group.cliente}</strong></td>
              <td data-label="Empresa" className="small">{companyLabel(group.company)}</td>
              <td data-label="Comprobantes" className="num">{group.count}</td>
              <td data-label="Más viejo" className={`num${group.days > 90 ? " billing-due" : ""}`}>{group.days} días</td>
              <td data-label="Saldo" className="num"><strong>{money(group.saldo, group.currency)}</strong></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <Pager paged={paged} label="clientes" />
    </section>
  );
}
