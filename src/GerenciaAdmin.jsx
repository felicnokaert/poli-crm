// Gerencia → Administración (02/12 v2, Felipe: «no facturación ni cobros detallados»). Tres partes: Saldos (quién nos
// debe y saldos a favor, por antigüedad), Tesorería (cuentas y cajas de todas las empresas, con el reporte general) y
// MAS TIN (con la cuenta promo adentro) y SERCOB aparte. Saldos sale de Contabilium (copia diaria); cajas del esquema recibos de esta base (src/recibos-direct.mjs, solo lectura).
import { Pager, usePaged } from "./Pager.jsx";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { companyLabel, money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { AGING_BUCKETS, reporteGeneral, saldosResumen, sellerDirectory, tesoreria } from "./gerencia-model.mjs";
import { loadClientSellers, loadDebtUnits, loadPoliochoCot, loadSaldos, loadSaldoCuits, loadSellerNames } from "./gerencia-data.js";
import { loadSellerConfig } from "./my-sales-data.js";
import { filterDebtors } from "./debt-filters.mjs";
import { sellerName, withOwners } from "./seller-balances.mjs";
import { assignmentsMap } from "./gerencia-vendedores.mjs";
import { loadTesoreriaExtras } from "./gerencia-data.js";
import { AGING_SERCOB, tesoreriaHoy } from "./tesoreria.mjs";
import { TesoreriaInversiones } from "./TesoreriaInversiones.jsx";
import { TesoreriaInformes } from "./TesoreriaInformes.jsx";
import { CajaProyeccion } from "./CajaProyeccion.jsx";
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
  return <p className="form-notice">No se pudo leer Cobros: {state.error}</p>;
}

