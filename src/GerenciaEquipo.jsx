// Gerencia → Equipo (02/12 v2, Felipe: «base para RRHH»): cuánto hizo cada persona en el período elegido.
// Preparadores (etiquetas escaneadas y reclamos que fueron del depósito), vendedores (Contabilium, solo usuarios de la
// app), administración (cobros de PoliRecibos) y expedición (Entregas). Vacaciones, fichada y horas extras: próximamente.
import { useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { defaultPick, despachosStats, preparadoresStats, recibosStats, resolvePeriod, sellerUsers, groupSellerRows } from "./gerencia-model.mjs";
import { loadDespachos, loadPeriodSales, loadQuotes, loadReclamos, loadRecibosEquipo, loadScans, loadTeamUsers } from "./gerencia-data.js";
import { nombreOperario } from "./logistica/operarios.mjs";
import { PeriodPicker, useLoad } from "./Gerencia.jsx";

const n = (value) => Number(value || 0).toLocaleString("es-AR");

function Block({ title, state, empty, children, note = "" }) {
  return (
    <section className="panel gerencia-equipo-block">
      <div className="panel-head"><div><h2>{title}</h2></div></div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /></div> : !state.data ? <p className="muted small">{empty}</p> : children(state.data)}
      {note ? <p className="muted small">{note}</p> : null}
    </section>
  );
}

