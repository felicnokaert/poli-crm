// Facturación → Controles (05/12, Felipe, «agente contador»): un solo lugar para los controles de los comprobantes de
// Contabilium de los últimos 60 días: tipo de cambio (LP y dólares contra el BNA del día), importes que no cierran y
// punto de venta inesperado. Solo mira: lo corrige una persona en Contabilium. Las reglas de IVA son un borrador a
// validar con el contador. Lógica en src/control-comprobantes.mjs.
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { COMPANIES, companyLabel, money } from "./billing-view.mjs";
import { checkAmounts, checkPointsOfSale, copyControles } from "./control-comprobantes.mjs";
import { loadControlComprobantes } from "./control-tc-data.js";

const ControlTc = lazy(() => import("./ControlTc.jsx"));
const CierreMes = lazy(() => import("./CierreMes.jsx"));
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");

function useComprobantes(supabase) {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  useEffect(() => {
    let alive = true;
    loadControlComprobantes(supabase).then((data) => { if (alive) setState({ loading: false, error: "", data }); })
      .catch((failure) => { if (alive) setState({ loading: false, error: failure.message || "No se pudo leer.", data: null }); });
    return () => { alive = false; };
  }, [supabase]);
  return state;
}

export default function Controles({ supabase }) {
  const [view, setView] = useState("tc");
  const state = useComprobantes(supabase);
  const amounts = useMemo(() => (state.data ? checkAmounts(state.data.rows) : []), [state.data]);
  const pvs = useMemo(() => (state.data ? checkPointsOfSale(state.data.rows) : []), [state.data]);
  const graves = amounts.filter((row) => row.grave).length;
  const pvCount = pvs.reduce((sum, group) => sum + group.count, 0);
  const tabs = [
    ["tc", "Tipo de cambio"],
    ["importes", `Importes${state.data ? ` (${graves} graves)` : ""}`],
    ["pv", `Punto de venta${state.data ? ` (${pvCount})` : ""}`],
    ["cierre", "Cierre del mes"],
  ];
  return (
    <div className="content-stack controles">
      <p className="muted small">Controles del agente contador sobre la copia de Contabilium (60 días). Solo avisan: cada corrección la hace una persona en Contabilium. Las reglas de IVA son un borrador que tiene que validar el contador.</p>
      <div className="segmented small" role="tablist" aria-label="Controles">
        {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>{label}</button>)}
      </div>
      {view === "tc" ? <Suspense fallback={<p className="muted">Cargando…</p>}><ControlTc supabase={supabase} /></Suspense>
        : state.loading ? <p className="muted">Revisando los comprobantes…</p>
        : state.error ? <p className="form-notice">{state.error}</p>
        : view === "importes" ? <Importes rows={amounts} data={state.data} />
        : view === "cierre" ? <Suspense fallback={<p className="muted">Cargando…</p>}><CierreMes rows={state.data.rows} /></Suspense>
        : <PuntosDeVenta groups={pvs} data={state.data} />}
    </div>
  );
}

function CopyButton({ result, disabled = false }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(copyControles(result)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setCopied(false); }
  }
  return <button type="button" className="secondary" onClick={copy} disabled={disabled}>{copied ? "Copiado" : "Copiar para Contabilium"}</button>;
}

function Importes({ rows, data }) {
  const [company, setCompany] = useState("");
  const [onlyGrave, setOnlyGrave] = useState(true);
  const list = rows.filter((row) => (!company || row.company === company) && (!onlyGrave || row.grave));
  return (
    <section className="panel control-tc">
      <p className="muted small">Comprobantes del {shortDate(data.desde)} al {shortDate(data.hasta)} ({data.rows.length} revisados). <b>Graves</b>: neto mayor que el total, signo al revés, saldo mayor que el total, COT con IVA y factura A o B sin IVA. <b>Para confirmar</b>: factura al 10,5 %, nota de débito sin IVA, IVA que no da 21 % ni 10,5 % (percepciones o mezcla) y total en cero.</p>
      <div className="billing-filters">
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <label className="small"><input type="checkbox" checked={onlyGrave} onChange={(event) => setOnlyGrave(event.target.checked)} /> Solo los graves</label>
        <CopyButton result={{ amounts: list.filter((row) => row.grave), pvs: [] }} disabled={!list.some((row) => row.grave)} />
      </div>
      {list.length ? (
        <div className="table-scroll">
          <table className="billing-table">
            <thead><tr><th scope="col">Fecha</th><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col">Total</th><th scope="col">Qué pasa</th></tr></thead>
            <tbody>
              {list.map((row) => (
                <tr key={`${row.company}|${row.id}`}>
                  <td data-label="Fecha">{shortDate(row.fecha)}</td>
                  <td data-label="Comprobante"><strong>{row.tipo} {row.numero}</strong><br /><small className="muted">{companyLabel(row.company)}</small></td>
                  <td data-label="Cliente">{row.cliente || "—"}</td>
                  <td data-label="Total">{money(row.total, row.moneda)}</td>
                  <td data-label="Qué pasa">{row.checks.map((check) => (
                    <div key={check.id} className={check.grave ? "control-grave" : "control-revisar"}><b>{check.label}</b>{check.detail ? ` · ${check.detail}` : ""}<br /><small className="muted">{check.fix}</small></div>
                  ))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">{onlyGrave ? "Ningún comprobante con importes graves." : "Todo en orden."}</p>}
    </section>
  );
}

function PuntosDeVenta({ groups, data }) {
  return (
    <section className="panel control-tc">
      <p className="muted small">El punto de venta son los 4 primeros números del comprobante. Se marcan los que no figuran en la lista de su empresa. Si aparece pocas veces puede ser un error de carga; si aparece seguido, es un punto nuevo para sumar a la lista de la app.</p>
      {groups.length ? (
        <>
          <div className="billing-filters"><CopyButton result={{ amounts: [], pvs: groups }} /></div>
          <ul className="control-pv-list">
            {groups.map((group) => (
              <li key={`${group.company}|${group.pv}`} className={group.likely === "error" ? "control-grave" : "control-revisar"}>
                <strong>{group.pv} · {companyLabel(group.company)}</strong> · {group.count} comprobante{group.count === 1 ? "" : "s"} (último {shortDate(group.last)})
                <br /><small className="muted">{group.fix} Lista conocida: {group.known.join(", ") || "—"}.</small>
                <br /><small>{group.examples.map((ex) => `${ex.tipo} ${ex.numero} (${shortDate(ex.fecha)}${ex.cliente ? `, ${ex.cliente}` : ""})`).join(" · ")}</small>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="muted">Todos los comprobantes del {shortDate(data.desde)} al {shortDate(data.hasta)} salen de puntos de venta conocidos.</p>}
    </section>
  );
}