// ── Saldos ──────────────────────────────────────────────────────────────────────────────────────────────────────
// 04/12 (Felipe: «todo en dólares; el dinero a favor del cliente no interesa en gerencia»): lo que nos deben en DÓLARES
// (cada comprobante en pesos al dólar de ese comprobante), por antigüedad y por empresa. Sin «a favor» ni pesos.
export function GerenciaSaldos({ supabase = null, today = arToday() }) {
  const state = useLoad(supabase ? async () => saldosResumen(await loadSaldos(supabase), today) : null, [supabase, today]);
  const cuits = useLoad(supabase && state.data ? () => loadSaldoCuits(supabase, state.data.deudores) : null, [supabase, state.data]);
  // 7/12 (Felipe): filtros por razón social, unidad y vendedor. De quién es cada deuda: la misma regla que Ventas →
  // Deudores y el aviso quincenal (vendedor del comprobante o el de la ficha del cliente). Unidad: marca del catálogo.
  const owners = useLoad(supabase && state.data ? () => Promise.all([loadSellerNames(supabase), loadSellerConfig(supabase), loadClientSellers(supabase)]) : null, [supabase, state.data]);
  const units = useLoad(supabase && state.data ? () => loadDebtUnits(supabase, state.data.deudores) : null, [supabase, state.data]);
  const [filters, setFilters] = useState({ company: "", unidad: "", seller: "" });
  const [open, setOpen] = useState("");
  const names = owners.data?.[0]?.names || {};
  const view = useMemo(() => {
    if (!state.data) return null;
    let clients = state.data.deudores;
    if (owners.data) {
      const [info, conf, assigned] = owners.data;
      const directory = sellerDirectory({ names: info.names, emails: info.emails, overrides: conf.overrides || {} });
      clients = withOwners(clients, { directory, assignments: assignmentsMap(assigned.rows || []), cuits: cuits.data || new Map() });
    }
    return filterDebtors(clients, filters, units.data || null);
  }, [state.data, owners.data, units.data, cuits.data, filters]);
  const paged = usePaged(view ? view.list : [], 15, `${filters.company}|${filters.unidad}|${filters.seller}`);
  if (!supabase) return <OfflineNotice what="Los saldos de clientes" />;
  const s = state.data;
  const filtering = Boolean(filters.company || filters.unidad || filters.seller);
  const list = view ? view.list : [];
  const t = view?.totals;
  const set = (key) => (event) => { setFilters((current) => ({ ...current, [key]: event.target.value })); setOpen(""); };
  const empresas = filtering ? Object.values(list.reduce((acc, client) => { const row = acc[client.company] || { company: client.company, clientes: 0, usd: 0 }; row.clientes += 1; row.usd += client.debeUsd; acc[client.company] = row; return acc; }, {})).sort((a, b) => b.usd - a.usd) : (s?.empresas || []).filter((emp) => emp.clientes);
  return (
    <section className="panel gerencia-saldos">
      <div className="panel-head"><div><span className="eyebrow">Datos de Contabilium · en dólares</span><h2>Nos deben</h2></div></div>
      <SaldosCorteNote />
      {state.error ? <p className="form-notice">No se pudieron leer los saldos: {state.error}</p> : state.loading || !view ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
        <>
          <div className="gerencia-filters ger-debt-filters" role="group" aria-label="Filtrar lo que nos deben">
            <label className="small">Razón social <select value={filters.company} onChange={set("company")}><option value="">Todas</option>{view.options.companies.map((id) => <option key={id} value={id}>{companyLabel(id)}</option>)}</select></label>
            <label className="small">Unidad <select value={filters.unidad} onChange={set("unidad")} disabled={units.loading && !units.data}><option value="">{units.loading && !units.data ? "Cargando…" : "Todas"}</option>{view.options.unidades.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
            <label className="small">Vendedor <select value={filters.seller} onChange={set("seller")} disabled={owners.loading && !owners.data}><option value="">{owners.loading && !owners.data ? "Cargando…" : "Todos"}</option>{view.options.sellers.map((id) => <option key={id} value={id}>{sellerName(id, names)}</option>)}</select></label>
            {filtering ? <button type="button" className="secondary" onClick={() => { setFilters({ company: "", unidad: "", seller: "" }); setOpen(""); }}>Ver todo</button> : null}
          </div>
          <div className="gerencia-kpi-grid">
            <Kpi label={filtering ? "Nos deben (lo filtrado)" : "Nos deben"} value={money(filtering ? t.usd : s.debenUsd.total, "USD")} sub={<small className="muted">{plural(filtering ? t.clientes : s.clientesDeben, "cliente", "clientes")}</small>} />
            {AGING_BUCKETS.map(([key, label]) => {
              const value = filtering ? t[key] : s.debenUsd[key];
              return <Kpi key={key} label={label} tone={!value ? "" : key === "mas" ? "bad" : key === "b60" ? "warn" : ""} value={value ? money(value, "USD") : "—"} sub={value ? null : <small className="muted">Nada en este tramo</small>} />;
            })}
          </div>
          {(filtering ? t.partial : s.debenUsd.partial) ? <p className="muted small">Algún comprobante en pesos no trae su tipo de cambio: no entra en los dólares.</p> : null}
          {s.stale ? <p className="form-notice balance-stale-note">⚠ {plural(s.stale, "saldo no se volvió a leer", "saldos no se volvieron a leer")} de Contabilium en los últimos {STALE_DAYS} días: pueden estar ya cobrados. Están marcados en el desglose de cada cliente.</p> : null}
          {empresas.length ? (
            <div className="table-scroll"><table className="sales-history-table gerencia-table">
              <thead><tr><th scope="col">Empresa</th><th scope="col" className="num">Clientes</th><th scope="col" className="num">Nos deben</th></tr></thead>
              <tbody>{empresas.map((emp) => (
                <tr key={emp.company}><td data-label="Empresa"><strong>{companyLabel(emp.company)}</strong></td><td data-label="Clientes" className="num">{emp.clientes}</td><td data-label="Nos deben" className="num">{money(emp.usd, "USD")}</td></tr>
              ))}</tbody>
            </table></div>
          ) : null}
          <h3 className="gerencia-subtitle">Quién nos debe</h3>
          {!list.length ? <p className="muted small">{filtering ? "Nadie nos debe con esos filtros." : "Nadie nos debe."}</p> : <BalanceList clients={paged.rows} cuits={cuits.data} mode="deben" open={open} onToggle={setOpen} companyLabel={companyLabel} usd />}
          <Pager paged={paged} label="clientes" />
          <p className="muted small">Nos deben = facturas, notas de débito y COT con saldo, menos sus notas de crédito. Cada comprobante en pesos va al dólar de ese comprobante. Tocá un cliente para ver sus comprobantes. La antigüedad cuenta desde la fecha del comprobante.{filtering ? " Vendedor: el del comprobante o, si lo facturó quien no es comercial, el de la ficha del cliente. Unidad: la marca de los productos de cada comprobante; si una factura trae productos de varias unidades, a cada una le toca su parte." : ""}</p>
        </>
      )}
    </section>
  );
}

