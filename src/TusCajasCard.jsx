import { useEffect, useMemo, useState } from "react";
import { arToday, estadoCajaHoy } from "./cobros-logic.mjs";
import { datosCierre, listarCajas } from "./cobros-data.mjs";
import { plata, dia } from "./CobrosParts.jsx";

// 10/12 (Felipe): tarjeta del Inicio «Tus cajas»: cada persona ve las cajas de efectivo que le tocan (las que la base le
// deja ver), con qué cerró el día anterior, cómo va hoy y si hay diferencia. Solo lee; abrir y cerrar se hace en Cobros.
const ESTADO = { cerrada: ["Cerrada hoy", "ok"], abierta: ["Abierta", "info"], sin_abrir: ["Sin abrir", "warn"] };

export function TusCajasCard({ supabase, onNavigate }) {
  const db = useMemo(() => (typeof supabase?.schema === "function" ? supabase.schema("recibos") : null), [supabase]);
  const [filas, setFilas] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!db) return undefined;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const hoy = arToday();
        const [cajas, datos] = await Promise.all([listarCajas(db, { soloActivas: true }), datosCierre(db, hoy)]);
        const saldos = new Map((datos.saldos || []).map((s) => [s.caja_id, s]));
        const cierres = new Map((datos.cierres || []).map((c) => [c.caja_id, c]));
        const lista = cajas
          .filter((c) => c.tipo === "caja")
          .sort((a, b) => Number(Boolean(b.predeterminada)) - Number(Boolean(a.predeterminada)))
          .map((c) => ({ caja: c, ...estadoCajaHoy({ saldo: saldos.get(c.id), cierreHoy: cierres.get(c.id), anterior: datos.anteriores?.get(c.id), apertura: datos.aperturas?.get(c.id) }) }));
        if (alive) setFilas(lista);
      } catch { if (alive) setFailed(true); }
    }, 1200);
    return () => { alive = false; clearTimeout(timer); };
  }, [db]);
  if (!db || failed || (filas && !filas.length)) return null;
  const abrir = () => {
    try { window.sessionStorage.setItem("poliplast-cobros-tab", "cierre"); } catch { /* abre Cobros igual */ }
    onNavigate?.("recibos");
  };
  const conAviso = (filas || []).filter((f) => f.avisos.length).length;
  return (
    <section className="panel" aria-label="Tus cajas">
      <div className="panel-head">
        <div><span className="eyebrow">Cajas · hoy</span><h2>Tus cajas</h2></div>
        {conAviso > 0 && <span className="badge danger">{conAviso === 1 ? "1 con diferencia" : `${conAviso} con diferencia`}</span>}
      </div>
      {!filas ? <p className="muted small">Cargando…</p> : (
        <ul className="tus-cajas">
          {filas.map(({ caja, estado, saldoHoy, cerroCon, abrioCon, cerroHoy, avisos }) => {
            const [texto, tono] = ESTADO[estado];
            const m = caja.moneda;
            return (
              <li key={caja.id} className={avisos.length ? "tus-cajas-aviso" : ""}>
                <div className="tus-cajas-head"><strong>{caja.nombre}</strong><span className={`badge ${tono}`}>{texto}</span></div>
                <div className="tus-cajas-num">
                  <span>{cerroCon ? <>Cerró el {dia(cerroCon.fecha)} con <strong>{plata(cerroCon.monto, m)}</strong></> : "Todavía sin cierres"}</span>
                  {abrioCon !== null && <span>Abrió hoy con <strong>{plata(abrioCon, m)}</strong></span>}
                  {cerroHoy !== null ? <span>Cerró hoy con <strong>{plata(cerroHoy, m)}</strong></span> : saldoHoy !== null && <span>Ahora: <strong>{plata(saldoHoy, m)}</strong></span>}
                </div>
                {avisos.map((a) => <p key={a.tipo} className="tus-cajas-alerta" role="alert">⚠ {a.texto} Diferencia: <strong>{plata(a.monto, m)}</strong>.</p>)}
              </li>
            );
          })}
        </ul>
      )}
      {onNavigate && <div><button type="button" className="secondary" onClick={abrir}>Abrir / cerrar caja</button></div>}
    </section>
  );
}