export function GerenciaEquipo({ supabase = null, today = arToday() }) {
  const [pick, setPick] = useState(() => defaultPick("mes", today, 0));
  const period = useMemo(() => resolvePeriod(pick, today), [pick, today]);
  const key = [supabase, period?.from, period?.to];
  const preparadores = useLoad(supabase && period ? async () => {
    const [scans, reclamos] = await Promise.all([loadScans(period.from, period.to), loadReclamos(supabase, period.from, period.to).catch(() => [])]);
    const rows = preparadoresStats(scans, reclamos, (name) => nombreOperario(name) || name);
    return rows.length ? rows : null;
  } : null, key);
  const vendedores = useLoad(supabase && period ? async () => {
    const [sales, team, quotes] = await Promise.all([loadPeriodSales(supabase, period), loadTeamUsers(supabase), loadQuotes(supabase, period.from, period.to)]);
    const grouped = groupSellerRows(sales.rows, sellerUsers({ names: sales.names, emails: sales.emails, users: team.complete ? team.users : [] }));
    const byId = new Map((team.users || []).filter((user) => user.user_id).map((user) => [String(user.user_id), String(user.email).toLowerCase()]));
    const quotesBy = new Map();
    for (const quote of quotes) { const email = byId.get(String(quote.owner_id)); if (email) quotesBy.set(email, (quotesBy.get(email) || 0) + 1); }
    const rows = grouped.map((row) => ({ ...row, presupuestos: row.email ? quotesBy.get(row.email) ?? null : null }));
    return rows.length ? { rows, quotesKnown: byId.size > 0 } : null;
  } : null, key);
  const administracion = useLoad(supabase && period ? async () => {
    const data = await loadRecibosEquipo(supabase, period.from, period.to);
    if (!data) return { missing: true };
    const rows = recibosStats(data.pagos, data.perfiles);
    return rows.length ? { rows } : { empty: true };
  } : null, key);
  const expedicion = useLoad(supabase && period ? async () => {
    const rows = despachosStats(await loadDespachos(supabase, period.from, period.to));
    return rows.length ? rows : null;
  } : null, key);
  if (!supabase) return <OfflineNotice what="El reporte del equipo" />;
  return (
    <div className="content-stack gerencia-equipo">
      <section className="panel gerencia-head">
        <PeriodPicker label="Período" value={pick} onChange={setPick} today={today} />
        <p className="muted small">{period?.label}. Son señales para conversar, no un puntaje.</p>
      </section>
      <Block title="Preparadores (depósito)" state={preparadores} empty="Sin etiquetas escaneadas en el período." note="Efectividad = envíos sin reclamo de «mal preparado» o «embalaje» ÷ envíos. Los reclamos los clasifica Logística en Etiquetas → Reclamos.">
        {(rows) => (
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Preparador</th><th scope="col" className="num">Envíos</th><th scope="col" className="num">Unidades</th><th scope="col" className="num">Reclamos suyos</th><th scope="col" className="num">Efectividad</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.nombre}><td data-label="Preparador"><strong>{row.nombre}</strong></td><td data-label="Envíos" className="num">{n(row.envios)}</td><td data-label="Unidades" className="num">{n(row.unidades)}</td><td data-label="Reclamos suyos" className={`num${row.reclamos ? " gerencia-down" : ""}`}>{row.reclamos}</td><td data-label="Efectividad" className="num">{row.efectividad == null ? "—" : `${row.efectividad.toLocaleString("es-AR")} %`}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Block>
      <Block title="Vendedores" state={vendedores} empty="Sin ventas en el período." note={vendedores.data && !vendedores.data.quotesKnown ? "Presupuestos: hoy cada vendedor ve solo los suyos (falta el permiso para Gerencia, lo aprueba Felipe)." : "Ventas sin IVA de Contabilium."}>
        {(data) => (
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Vendedor</th><th scope="col" className="num">Ventas</th><th scope="col" className="num">Dólares</th><th scope="col" className="num">Comprobantes</th><th scope="col" className="num">Clientes</th><th scope="col" className="num">Presupuestos</th></tr></thead>
            <tbody>{data.rows.map((row) => (
              <tr key={row.id} className={row.id === "otros" ? "is-otros" : ""}><td data-label="Vendedor"><strong>{row.name}</strong></td><td data-label="Ventas" className="num">{money(row.ars)}</td><td data-label="Dólares" className="num">{money(row.usd, "USD")}</td><td data-label="Comprobantes" className="num">{row.comprobantes}</td><td data-label="Clientes" className="num">{row.clients}</td><td data-label="Presupuestos" className="num">{row.presupuestos == null ? "—" : row.presupuestos}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Block>
      <Block title="Administración (cobros)" state={administracion} empty="">
        {(data) => data.missing ? <p className="muted small">PoliRecibos todavía no comparte quién cargó y quién confirmó cada cobro con la app.</p> : data.empty ? <p className="muted small">Sin cobros cargados en el período.</p> : (
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Persona</th><th scope="col" className="num">Comprobantes cargados</th><th scope="col" className="num">Cobros confirmados</th></tr></thead>
            <tbody>{data.rows.map((row) => <tr key={row.nombre}><td data-label="Persona"><strong>{row.nombre}</strong></td><td data-label="Cargados" className="num">{row.cargados}</td><td data-label="Confirmados" className="num">{row.confirmados}</td></tr>)}</tbody>
          </table></div>
        )}
      </Block>
      <Block title="Expedición (Entregas)" state={expedicion} empty="Sin despachos en el período (o tu usuario no ve Entregas).">
        {(rows) => (
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Operario</th><th scope="col" className="num">Impresos</th><th scope="col" className="num">Despachados</th><th scope="col" className="num">Entregados</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.nombre}><td data-label="Operario"><strong>{row.nombre}</strong></td><td data-label="Impresos" className="num">{row.impresos}</td><td data-label="Despachados" className="num">{row.despachados}</td><td data-label="Entregados" className="num">{row.entregados}</td></tr>)}</tbody>
          </table></div>
        )}
      </Block>
      <section className="panel gerencia-equipo-block is-soon">
        <div className="panel-head"><div><span className="eyebrow">Próximamente</span><h2>RRHH: vacaciones, fichada y horas extras</h2></div></div>
        <p className="small">Para sumarlo hace falta: la lista de personas con su puesto, de dónde sale la fichada (reloj, planilla o la app), las reglas de horas extras y los días de vacaciones de cada uno.</p>
      </section>
    </div>
  );
}
