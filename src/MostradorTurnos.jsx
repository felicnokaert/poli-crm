import { useCallback, useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { onlineStore } from "./produccion-data.js";
import { dmy, mergeConfig, planSchedule } from "./produccion.mjs";
import TurnosCalendar from "./TurnosCalendar.jsx";

// Mostrador → Turnos (11/12): el calendario de Imperpur para Ezequiel, leyendo y escribiendo los MISMOS trabajos de
// Producción (produccion_ordenes). La base decide quién: Producción (is_poliplast_produccion) y, con la migración
// 20261211_turnos_mostrador.sql, también quien usa Mostrador (puede_ver_turnos). Sin ese permiso avisa y no inventa nada.
async function canSeeTurnos(supabase) {
  try {
    const { data, error } = await supabase.rpc("puede_ver_turnos");
    if (!error) return { ok: Boolean(data), migration: true };
  } catch { /* sin la función nueva */ }
  try {
    const { data, error } = await supabase.rpc("is_poliplast_produccion");
    if (!error) return { ok: Boolean(data), migration: false };
  } catch { /* nada */ }
  return { ok: false, migration: false };
}

export default function MostradorTurnos({ supabase, email = "", who = "", draft = null, onDraftUsed = null }) {
  const today = arToday();
  const store = useMemo(() => (supabase ? onlineStore(supabase) : null), [supabase]);
  const [data, setData] = useState({ loading: true, ordenes: [], config: mergeConfig(null), error: "", missing: false, allowed: true, migration: true });
  const load = useCallback(async () => {
    if (!store) return;
    const access = await canSeeTurnos(supabase);
    if (!access.ok) { setData((current) => ({ ...current, loading: false, allowed: false, migration: access.migration })); return; }
    try {
      const result = await store.load();
      setData({ loading: false, ordenes: result.ordenes, config: result.config, error: "", missing: result.missing, allowed: true, migration: access.migration });
    } catch (failure) {
      setData((current) => ({ ...current, loading: false, error: failure?.message || String(failure) }));
    }
  }, [store, supabase]);
  useEffect(() => { load(); }, [load]);
  const plan = useMemo(() => planSchedule(data.ordenes, data.config, today), [data.ordenes, data.config, today]);

  if (data.loading) return <p className="muted" role="status">Cargando turnos…</p>;
  if (!data.allowed) {
    return (
      <section className="panel">
        <h2>Turnos de Imperpur</h2>
        <p className="form-notice">Todavía no podés ver el calendario: falta habilitarlo en la base (Felipe aprueba la actualización «turnos de Mostrador»). Mientras tanto lo ven Producción y los administradores.</p>
      </section>
    );
  }
  if (data.missing) return <section className="panel"><h2>Turnos de Imperpur</h2><p className="form-notice">Falta activar Producción en la base.</p></section>;
  if (data.error) return <section className="panel"><h2>Turnos de Imperpur</h2><p className="form-warning">No pude leer los turnos: {data.error}</p><button type="button" className="secondary" onClick={load}>Reintentar</button></section>;

  const onCreate = async (row) => {
    const saved = await store.insertOrden(row);
    try { await store.insertEvento({ orden_id: saved.id, tipo: "alta", etapa: null, quien: who, nota: `Turno cargado desde Mostrador${row.fecha_prometida ? ` · termina ${dmy(row.fecha_prometida)}` : ""}` }); } catch { /* el turno quedó igual */ }
    setData((current) => ({ ...current, ordenes: [...current.ordenes, saved] }));
  };
  const onUpdate = async (orden, patch) => {
    const saved = await store.updateOrden(orden.id, patch);
    try { await store.insertEvento({ orden_id: orden.id, tipo: "turno", etapa: orden.etapa || null, quien: who, nota: `Fechas del turno: ${dmy(patch.fecha_ingreso)} → ${patch.fecha_prometida ? dmy(patch.fecha_prometida) : "sin fecha"}` }); } catch { /* el cambio quedó igual */ }
    setData((current) => ({ ...current, ordenes: current.ordenes.map((item) => (item.id === orden.id ? { ...item, ...(saved || patch) } : item)) }));
  };
  return (
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">Imperpur · Mar del Plata</span><h2>Turnos</h2><p>Cada trabajo desde que recibe la camioneta (o arranca la aplicación) hasta que termina. Producción marca cómo avanza; acá ves si va en fecha.</p></div></div>
      <TurnosCalendar ordenes={data.ordenes} plan={plan} config={data.config} today={today} canCreate canEdit email={email} onCreate={onCreate} onUpdate={onUpdate} draft={draft} onDraftUsed={onDraftUsed} />
    </section>
  );
}
