import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";
import { checkAmounts, checkPointsOfSale } from "./control-comprobantes.mjs";
import { autosDelMes, cierreEstado, diaDeCierre, mesAnterior } from "./cierre-mes.mjs";

// Facturación → Controles → «Cierre del mes» (11/12). Los tres primeros puntos se miran solos con los controles; el resto
// lo tilda administración. Se cierra el primer día hábil del mes siguiente. Lógica en src/cierre-mes.mjs.
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
const dia = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const quien = (email = "") => email.split("@")[0];

export default function CierreMes({ rows = [] }) {
  const hoy = arToday();
  const opciones = [mesAnterior(hoy), hoy.slice(0, 7)];
  const [mes, setMes] = useState(opciones[0]);
  const [checks, setChecks] = useState({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await adminFetch({ action: "control-admin", op: "read", mes });
        const data = await response.json().catch(() => null);
        if (!alive) return;
        if (!response.ok || data?.error) { setMessage(data?.error || "No se pudo leer el cierre."); return; }
        setChecks(data.checks || {}); setMessage("");
      } catch { if (alive) setMessage("Sin conexión con el servidor."); }
    })();
    return () => { alive = false; };
  }, [mes]);

  const delMes = useMemo(() => rows.filter((row) => String(row.fecha || "").slice(0, 7) === mes), [rows, mes]);
  const estado = useMemo(() => cierreEstado(autosDelMes(checkAmounts(delMes), checkPointsOfSale(delMes)), checks), [delMes, checks]);

  async function tildar(item, hecho) {
    setBusy(item); setMessage("");
    try {
      const response = await adminFetch({ action: "control-admin", op: "cierre-check", mes, item, hecho });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.error) setMessage(data?.error || "No se pudo guardar.");
      else setChecks(data.checks || {});
    } catch { setMessage("Sin conexión con el servidor."); } finally { setBusy(""); }
  }

  return (
    <section className="panel cierre-mes">
      <div className="panel-head">
        <div>
          <h2>Cierre de {nombreMes(mes)}</h2>
          <p className="muted small">Se cierra el {dia(diaDeCierre(mes))} (primer día hábil del mes siguiente). {estado.listos} de {estado.total} listos.</p>
        </div>
        <div className="segmented small" role="group" aria-label="Mes">
          {opciones.map((m) => <button key={m} type="button" aria-pressed={mes === m} className={mes === m ? "selected" : ""} onClick={() => setMes(m)}>{nombreMes(m)}</button>)}
        </div>
      </div>
      <div className="cierre-barra" aria-hidden="true"><i style={{ width: `${Math.round((estado.listos / estado.total) * 100)}%` }} /></div>
      <ul className="cierre-lista">
        {estado.items.map((item) => (
          <li key={item.id} className={`cierre-item ${item.estado}`}>
            {item.auto ? (
              <span className="cierre-auto" aria-label={item.estado === "ok" ? "Listo" : "Falta"}>{item.estado === "ok" ? "✓" : item.estado === "sin-dato" ? "—" : item.problemas}</span>
            ) : (
              <input type="checkbox" checked={item.estado === "ok"} disabled={busy === item.id} onChange={(e) => tildar(item.id, e.target.checked)} aria-label={item.texto} />
            )}
            <span>
              {item.texto}
              <span className="muted small">{item.auto ? (item.estado === "ok" ? " · se mira solo, sin problemas" : item.estado === "falta" ? ` · ${item.problemas} para corregir (mirá las otras pestañas)` : " · sin datos") : item.by ? ` · ${quien(item.by)} ${dia(item.at)}` : ""}</span>
            </span>
          </li>
        ))}
      </ul>
      {estado.completo && <p className="system-message">Mes cerrado: todo en orden.</p>}
      {message && <p className="form-notice" role="status">{message}</p>}
    </section>
  );
}
