// Vender → Mostrador → Caja → «Abrir y cerrar la caja» (09/12, Felipe: «que desde el Mostrador se pueda abrir y cerrar la
// caja, sin ir a Cobros»). Reusa TAL CUAL el cierre de Cobros (FilaCierre, con «Contar billetes» y la apertura contra el
// cierre anterior): mismas tablas (recibos.cierres_caja, recibos.aperturas_caja) y la misma rendición por mail.
// Muestra solo las cajas del Mostrador que la persona puede ver (recibos.mis_cajas), con su saldo.
import { useState } from "react";
import { CierrePorCaja, FilaCierre, TotalesCajas } from "./CobrosCajas.jsx";
import { arToday } from "./cobros-logic.mjs";
import { datosCierre, listarCajas } from "./cobros-data.mjs";
import { Aviso, plata, useCobros, useLoad } from "./CobrosParts.jsx";
import { esCajaMostrador } from "./cierre-mostrador.mjs";
import { ordenarConPredeterminada } from "./cajas-acceso.mjs";

export default function MostradorCaja({ supabase }) {
  const { db, user } = useCobros(supabase);
  const fecha = arToday();
  const [aviso, setAviso] = useState(null);
  const cajas = useLoad(() => listarCajas(db, { soloActivas: true }), "cajas-mostrador", !!db);
  const datos = useLoad(() => datosCierre(db, fecha), `cierre-${fecha}`, !!db);
  if (!db) return null;
  const mias = ordenarConPredeterminada((cajas.data || []).filter((c) => esCajaMostrador(c)));
  const saldos = new Map((datos.data?.saldos || []).map((s) => [s.caja_id, s]));
  const cierres = new Map((datos.data?.cierres || []).map((c) => [c.caja_id, c]));
  const listo = (texto) => { setAviso({ texto }); datos.reload(); cajas.reload(); };
  const cerradas = mias.filter((c) => cierres.has(c.id)).length;
  const abiertas = mias.filter((c) => datos.data?.aperturas?.get?.(c.id)).length;
  return (
    <section className="panel mostrador-caja-dia" id="mostrador-caja-dia">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Caja de hoy</span>
          <h2>Abrir y cerrar la caja</h2>
          <p>Al empezar, «Abrir caja» y contá: tiene que dar lo que se contó al cerrar el día anterior. Al terminar, contá y «Cerrar el día». Es el mismo cierre de Cobros (la rendición sale sola por mail).</p>
        </div>
        {mias.length > 0 && <span className="small muted">{abiertas} de {mias.length} abiertas · {cerradas} cerradas</span>}
      </div>
      <Aviso aviso={aviso} />
      {(cajas.loading || datos.loading) && !datos.data ? <div className="ml-skeleton" role="status" aria-label="Cargando cajas"><i /><i /></div>
        : cajas.error || datos.error ? <p className="recibos-error">No se pudieron leer las cajas: {cajas.error || datos.error}</p>
          : !mias.length ? <p className="muted small">No tenés cajas del Mostrador asignadas. Pedile a administración que te habilite la caja en Cobros → Cajas.</p>
            : <>
              <ul className="mostrador-caja-saldos">
                {mias.map((c) => <li key={c.id}><span>{c.nombre}</span><strong>{plata(c.saldo, c.moneda)}</strong></li>)}
              </ul>
              {/* 11/12 (Felipe): la suma de todas sus cajas (Imperpur y Resinplast), pesos y dólares por separado. */}
              <TotalesCajas cajas={mias} titulo="Suma de todas tus cajas" />
              <div className="recibos-empresas">
                <CierrePorCaja cajas={mias} fila={(c, titulo) => <FilaCierre key={`${c.id}|${fecha}|${cierres.get(c.id)?.id || ""}|${datos.data?.aperturas?.get?.(c.id)?.id || ""}`} db={db} caja={c} saldo={saldos.get(c.id)} cierre={cierres.get(c.id)} fecha={fecha} user={user} onDone={listo} puedeReabrir={false} titulo={titulo}
                  anterior={datos.data?.anteriores?.get?.(c.id) || null} apertura={datos.data?.aperturas?.get?.(c.id) || null} sinAperturas={!!datos.data?.sinAperturas} />} />
              </div>
            </>}
    </section>
  );
}
