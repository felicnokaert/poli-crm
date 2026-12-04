// Facturación → Control de tipo de cambio (04/12, Felipe, «agente contador»). Comprobantes en dólares y Líquido Producto
// (LP) de los últimos 60 días cuyo TC no coincide con el dólar BNA billete vendedor de su día (o del día hábil anterior)
// o con el de la factura que citan. Solo mira: el texto «Copiar para Contabilium» es para que administración corrija allá.
import { useEffect, useMemo, useState } from "react";
import { COMPANIES, companyLabel, money } from "./billing-view.mjs";
import { checkExchangeRates, copyForContabilium } from "./control-tc.mjs";
import { loadControlTc } from "./control-tc-data.js";

const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");
const tc = (value) => Number(value || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pesos = (value) => `${value < 0 ? "−" : ""}$ ${Math.abs(Math.round(value || 0)).toLocaleString("es-AR")}`;

export default function ControlTc({ supabase }) {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [company, setCompany] = useState("");
  const [kind, setKind] = useState("");
  const [showSameDay, setShowSameDay] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    loadControlTc(supabase).then((data) => { if (alive) setState({ loading: false, error: "", data }); })
      .catch((failure) => { if (alive) setState({ loading: false, error: failure.message || "No se pudo leer.", data: null }); });
    return () => { alive = false; };
  }, [supabase]);
  const result = useMemo(() => (state.data ? checkExchangeRates(state.data.rows, { rates: state.data.rates, related: state.data.related }) : null), [state.data]);
  const list = useMemo(() => {
    if (!result) return [];
    const base = showSameDay ? [...result.flagged, ...result.sameDay] : result.flagged;
    return base.filter((row) => (!company || row.company === company) && (!kind || (kind === "LP" ? row.lp : String(row.tipo || "").startsWith(kind))));
  }, [result, company, kind, showSameDay]);
  const kinds = useMemo(() => [...new Set((result ? [...result.flagged, ...result.sameDay] : []).map((row) => (row.lp ? "LP" : String(row.tipo || "").slice(0, 2))))].sort(), [result]);
  if (state.loading) return <p className="muted">Revisando el tipo de cambio de los comprobantes…</p>;
  if (state.error) return <p className="form-notice">{state.error}</p>;
  const { data } = state;
  const impact = list.reduce((sum, row) => sum + row.impactArs, 0);
  async function copy() {
    try { await navigator.clipboard.writeText(copyForContabilium(list, companyLabel)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setCopied(false); }
  }
  return (
    <section className="panel control-tc">
      <p className="muted small">
        Comprobantes en dólares y Líquido Producto (LP) del {shortDate(data.desde)} al {shortDate(data.hasta)} cuyo tipo de cambio no coincide con el dólar BNA billete vendedor de su día (se acepta también el del día hábil anterior) o, si citan una factura, con el TC de esa factura. Tolerancia: más de $1 y más del 0,1 %. Solo mira: se corrige en Contabilium.
      </p>
      {data.ratesError ? <p className="form-notice">No se pudo leer el dólar de cada día ({data.ratesError}): solo se controla contra la factura citada.</p> : null}
      <div className="metric-grid billing-totals balance-cards">
        <article className="metric-card"><span>Revisados</span><strong>{result.checked}</strong><small>{result.lp ? `${result.lp} LP` : "ningún LP en la copia"}</small></article>
        <article className="metric-card"><span>Para revisar</span><strong>{result.flagged.length}</strong><small>{result.summary.lpFlagged ? `${result.summary.lpFlagged} LP` : "TC distinto"}</small></article>
        <article className="metric-card"><span>Diferencia en pesos</span><strong>{pesos(result.summary.impactArs)}</strong><small>negativo = se facturó de menos</small></article>
        <article className="metric-card"><span>Sin dólar del día</span><strong>{result.withoutReference}</strong><small>no se controlan</small></article>
      </div>
      <div className="billing-filters">
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{kinds.map((value) => <option key={value} value={value}>{value === "LP" ? "Líquido producto (LP)" : value}</option>)}</select>
        <label className="small"><input type="checkbox" checked={showSameDay} onChange={(event) => setShowSameDay(event.target.checked)} /> Sumar los del día con el mismo TC ({result.sameDay.length})</label>
        <button type="button" className="secondary" onClick={copy} disabled={!list.length}>{copied ? "Copiado" : "Copiar para Contabilium"}</button>
      </div>
      {list.length ? (
        <>
          <p className="muted small">{list.length} comprobante{list.length === 1 ? "" : "s"} · diferencia {pesos(impact)}</p>
          <div className="table-scroll">
            <table className="billing-table">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col">Total</th><th scope="col">TC usado</th><th scope="col">TC correcto</th><th scope="col">Diferencia en pesos</th></tr></thead>
              <tbody>
                {list.map((row) => (
                  <tr key={`${row.company}|${row.id}`}>
                    <td data-label="Fecha">{shortDate(row.fecha)}</td>
                    <td data-label="Comprobante"><strong>{row.tipo} {row.numero}</strong><br /><small className="muted">{companyLabel(row.company)}</small></td>
                    <td data-label="Cliente">{row.cliente || "—"}</td>
                    <td data-label="Total">{money(row.total, row.moneda)}</td>
                    <td data-label="TC usado">{tc(row.used)}</td>
                    <td data-label="TC correcto">{tc(row.expected)}<br /><small className="muted">{row.reference}</small>{row.note ? <><br /><small className="muted">{row.note}</small></> : null}</td>
                    <td data-label="Diferencia en pesos">{pesos(row.impactArs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : <p className="muted">Todo en orden: ningún comprobante con el tipo de cambio distinto.</p>}
    </section>
  );
}
