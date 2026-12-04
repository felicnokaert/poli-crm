// Gerencia → Administración (02/12 v2, Felipe: «no facturación ni cobros detallados»). Tres partes: Saldos (quién nos
// debe y saldos a favor, por antigüedad), Tesorería (cuentas y cajas de todas las empresas, con el reporte general) y
// MASTIN · Promo · SERCOB aparte. Saldos sale de Contabilium (copia diaria); cajas del esquema recibos de esta base (src/recibos-direct.mjs, solo lectura).
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { companyLabel, money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { AGING_BUCKETS, agingKpiValue, reporteGeneral, saldosResumen, tesoreria } from "./gerencia-model.mjs";
import { loadPoliochoCot, loadSaldos, loadSaldoCuits } from "./gerencia-data.js";
import { STALE_DAYS, plural } from "./client-balances.mjs";
import { BalanceList, SaldosCorteNote } from "./BalanceDetail.jsx";
import { useRecibos } from "./RecibosNativo.jsx";
import { Kpi, useLoad } from "./Gerencia.jsx";
import { saldoCuenta } from "./saldos-corte.mjs";

const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const TIPO = { banco: "Banco", efectivo: "Efectivo", caja: "Caja", billetera: "Billetera" };
const tipoLabel = (tipo) => TIPO[tipo] || (tipo ? String(tipo).replace(/_/g, " ") : "Caja");

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RecibosPending({ state }) {
  if (state.code === "sin_permiso") return <p className="muted">Tu usuario no tiene permiso para ver las cuentas y cajas de Recibos.</p>;
  return <p className="form-notice">No se pudo leer PoliRecibos: {state.error}</p>;
}

// ── Saldos ──────────────────────────────────────────────────────────────────────────────────────────────────────
const both = (amounts) => [amounts.USD ? money(amounts.USD, "USD") : "", amounts.ARS ? money(amounts.ARS) : ""].filter(Boolean).join(" · ") || "—";
export function GerenciaSaldos({ supabase = null, today = arToday() }) {
  const state = useLoad(supabase ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const cuits = useLoad(supabase && state.data ? () => loadSaldoCuits(supabase, [...state.data.deudores, ...state.data.aFavor]) : null, [supabase, state.data]);
  const [view, setView] = useState("deben");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState("");
  if (!supabase) return <OfflineNotice what="Los saldos de clientes" />;
  const s = state.data;
  const list = s ? (view === "deben" ? s.deudores : s.aFavor) : [];
  const shown = all ? list : list.slice(0, 15);
  return (
    <section className="panel gerencia-saldos">
      <div className="panel-head"><div><span className="eyebrow">Datos de Contabilium</span><h2>Saldos de clientes</h2></div></div>
      <SaldosCorteNote />
      {state.error ? <p className="form-notice">No se pudieron leer los saldos: {state.error}</p> : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
        <>
          <div className="gerencia-kpi-grid">
            <Kpi label="Nos deben (dólares)" value={money(s.deben.USD.total, "USD")} sub={<small className="muted">{plural(s.deben.USD.clientes, "cliente", "clientes")}</small>} />
            <Kpi label="Nos deben (pesos)" value={money(s.deben.ARS.total)} sub={<small className="muted">{plural(s.deben.ARS.clientes, "cliente", "clientes")}</small>} />
            {AGING_BUCKETS.map(([key, label]) => {
              const v = agingKpiValue(s.deben.USD[key], s.deben.ARS[key]);
              const fmt = (pair) => (pair[0] === "USD" ? money(pair[1], "USD") : money(pair[1]));
              return <Kpi key={key} label={label} tone={!v.has ? "" : key === "mas" ? "bad" : key === "b60" ? "warn" : ""} value={v.main ? fmt(v.main) : "—"} sub={v.sub ? <small className="muted">{fmt(v.sub)}</small> : <small className="muted">{v.has ? "" : "Nada en este tramo"}</small>} />;
            })}
            <Kpi label="A favor de clientes" value={both({ USD: s.favor.USD.total, ARS: s.favor.ARS.total })} sub={<small className="muted">{plural(s.clientesFavor, "cliente", "clientes")}</small>} />
          </div>
          <p className="small">{plural(s.clientesDeben, "cliente nos debe", "clientes nos deben")}. Todo junto en dólares: <strong>≈ {money(s.usdEq, "USD")}</strong> <span className="muted">(cada comprobante en pesos al dólar de ese comprobante, ya descontado lo que está a favor).</span></p>
          {s.stale ? <p className="form-notice balance-stale-note">⚠ {plural(s.stale, "saldo no se volvió a leer", "saldos no se volvieron a leer")} de Contabilium en los últimos {STALE_DAYS} días: pueden estar ya cobrados. Están marcados en el desglose de cada cliente.</p> : null}
          <div className="gerencia-split">
            <div className="table-scroll"><table className="sales-history-table gerencia-table">
              <thead><tr><th scope="col">Empresa</th><th scope="col" className="num">Clientes</th><th scope="col" className="num">Dólares</th><th scope="col" className="num">Pesos</th><th scope="col" className="num">De eso, sin factura (COT)</th></tr></thead>
              <tbody>{s.empresas.map((emp) => (
                <tr key={emp.company}><td data-label="Empresa"><strong>{companyLabel(emp.company)}</strong></td><td data-label="Clientes" className="num">{emp.clientes}</td><td data-label="Dólares" className="num">{emp.USD ? money(emp.USD, "USD") : "—"}</td><td data-label="Pesos" className="num">{emp.ARS ? money(emp.ARS) : "—"}</td><td data-label="De eso, COT" className="num">{both({ USD: emp.cotUSD, ARS: emp.cotARS })}</td></tr>
              ))}</tbody>
            </table></div>
          </div>
          <div className="segmented small gerencia-wrap" role="tablist" aria-label="Lista">
            <button type="button" role="tab" aria-selected={view === "deben"} className={view === "deben" ? "selected" : ""} onClick={() => setView("deben")}>Nos deben ({s.deudores.length})</button>
            <button type="button" role="tab" aria-selected={view === "favor"} className={view === "favor" ? "selected" : ""} onClick={() => setView("favor")}>A favor ({s.aFavor.length})</button>
          </div>
          {!list.length ? <p className="muted small">Nada para mostrar.</p> : <BalanceList clients={shown} cuits={cuits.data} mode={view} open={open} onToggle={setOpen} companyLabel={companyLabel} />}
          {list.length > 15 ? <button type="button" className="secondary" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${list.length}`}</button> : null}
          <p className="muted small">Nos deben = facturas, notas de débito y ventas sin factura (COT) con saldo, menos las notas de crédito sin usar (la factura que su nota de crédito anula no cuenta). A favor = lo que sobra de notas de crédito y pagos de más. Pesos y dólares no se suman. Tocá un cliente para ver sus comprobantes. La antigüedad cuenta desde la fecha del comprobante.</p>
        </>
      )}
    </section>
  );
}

// ── Tesorería ───────────────────────────────────────────────────────────────────────────────────────────────────
export function GerenciaTesoreria({ supabase = null, today = arToday() }) {
  const cajas = useRecibos("cajas", {}, true);
  const saldos = useLoad(supabase ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const t = useMemo(() => tesoreria(cajas.data?.cajas || []), [cajas.data]);
  const all = cajas.data?.cajas || [];
  const report = () => download(`reporte-gerencia-${today}.csv`, reporteGeneral({ cajas: all, saldos: saldos.data, today }));
  return (
    <section className="panel gerencia-tesoreria">
      <div className="panel-head">
        <div><span className="eyebrow">PoliRecibos · todas las empresas</span><h2>Tesorería</h2></div>
        <button type="button" className="primary" onClick={report} disabled={cajas.loading && saldos.loading}><Download size={16} aria-hidden="true" /> Descargar reporte general</button>
      </div>
      {cajas.loading && !cajas.data ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : cajas.error ? <RecibosPending state={cajas} /> : !t.empresas.length ? (
        <p className="muted">PoliRecibos todavía no tiene cuentas ni cajas cargadas. El reporte general igual baja los saldos de clientes.</p>
      ) : (
        <>
          <div className="gerencia-kpi-grid">
            <Kpi label="Total en pesos" value={money(t.total.ARS)} sub={<small className="muted">sin MASTIN ni SERCOB</small>} />
            {t.total.USD ? <Kpi label="Total en dólares" value={money(t.total.USD, "USD")} /> : null}
          </div>
          {t.empresas.map((emp) => (
            <div key={emp.empresa} className="gerencia-compare-block">
              <h3>{companyLabel(emp.empresa)} <span className="muted small">· {money(emp.total.ARS)}{emp.total.USD ? ` · ${money(emp.total.USD, "USD")}` : ""} · último movimiento {day(emp.ultimo)}</span></h3>
              <CajasTable cajas={emp.cajas} />
            </div>
          ))}
        </>
      )}
      <p className="muted small">El reporte general (CSV, se abre con Excel) trae todas las cuentas y cajas y los saldos de clientes por empresa.</p>
    </section>
  );
}

function CajasTable({ cajas = [] }) {
  return (
    <div className="table-scroll"><table className="sales-history-table gerencia-table">
      <thead><tr><th scope="col">Cuenta o caja</th><th scope="col">Tipo</th><th scope="col" className="num">Saldo</th><th scope="col" className="num">Último movimiento</th></tr></thead>
      <tbody>{cajas.map((caja) => (
        <tr key={caja.id}>
          <td data-label="Cuenta o caja"><strong>{caja.nombre}</strong></td>
          <td data-label="Tipo" className="small">{tipoLabel(caja.tipo)}</td>
          <td data-label="Saldo" className={`num${Number(caja.saldo) < 0 ? " gerencia-down" : ""}`}>{money(caja.saldo, caja.moneda === "USD" ? "USD" : "ARS")}</td>
          <td data-label="Último movimiento" className="num">{day(caja.ultimo_movimiento)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

// ── MASTIN · Cuenta promo · SERCOB ──────────────────────────────────────────────────────────────────────────────
export function GerenciaTerceros({ supabase = null, today = arToday() }) {
  const monthFrom = `${today.slice(0, 7)}-01`;
  const cajas = useRecibos("cajas", {}, true);
  const resumen = useRecibos("resumen", { desde: monthFrom, hasta: today }, true);
  const promo = useLoad(supabase ? () => loadPoliochoCot(supabase, monthFrom) : null, [supabase, monthFrom]);
  const saldos = useLoad(supabase ? () => loadSaldos(supabase) : null, [supabase]);
  const t = useMemo(() => tesoreria(cajas.data?.cajas || []), [cajas.data]);
  const sercobRow = (resumen.data?.empresas || []).find((row) => String(row.empresa).toUpperCase() === "SERCOB");
  const mastinRow = (resumen.data?.empresas || []).find((row) => String(row.empresa).toUpperCase() === "MASTIN");
  const cotPendientes = useMemo(() => (saldos.data || []).filter((row) => /^COT/i.test(row.tipo || "") && saldoCuenta(row) > 0.5 && Math.sign(Number(row.total) || 1) === 1), [saldos.data]);
  const cotSaldo = cotPendientes.reduce((sum, row) => sum + (Number(row.saldo) || 0), 0);
  const cotViejas = cotPendientes.filter((row) => row.fecha && row.fecha < new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10)).length;
  return (
    <div className="content-stack">
      <section className="panel gerencia-tercero">
        <div className="panel-head"><div><span className="eyebrow">Fabricante del poliuretano a granel</span><h2>MASTIN</h2></div></div>
        {cajas.loading && !cajas.data ? <p className="muted">Cargando…</p> : cajas.error ? <RecibosPending state={cajas} /> : (
          <>
            <div className="gerencia-kpi-grid">
              <Kpi label="Plata en cuentas de MASTIN (todas juntas)" value={money(t.mastin.total.ARS)} sub={<small className="muted">{t.mastin.cajas.length} cuentas{t.mastin.total.USD ? ` · ${money(t.mastin.total.USD, "USD")}` : ""} · último {day(t.mastin.ultimo)}</small>} />
              <Kpi label="Cobrado para MASTIN este mes" loading={resumen.loading && !resumen.data} value={mastinRow ? money(mastinRow.cobrado?.ars) : "—"} sub={mastinRow ? <small className="muted">{mastinRow.cobrado?.cantidad || 0} cobros{mastinRow.pendientes?.cantidad ? ` · ${mastinRow.pendientes.cantidad} sin confirmar` : ""}</small> : <small className="muted">sin cobros este mes</small>} />
              <Kpi label="Cuánto se le debe pagar" tone="muted" value="A definir" sub={<small className="muted">Falta que Felipe explique el cálculo</small>} />
            </div>
            {t.mastin.cajas.length ? <CajasTable cajas={t.mastin.cajas} /> : <p className="muted small">Todavía no hay cuentas de MASTIN cargadas en PoliRecibos.</p>}
          </>
        )}
      </section>
      <section className="panel gerencia-tercero">
        <div className="panel-head"><div><span className="eyebrow">Ventas POLIOCHO sin factura, para pagarle a MASTIN</span><h2>Cuenta promo</h2></div></div>
        <div className="gerencia-kpi-grid">
          <Kpi label="Ventas POLIOCHO sin factura (COT) este mes" loading={promo.loading} value={promo.data ? money(promo.data.total) : "—"} sub={promo.data ? <small className="muted">{promo.data.cantidad} comprobantes · {money(promo.data.saldo)} sin cobrar</small> : null} />
          <Kpi label="Plata en la cuenta promo" value={t.promo.cajas.length ? money(t.promo.total.ARS) : "Sin cuenta"} tone={t.promo.cajas.length ? "" : "muted"} sub={<small className="muted">{t.promo.cajas.length ? `último movimiento ${day(t.promo.ultimo)}` : "No hay una caja «promo» en PoliRecibos"}</small>} />
        </div>
        <p className="muted small">A definir con Felipe: qué entra exactamente en la cuenta promo y cuánto de eso va a MASTIN.</p>
      </section>
      <section className="panel gerencia-tercero">
        <div className="panel-head"><div><span className="eyebrow">Cobranza de las ventas sin factura (COT)</span><h2>SERCOB</h2></div></div>
        <div className="gerencia-kpi-grid">
          <Kpi label="Cobrado por SERCOB este mes" loading={resumen.loading && !resumen.data} value={sercobRow ? money(sercobRow.cobrado?.ars) : resumen.error ? "—" : "$ 0"} sub={sercobRow?.pendientes?.cantidad ? <small className="muted">{sercobRow.pendientes.cantidad} sin confirmar · {money(sercobRow.pendientes.ars)}</small> : null} />
          <Kpi label="COT sin cobrar (todas las empresas)" loading={saldos.loading} tone={cotViejas ? "warn" : ""} value={money(cotSaldo)} sub={<small className="muted">{cotPendientes.length} comprobantes · {cotViejas} con más de 30 días</small>} />
          <Kpi label="Plata en cuentas de SERCOB" value={t.sercob.cajas.length ? money(t.sercob.total.ARS) : "Sin cuenta"} tone={t.sercob.cajas.length ? "" : "muted"} sub={<small className="muted">{t.sercob.cajas.length ? `último movimiento ${day(t.sercob.ultimo)}` : "No hay cuentas de SERCOB en PoliRecibos"}</small>} />
        </div>
        <p className="muted small">Falta para saber si SERCOB pagó TODO al día: que PoliRecibos comparta el estado «SERCOB imputó / no imputó» de cada cobro (hoy no sale por su API).</p>
      </section>
    </div>
  );
}