// ── Tesorería ───────────────────────────────────────────────────────────────────────────────────────────────────
// 05/12 (Felipe): primero la plata disponible hoy por moneda, después cada caja con su moneda (empresas, Mostrador MdP,
// bancos, MAS TIN con la cuenta promo adentro, y SERCOB) con sus últimos movimientos y lo pendiente, y al final «Para revisar hoy».
// Pesos y dólares nunca se suman; «todo en dólares» es un total aparte al dólar BNA. Lógica en src/tesoreria.mjs.
const montoMoneda = (value, moneda) => money(value, moneda === "USD" ? "USD" : "ARS");

function TotalesGrupo({ total }) {
  const parts = [];
  if (total.ARS) parts.push(money(total.ARS));
  if (total.USD) parts.push(money(total.USD, "USD"));
  return parts.length ? <span className="muted small"> · {parts.join(" · ")}</span> : null;
}

// 05/12 (Felipe: «la promo puede estar en MAS TIN»): la cuenta promo es una línea DENTRO de MAS TIN. Se ve el saldo de un
// vistazo y, al tocar, las COT de POLIOCHO del mes y lo que falta definir. Pesos y dólares por separado.
function PromoDentro({ promo }) {
  if (!promo) return null;
  const cot = promo.cot;
  const saldo = promo.creada ? [money(promo.total.ARS), promo.total.USD ? money(promo.total.USD, "USD") : ""].filter(Boolean).join(" · ") : "todavía no está creada";
  return (
    <details className="tes-promo">
      <summary><span>De esto, <strong>cuenta promo</strong> (COT de POLIOCHO para MAS TIN)</span><span className="num">{saldo}</span></summary>
      <ul className="tes-pend">
        {cot ? <li>COT de POLIOCHO este mes: {cot.cantidad} · {money(cot.total)} · cobradas {money(cot.cobradas)}{cot.sinCobrar > 0.5 ? ` · sin cobrar ${money(cot.sinCobrar)}` : ""}</li> : <li>No se pudieron leer las COT de POLIOCHO del mes.</li>}
        <li>Cuánto de la promo se le pasa a MAS TIN: a definir con Felipe.</li>
        <li>No suma en «Disponible hoy»: es plata para MAS TIN.</li>
      </ul>
    </details>
  );
}

