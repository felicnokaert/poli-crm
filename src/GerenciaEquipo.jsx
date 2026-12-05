// Gerencia → Equipo (02/12 v2, Felipe: «base para RRHH»). 04/12 (Felipe: «Equipo deja SOLO lo de expedición»): los
// preparadores del depósito (etiquetas escaneadas y reclamos que fueron del depósito). Los vendedores están en
// Ventas → Por vendedor; entregas y cobros salieron de acá.
import { useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { defaultPick, preparadoresStats, resolvePeriod } from "./gerencia-model.mjs";
import { loadReclamos, loadScans } from "./gerencia-data.js";
import { noEsPreparador, nombreOperario } from "./logistica/operarios.mjs";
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
    const rows = preparadoresStats(scans, reclamos, (name) => nombreOperario(name) || name, noEsPreparador);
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
    </div>
  );
}
