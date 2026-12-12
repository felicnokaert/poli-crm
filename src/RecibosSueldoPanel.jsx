import { useEffect, useMemo, useState } from "react";
import { recibosCall, abrirRecibo, FirmarRecibo } from "./RecibosFirmar.jsx";
import { arToday } from "./ar-date.mjs";

const when = (iso) => { try { return new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const mesAnterior = (hoy) => { const [y, m] = hoy.split("-").map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); };

// RRHH → Sueldos y horas → «Recibos de sueldo» (11/12). Quién firmó cada mes, «Firmar en este celular» para quien no tiene
// mail en el legajo, y (solo administradores) la casilla donde llegan los recibos, la conexión con Drive y el interruptor.
export function RecibosSueldoPanel({ legajos = [], esAdmin = false }) {
  const [periodo, setPeriodo] = useState(() => mesAnterior(arToday()));
  const [lista, setLista] = useState(null);
  const [firmando, setFirmando] = useState(null);
  const [message, setMessage] = useState("");
  const nombres = useMemo(() => Object.fromEntries(legajos.map((l) => [l.id, l.nombre_completo || l.nombre || ""])), [legajos]);
  const cargar = () => recibosCall({ op: "lista", periodo }).then(setLista);
  useEffect(() => { cargar(); /* eslint-disable-next-line */ }, [periodo]);
  const recibos = lista?.recibos || [];
  const firmados = recibos.filter((r) => r.firmadoAt).length;
  const activos = legajos.filter((l) => (l.estado || "activo") === "activo");
  const sinRecibo = activos.filter((l) => !recibos.some((r) => r.legajoId === l.id));

  return (
    <section className="panel recibos-panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Llegan por mail y se firman en la app</span>
          <h2>Recibos de sueldo</h2>
        </div>
        <label className="recibos-mes">Mes <input type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)} /></label>
      </div>
      {lista?.pendiente ? <p className="form-notice">Falta actualizar la base para guardar los recibos (lo hace Felipe con un OK).</p> : null}
      {lista?.error ? <p className="form-error">{lista.error}</p> : null}
      {lista && !lista.error && !lista.pendiente ? (
        <>
          <p className="muted">{recibos.length ? `${firmados} de ${recibos.length} firmados.` : "Todavía no llegó ningún recibo de este mes."}{sinRecibo.length && recibos.length ? ` Sin recibo: ${sinRecibo.length} personas activas.` : ""}</p>
          {firmando ? (
            <FirmarRecibo recibo={firmando} nombre={nombres[firmando.legajoId]} prestado onCancel={() => setFirmando(null)} onDone={() => { setFirmando(null); setMessage("Firmado."); cargar(); }} />
          ) : (
            <ul className="recibos-lista">
              {recibos.map((r) => (
                <li key={r.id}>
                  <span><b>{nombres[r.legajoId] || "Sin nombre"}</b> · {r.tipoLabel}</span>
                  <span className={r.firmadoAt ? "recibo-ok" : "recibo-falta"}>{r.firmadoAt ? `Firmó ${when(r.firmadoAt)}` : "Falta firmar"}{r.enDrive ? " · en Drive" : ""}</span>
                  <span className="recibos-acciones">
                    <button type="button" className="secondary" onClick={() => abrirRecibo(r.id, setMessage)}>Ver</button>
                    {!r.firmadoAt ? <button type="button" className="secondary" onClick={() => setFirmando(r)}>Firmar en este celular</button> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
      {message ? <p className="muted" role="status">{message}</p> : null}
      {esAdmin ? <RecibosMailConfig /> : null}
    </section>
  );
}

function RecibosMailConfig() {
  const [state, setState] = useState(null);
  const [casillas, setCasillas] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function call(body) {
    setBusy(true); setMessage("");
    const data = await recibosCall(body);
    setBusy(false);
    if (data.error) { setMessage(data.error); return null; }
    if (data.config) { setState(data); setCasillas((data.config.casillas || []).join(", ")); }
    return data;
  }
  useEffect(() => { call({ op: "status" }); }, []);
  if (!state) return message ? <p className="form-error">{message}</p> : null;
  const { config, conectadas = {} } = state;
  const save = (cambios) => call({ op: "set", enabled: config.enabled, casillas, ...cambios }).then((d) => d && call({ op: "status" }));
  async function conectar(casilla) {
    const ventana = window.open("", "_blank");
    const data = await recibosCall({ op: "conectar", casilla });
    if (data.error) { ventana?.close(); setMessage(data.error); return; }
    if (ventana) ventana.location.href = data.url;
    setMessage(`Se abrió Google: entrá con ${casilla}, aceptá los permisos (incluye Drive) y volvé a tocar «Actualizar».`);
  }
  async function run() {
    const d = await call({ op: "run" });
    if (d) { setMessage(d.error || `Listo: ${d.mails || 0} mails leídos, ${d.recibos || 0} recibos cargados${d.drive ? `, ${d.drive} copiados a Drive` : ""}${d.driveError ? ` (Drive: ${d.driveError})` : ""}${d.sinLegajo ? `, ${d.sinLegajo} sin legajo (revisá el CUIL)` : ""}.`); call({ op: "status" }); }
  }
  const last = config.lastRun;
  return (
    <details className="recibos-config">
      <summary>Configuración (solo administradores){config.enabled ? " · prendido" : " · apagado"}</summary>
      {!config.migrada ? <p className="form-notice">Falta actualizar la base (migración de recibos de sueldo).</p> : null}
      <label>Casilla donde llegan los recibos (hasta 3, separadas por coma)
        <input value={casillas} onChange={(e) => setCasillas(e.target.value)} placeholder="administracion@grupopoliplast.com.ar" />
      </label>
      <ul className="recibos-casillas">
        {config.casillas.map((c) => (
          <li key={c}>{c} · {conectadas[c] ? "conectada" : "sin conectar"} <button type="button" className="secondary" onClick={() => conectar(c)} disabled={busy}>{conectadas[c] ? "Reconectar con Drive" : "Conectar"}</button></li>
        ))}
      </ul>
      <p className="muted">Lee solo los mails con PDF adjunto que hablan de recibos o sueldos. Cada hoja se asigna por el CUIL del legajo. No se leen ni se guardan importes. Los recibos quedan en un depósito privado y, con el permiso de Drive, en la carpeta «Recibos de sueldo (Poliplast App)» de esa casilla.</p>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={() => save({})} disabled={busy}>Guardar casillas</button>
        <button type="button" className="secondary" onClick={run} disabled={busy || !config.casillas.length}>Buscar recibos ahora</button>
        <button type="button" className={config.enabled ? "secondary" : "primary"} onClick={() => save({ enabled: !config.enabled })} disabled={busy}>{config.enabled ? "Apagar" : "Prender (cada hora)"}</button>
        <button type="button" className="ghost" onClick={() => call({ op: "status" })} disabled={busy}>Actualizar</button>
      </div>
      {last ? <p className="muted">Última pasada {when(last.at)}: {last.mails} mails, {last.recibos} recibos{last.errores?.length ? ` · ${last.errores.join(" · ")}` : ""}.</p> : null}
      {message ? <p className="muted" role="status">{message}</p> : null}
    </details>
  );
}