// 07/12 (Felipe): SERCOB y MAS TIN son cuentas de terceros, no cajas. SERCOB: cobrado (bruto) − comisión = neto que tiene
// que traer; lo que ya trajo entró a una caja; la diferencia es lo que nos debe, por antigüedad.
function TerceroCuenta({ tercero }) {
  const c = tercero.cuenta;
  if (tercero.id === "sercob") {
    if (!c) return <p className="muted small">No se pudieron leer los cobros de SERCOB.</p>;
    return (
      <>
        <dl className="tes-tercero-cuenta">
          <div><dt>Cobrado por SERCOB</dt><dd>{money(c.bruto)}</dd></div>
          <div><dt>Comisión{c.pctHoy != null ? ` (${String(c.pctHoy).replace(".", ",")} % hoy)` : ""}</dt><dd>− {money(c.comision)}</dd></div>
          <div><dt>Neto que tiene que traer</dt><dd>{money(c.neto)}</dd></div>
          <div><dt>Efectivo que ya trajo</dt><dd>− {money(c.recibido)}</dd></div>
          <div className="is-total"><dt>SERCOB nos debe</dt><dd>{money(c.nosDebe)}</dd></div>
        </dl>
        {c.nosDebe > 0.5 ? (
          <p className="tes-aging small">{AGING_SERCOB.filter(([key]) => c.aging[key] > 0.5).map(([key, label]) => <span key={key} className={key === "mas" || key === "d90" ? "is-warn" : ""}>{label}: <strong>{money(c.aging[key])}</strong></span>)}</p>
        ) : null}
        <ul className="tes-pend">
          {c.esperando ? <li>Esperan que confirme la imputación: {c.esperando} · {money(c.esperandoMonto)}</li> : null}
          {c.noImputado ? <li>Avisó que no imputó: {c.noImputado} · {money(c.noImputadoMonto)}</li> : null}
          {c.sinComision && c.cobros ? <li>Falta cargar la comisión de SERCOB (Cobros → MASTIN y SERCOB): el neto sale sin descontarla.</li> : null}
          {!c.esperando && !c.noImputado && !(c.sinComision && c.cobros) ? <li>Imputaciones al día.</li> : null}
        </ul>
      </>
    );
  }
  const base = !c ? <p className="muted small">No se pudieron leer los cobros de MAS TIN.</p>
    : c.sinMigracion ? <ul className="tes-pend"><li>Todavía no se guarda qué cobros ya se liquidaron.</li></ul>
    : (
      <dl className="tes-tercero-cuenta">
        <div><dt>Entró a cuentas de MAS TIN</dt><dd>{money(c.cobrado)}</dd></div>
        <div><dt>Ya liquidado</dt><dd>− {money(c.liquidado)}</dd></div>
        <div className="is-total"><dt>Falta liquidarle</dt><dd>{money(c.sinLiquidarMonto)}{c.sinLiquidar ? <small className="muted"> · {c.sinLiquidar} cobros</small> : null}</dd></div>
      </dl>
    );
  return <>{base}<PromoDentro promo={tercero.promo} /></>;
}

function CajaFila({ caja, abierta, onToggle }) {
  const tieneMovs = caja.ultimos.length > 0;
  return (
    <>
      <tr className={caja.falta ? "tes-falta" : ""}>
        <td data-label="Caja"><span className="tes-caja-nombre"><strong>{caja.nombre}</strong>{caja.promo ? <span className="muted small"> · promo, dentro de MAS TIN</span> : null}{caja.falta ? <span className="muted small"> · todavía no está creada</span> : null}</span></td>
        <td data-label="Moneda"><span className={`tes-moneda is-${caja.moneda === "USD" ? "usd" : "ars"}`}>{caja.moneda === "USD" ? "Dólares" : "Pesos"}</span></td>
        <td data-label="Saldo" className={`num${Number(caja.saldo) < 0 ? " gerencia-down" : ""}`}>{caja.falta ? "—" : montoMoneda(caja.saldo, caja.moneda)}</td>
        <td data-label="Último movimiento" className="num">
          {tieneMovs ? <button type="button" className="link-button" aria-expanded={abierta} onClick={onToggle}>{day(caja.ultimo_movimiento || caja.ultimos[0]?.fecha)} {abierta ? "▴" : "▾"}</button> : day(caja.ultimo_movimiento)}
        </td>
      </tr>
      {abierta && tieneMovs ? (
        <tr className="tes-movs"><td colSpan={4}>
          <ul>{caja.ultimos.map((mov, index) => (
            <li key={index}><span>{day(mov.fecha)}</span><span className="tes-movs-txt">{[mov.concepto, mov.detalle].filter(Boolean).join(" · ") || "Movimiento"}</span><span className={`num${mov.importe < 0 ? " gerencia-down" : ""}`}>{montoMoneda(mov.importe, caja.moneda)}</span></li>
          ))}</ul>
        </td></tr>
      ) : null}
    </>
  );
}

// 11/12 (molde del Histórico MAS TIN, Felipe 10/12: «optimizar no es sacar»): arriba lo de hoy (disponible y para revisar)
// y abajo una pestaña por tema; no se escondió nada.
const TES_SECCIONES = [["cajas", "Cajas y bancos"], ["proyeccion", "Proyección 13 semanas"], ["plata", "Qué hacer con la plata"], ["informes", "Informes de los lunes"], ["terceros", "MAS TIN y SERCOB"]];

