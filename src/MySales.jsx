// Ventas → Mis ventas (5/12, testeo de Felipe: «a los comerciales Ventas les sale vacío»). Las ventas REALES de
// Contabilium del comercial, con la misma cuenta que Gerencia → Ventas → Por vendedor (dólares sin IVA, POLIOCHO 0003
// repartido por la ficha del cliente). Cada comercial ve SOLO lo suyo; administradores, Gerencia y Jefe de ventas eligen
// el comercial. Abajo, «Mi comisión» (solo la propia, si gerencia la habilitó). Solo lee.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { defaultPick, resolvePeriod, sellerDirectory } from "./gerencia-model.mjs";
import { RAZONES, assignmentsMap } from "./gerencia-vendedores.mjs";
import { goalLines, myIds, salesOf, sellerOptions } from "./my-sales.mjs";
import { loadSellerConfig, loadVendedoresBoard } from "./my-sales-data.js";
import { BreakdownList, ComplianceCell } from "./GerenciaParts.jsx";
import { loadSellerNames } from "./gerencia-data.js";
import MyCommission from "./MyCommission.jsx";

const PICKS = [["mes", 0, "Este mes"], ["mes", 1, "Mes anterior"], ["trimestre", 0, "Este trimestre"], ["anio", 0, "Este año"]];
const MINE = "__mios";
const CLIENTS_SHOWN = 40;

export default function MySales({ supabase = null, email = "", fullName = "", seeAll = false, today = arToday() }) {
  const [pick, setPick] = useState(0);
  const [who, setWho] = useState(MINE);
  const [text, setText] = useState("");
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [names, setNames] = useState({ names: {}, emails: {} });
  const [config, setConfig] = useState({ overrides: {}, meses: {} });
  const period = useMemo(() => { const [type, index] = PICKS[pick]; return resolvePeriod(defaultPick(type, today, index), today); }, [pick, today]);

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
        const data = await loadVendedoresBoard(supabase, period);
        if (alive) setState({ loading: false, error: "", data });
      } catch (failure) {
        if (alive) setState({ loading: false, error: failure?.message || String(failure), data: null });
      }
    })();
    return () => { alive = false; };
  }, [supabase, period?.from, period?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const directory = useMemo(() => sellerDirectory({ names: names.names, emails: names.emails, overrides: config.overrides }), [names, config.overrides]);
  const mine = useMemo(() => myIds(email, { ...names, fullName }), [email, names, fullName]);
  const options = useMemo(() => (seeAll ? sellerOptions(directory) : []), [seeAll, directory]);
  const picked = who === MINE ? null : options.find((option) => option.key === who) || null;
  const ids = picked ? picked.ids : mine;
  const sellerKey = picked ? picked.key : (directory.get([...mine][0] || "")?.key || String(email).toLowerCase());
  const summary = useMemo(() => (state.data ? salesOf(state.data.rows, { ids, directory, assignments: assignmentsMap(state.data.assignments?.rows || []) }) : null), [state.data, ids, directory]);
  const goals = useMemo(() => (summary ? goalLines(summary, config.meses, sellerKey, period) : []), [summary, config.meses, sellerKey, period]);
  const clients = useMemo(() => {
    const words = text.trim().toLowerCase();
    return (summary?.clients || []).filter((client) => !words || client.cliente.toLowerCase().includes(words));
  }, [summary, text]);

  if (!supabase) return <OfflineNotice what="Tus ventas de Contabilium" />;
  const notLinked = !picked && !mine.size;
  const companies = RAZONES.filter(([id]) => Math.abs(summary?.byCompany?.[id] || 0) >= 0.5);
  const title = picked ? `Ventas de ${picked.name}` : "Mis ventas";
  return (
    <div className="content-stack my-sales">
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Contabilium · dólares sin IVA · {period?.label}</span><h2>{title}</h2></div></div>
        <p className="muted small">Lo que facturaste en Contabilium (facturas y COT, menos notas de crédito), con la misma cuenta que usa Gerencia: cada factura en pesos al dólar de esa factura, sin impuesto interno, envíos, fletes ni intereses. Mercado Libre no cuenta. Lo que facturó POLIOCHO a un cliente tuyo se reparte según el vendedor cargado en la ficha del cliente.</p>
        <div className="billing-filters">
          <select value={pick} onChange={(event) => setPick(Number(event.target.value))} aria-label="Período">
            {PICKS.map(([, , label], index) => <option key={label} value={index}>{label}</option>)}
          </select>
          {seeAll ? (
            <select value={who} onChange={(event) => setWho(event.target.value)} aria-label="Comercial">
              <option value={MINE}>{mine.size ? "Las mías" : "Elegí un comercial"}</option>
              {options.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}
            </select>
          ) : null}
        </div>
        {notLinked ? <p className="form-notice">Tu cuenta todavía no está unida a un vendedor de Contabilium. Pedile a un administrador que cargue tu mail en Datos → Contabilium → Vendedores.{seeAll ? " Mientras tanto, elegí un comercial arriba." : ""}</p> : null}
        {notLinked ? null : state.error ? <p className="form-notice">No se pudieron leer las ventas: {state.error}</p> : state.loading || !summary ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
          <>
            <div className="gerencia-kpi-grid">
              <article className="gerencia-kpi"><span>Vendido</span><strong>{money(summary.usd, "USD")}</strong>{summary.atribuido >= 0.5 ? <div className="gerencia-kpi-sub"><small className="muted">incluye {money(summary.atribuido, "USD")} de clientes tuyos facturados por otro</small></div> : null}</article>
              <article className="gerencia-kpi"><span>Clientes que compraron</span><strong>{summary.clients.length}</strong><div className="gerencia-kpi-sub"><small className="muted">{summary.comprobantes} comprobantes</small></div></article>
              <article className="gerencia-kpi"><span>Cumplimiento del objetivo</span><ComplianceCell lines={goals} /></article>
            </div>
            {companies.length ? (
              <div className="ger-breakdowns">
                <BreakdownList title="Por razón social" map={Object.fromEntries(companies.map(([id, label]) => [label, summary.byCompany[id]]))} />
                <BreakdownList title="Por unidad" map={summary.byUnidad} />
                <BreakdownList title="Por familia" map={summary.byFamilia} />
              </div>
            ) : <p className="muted">Sin ventas en {period?.label?.toLowerCase() || "el período"}.</p>}
            {summary.clients.length ? (
              <>
                <div className="billing-filters">
                  <label className="search"><Search size={15} aria-hidden="true" /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" /></label>
                </div>
                <div className="table-scroll"><table className="sales-history-table gerencia-table">
                  <thead><tr><th scope="col">Cliente</th><th scope="col" className="num">Vendido</th><th scope="col" className="num">Comprobantes</th></tr></thead>
                  <tbody>
                    {clients.slice(0, CLIENTS_SHOWN).map((client) => (
                      <tr key={client.key}>
                        <td data-label="Cliente"><strong>{client.cliente}</strong>{client.atribuido ? <small className="muted"> · parte facturada por otro</small> : null}</td>
                        <td data-label="Vendido" className="num">{money(client.usd, "USD")}</td>
                        <td data-label="Comprobantes" className="num">{client.comprobantes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
                {clients.length > CLIENTS_SHOWN ? <p className="muted small">Se muestran los {CLIENTS_SHOWN} que más compraron de {clients.length}. Buscá por nombre para ver otro.</p> : null}
              </>
            ) : null}
          </>
        )}
      </section>
      {notLinked ? null : <MyCommission supabase={supabase} persona={sellerKey} name={picked?.name || ""} today={today} />}
    </div>
  );
}