export function GerenciaTesoreria({ supabase = null, today = arToday(), onOpenCobros = null, inversionesFetcher = undefined, proyeccionFetcher = undefined, informesFetcher = undefined }) {
  const cajas = useRecibos("cajas", {}, Boolean(supabase), supabase || undefined);
  const extras = useLoad(supabase ? () => loadTesoreriaExtras(supabase, today) : null, [supabase, today]);
  const [enDolares, setEnDolares] = useState(false);
  const [abierta, setAbierta] = useState("");
  const [bajando, setBajando] = useState(false);
  const [seccion, setSeccion] = useState("cajas");
  const t = useMemo(() => tesoreriaHoy({ cajas: cajas.data?.cajas || [], ...(extras.data || {}), today }), [cajas.data, extras.data, today]);
  if (!supabase) return <OfflineNotice what="La tesorería" />;
  const all = cajas.data?.cajas || [];
  const ir = (tab) => (typeof onOpenCobros === "function" ? () => onOpenCobros(tab) : null);
  const report = async () => {
    setBajando(true);
    try {
      let saldos = null;
      try { saldos = saldosResumen(await loadSaldos(supabase), today); } catch { /* el reporte sale igual con las cajas */ }
      download(`reporte-gerencia-${today}.csv`, reporteGeneral({ cajas: all, saldos, today }));
    } finally { setBajando(false); }
  };
  const d = t.disponible;
  const grupos = t.grupos.filter((g) => g.cajas.length || g.id === "bancos" || g.pendiente);
  return (
    <section className="panel gerencia-tesoreria tes">
      <div className="panel-head">
        <div><span className="eyebrow">Todas las empresas</span><h2>Tesorería</h2></div>
        <button type="button" className="secondary" onClick={report} disabled={bajando || (cajas.loading && !cajas.data)}><Download size={16} aria-hidden="true" /> {bajando ? "Armando…" : "Descargar reporte"}</button>
      </div>
      {cajas.loading && !cajas.data ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : cajas.error ? <RecibosPending state={cajas} /> : (
        <>
          <div className="tes-hoy" aria-label="Plata disponible hoy">
            <span className="tes-hoy-label">Disponible hoy</span>
            <div className="tes-hoy-nums">
              <strong>{money(d.ARS)}</strong>
              <strong>{money(d.USD, "USD")}</strong>
              {enDolares && d.usdEq != null ? <strong className="tes-hoy-eq">≈ {money(d.usdEq, "USD")} <small className="muted">todo en dólares</small></strong> : null}
            </div>
            <p className="muted small">
              Cajas de las empresas, Mostrador y bancos. Sin MAS TIN (incluye la cuenta promo) ni SERCOB.
              {d.bna ? <label className="tes-eq-toggle"><input type="checkbox" checked={enDolares} onChange={(event) => setEnDolares(event.target.checked)} /> Ver todo en dólares (BNA {money(d.bna)})</label> : null}
            </p>
            {!t.hayCajas ? <p className="muted small">Todavía no hay cajas cargadas. {ir("cajas") ? <button type="button" className="link-button" onClick={ir("cajas")}>Crearlas en Cobros → Cajas</button> : "Se crean en Cobros → Cajas."}</p> : null}
          </div>

          <div className="tes-revisar">
            <h3>Para revisar hoy</h3>
            {extras.loading && !extras.data ? <p className="muted small">Buscando…</p> : !t.revisar.length ? <p className="muted small">Nada para revisar hoy.</p> : (
              <ul>{t.revisar.slice(0, 6).map((item) => (
                <li key={item.texto} className={`is-${item.tono}`}>
                  <span className="tes-dot" aria-hidden="true" />
                  <span className="tes-revisar-txt">{item.texto}{item.monto != null ? <strong> {montoMoneda(item.monto, item.moneda)}</strong> : null}</span>
                  {ir(item.tab) ? <button type="button" className="link-button" onClick={ir(item.tab)}>Ver</button> : null}
                </li>
              ))}</ul>
            )}
            {extras.data?.errores?.length ? <p className="muted small">No se pudo leer: {extras.data.errores.map((e) => e.split(":")[0]).join(", ")}.</p> : null}
          </div>

          <div className="segmented tes-secciones" role="tablist" aria-label="Secciones de tesorería">
            {TES_SECCIONES.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={seccion === id} className={seccion === id ? "selected" : ""} onClick={() => setSeccion(id)}>{text}</button>)}
          </div>

          {seccion === "cajas" ? (
            <>
          {grupos.map((grupo) => (
            <div key={grupo.id} className="tes-grupo">
              <h3>{grupo.label}<TotalesGrupo total={grupo.total} /></h3>
              <p className="muted small tes-hint">{grupo.hint}</p>
              {grupo.cajas.length ? (
                <div className="table-scroll"><table className="sales-history-table gerencia-table tes-table">
                  <thead><tr><th scope="col">Caja</th><th scope="col">Moneda</th><th scope="col" className="num">Saldo</th><th scope="col" className="num">Último movimiento</th></tr></thead>
                  <tbody>{grupo.cajas.map((caja) => <CajaFila key={caja.id} caja={caja} abierta={abierta === caja.id} onToggle={() => setAbierta(abierta === caja.id ? "" : caja.id)} />)}</tbody>
                </table></div>
              ) : null}
              {grupo.id === "bancos" ? (
                <p className="tes-bancos small"><strong>Bancos: próximamente en modo lectura (extracto).</strong> {ir("conciliacion") ? <button type="button" className="link-button" onClick={ir("conciliacion")}>Subir un extracto en Conciliación</button> : "Mientras tanto, se sube el extracto en Cobros → Conciliación."}</p>
              ) : null}
            </div>
          ))}

            </>
          ) : null}

          {/* 07/12: proyección de caja a 13 semanas (solo administradores y Gerencia; el servidor decide). */}
          {seccion === "proyeccion" ? <CajaProyeccion fetcher={proyeccionFetcher} /> : null}

          {/* 07/12: qué hacer con la plata sin usar (solo administradores y Gerencia; el servidor decide). */}
          {seccion === "plata" ? <TesoreriaInversiones fetcher={inversionesFetcher} /> : null}

          {/* 07/12: los tres informes de los lunes (tenencias y cheques, saldos P8, MAS TIN); administradores y Gerencia. */}
          {seccion === "informes" ? <TesoreriaInformes fetcher={informesFetcher} /> : null}

          {seccion === "terceros" ? (
          <div className="tes-terceros">
            <h3>Cuentas de terceros</h3>
            <p className="muted small tes-hint">No son cajas nuestras: los clientes les pagan a ellos. Se ven los últimos 12 meses (SERCOB) y 4 meses (MAS TIN).</p>
            {t.terceros.map((tercero) => (
              <div key={tercero.id} className="tes-tercero">
                <h4>{tercero.label}<TotalesGrupo total={tercero.total || { ARS: 0, USD: 0 }} /></h4>
                <p className="muted small tes-hint">{tercero.hint}</p>
                {extras.loading && !extras.data ? <p className="muted small">Cargando…</p> : <TerceroCuenta tercero={tercero} />}
                {tercero.cajas.length ? (
                  <div className="table-scroll"><table className="sales-history-table gerencia-table tes-table">
                    <thead><tr><th scope="col">Cuenta</th><th scope="col">Moneda</th><th scope="col" className="num">Saldo</th><th scope="col" className="num">Último movimiento</th></tr></thead>
                    <tbody>{tercero.cajas.map((caja) => <CajaFila key={caja.id} caja={caja} abierta={abierta === caja.id} onToggle={() => setAbierta(abierta === caja.id ? "" : caja.id)} />)}</tbody>
                  </table></div>
                ) : null}
                {ir("terceros") ? <button type="button" className="link-button small" onClick={ir("terceros")}>{tercero.id === "sercob" ? "Anotar que SERCOB trajo efectivo" : "Armar la orden de pago"}</button> : null}
              </div>
            ))}
          </div>
          ) : null}
        </>
      )}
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

// ── MAS TIN (incluye promo) · SERCOB ──────────────────────────────────────────────────────────────────────────────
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
        <div className="panel-head"><div><span className="eyebrow">Fabricante del poliuretano a granel · la cuenta promo va adentro</span><h2>MAS TIN (incluye promo)</h2></div></div>
        {cajas.loading && !cajas.data ? <p className="muted">Cargando…</p> : cajas.error ? <RecibosPending state={cajas} /> : (
          <>
            <div className="gerencia-kpi-grid">
              <Kpi label="Plata en cuentas de MAS TIN (con la promo)" value={money(t.mastin.total.ARS)} sub={<small className="muted">{t.mastin.cajas.length} cuentas{t.mastin.total.USD ? ` · ${money(t.mastin.total.USD, "USD")}` : ""}{t.mastin.ultimo ? ` · último ${day(t.mastin.ultimo)}` : ""}</small>} />
              <Kpi label="Cobrado para MAS TIN este mes" loading={resumen.loading && !resumen.data} value={mastinRow ? money(mastinRow.cobrado?.ars) : "—"} sub={mastinRow ? <small className="muted">{mastinRow.cobrado?.cantidad || 0} cobros{mastinRow.pendientes?.cantidad ? ` · ${mastinRow.pendientes.cantidad} sin confirmar` : ""}</small> : <small className="muted">sin cobros este mes</small>} />
              <Kpi label="Cuánto se le debe pagar" tone="muted" value="A definir" sub={<small className="muted">Falta que Felipe explique el cálculo</small>} />
            </div>
            <details className="tes-promo">
              <summary><span>De esto, <strong>cuenta promo</strong> (COT de POLIOCHO para MAS TIN)</span><span className="num">{t.promo.cajas.length ? [money(t.promo.total.ARS), t.promo.total.USD ? money(t.promo.total.USD, "USD") : ""].filter(Boolean).join(" · ") : "todavía no está creada"}</span></summary>
              <ul className="tes-pend">
                <li>COT de POLIOCHO este mes: {promo.loading ? "cargando…" : promo.data ? `${promo.data.cantidad} comprobantes · ${money(promo.data.total)} · ${money(promo.data.saldo)} sin cobrar` : "no se pudieron leer"}</li>
                {t.promo.cajas.length ? <li>Último movimiento de la cuenta promo: {day(t.promo.ultimo)}</li> : <li>La cuenta promo se crea en Cobros → Cajas.</li>}
                <li>A definir con Felipe: qué entra exactamente en la promo y cuánto de eso va a MAS TIN.</li>
              </ul>
            </details>
            {t.mastin.cajas.length ? <CajasTable cajas={t.mastin.cajas} /> : <p className="muted small">Todavía no hay una caja de MAS TIN en Cobros.</p>}
          </>
        )}
      </section>
      <section className="panel gerencia-tercero">
        <div className="panel-head"><div><span className="eyebrow">Cobranza de las COT</span><h2>SERCOB</h2></div></div>
        <div className="gerencia-kpi-grid">
          <Kpi label="Cobrado por SERCOB este mes" loading={resumen.loading && !resumen.data} value={sercobRow ? money(sercobRow.cobrado?.ars) : resumen.error ? "—" : "$ 0"} sub={sercobRow?.pendientes?.cantidad ? <small className="muted">{sercobRow.pendientes.cantidad} sin confirmar · {money(sercobRow.pendientes.ars)}</small> : null} />
          <Kpi label="COT sin cobrar (todas las empresas)" loading={saldos.loading} tone={cotViejas ? "warn" : ""} value={money(cotSaldo)} sub={<small className="muted">{cotPendientes.length} comprobantes · {cotViejas} con más de 30 días</small>} />
        </div>
        <p className="muted small">SERCOB es una cuenta de tercero, no una caja: lo que nos debe (cobrado menos comisión menos efectivo que trajo) está en Tesorería. Si imputó o no cada cobro se marca en Cobros → MASTIN y SERCOB.</p>
      </section>
    </div>
  );
}
