import { useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";

// Configuración → Datos → Conexiones → «Tareas automáticas» (11/12). La app arma sola la tarea de cada persona cuando pasa algo
// y la cierra sola cuando se hace. Apagado de fábrica; solo administradores (lo verifica el servidor).
const EVENTOS = [
  ["presupuesto", "Presupuesto enviado", "Seguimiento a los 2 días hábiles para quien lo hizo."],
  ["compra", "Orden de compra con fecha de llegada", "«Cargar la factura de compra» para quien armó la orden, para la fecha de llegada."],
  ["mastin", "Pedido de MAS TIN facturado", "«Armar el remito» el mismo día."],
];

const when = (iso) => { try { return new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

export function TareasEventoPanel() {
  const [config, setConfig] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [mastinPara, setMastinPara] = useState("");

  async function call(body) {
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "tareas-evento", ...body });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.error) { setMessage(data?.error || "No se pudo."); return null; }
      if (data?.config) { setConfig(data.config); setMastinPara(data.config.mastinPara || ""); }
      else if (body.op === "status") setMessage("No se pudo leer la configuración. Probá de nuevo más tarde.");
      return data;
    } catch { setMessage("Sin conexión con el servidor."); return null; } finally { setBusy(false); }
  }
  useEffect(() => { call({ op: "status" }); /* eslint-disable-next-line */ }, []);

  if (!config) return <section className="panel"><h2>Tareas automáticas</h2><p className="muted">{message || "Cargando…"}</p></section>;
  const save = (cambios) => call({ op: "set", enabled: config.enabled, eventos: config.eventos, mastinPara, ...cambios });
  async function run() {
    const data = await call({ op: "run" });
    if (data) { setMessage(`Listo: ${data.creadas || 0} tareas nuevas, ${data.cerradas || 0} cerradas.${data.sinCierre ? " Para cerrarlas solas falta actualizar la base." : ""}`); call({ op: "status" }); }
  }
  const last = config.lastRun;

  return (
    <section className="panel tareas-evento">
      <div className="panel-head"><div><span className="eyebrow">Sin IA y sin costo · corre cada hora</span><h2>Tareas automáticas</h2></div></div>
      <p className="muted">Cuando pasa algo, la app le arma la tarea a quien le toca y la cierra sola cuando se hace. Nunca manda nada a clientes ni proveedores.</p>
      <label className="check-row">
        <input type="checkbox" checked={config.enabled} disabled={busy} onChange={(e) => save({ enabled: e.target.checked })} />
        <strong>{config.enabled ? "Prendido" : "Apagado"}</strong>
      </label>
      <ul className="plain-list">
        {EVENTOS.map(([id, titulo, detalle]) => (
          <li key={id}>
            <label className="check-row">
              <input type="checkbox" checked={config.eventos[id] !== false} disabled={busy} onChange={(e) => save({ eventos: { ...config.eventos, [id]: e.target.checked } })} />
              <span><strong>{titulo}</strong> <span className="muted">· {detalle}</span></span>
            </label>
          </li>
        ))}
      </ul>
      <label className="field">
        <span>Los remitos de MAS TIN los arma (vacío = quien cargó el pedido)</span>
        <input type="email" value={mastinPara} placeholder="nombre@grupopoliplast.com.ar" onChange={(e) => setMastinPara(e.target.value)} onBlur={() => { if (mastinPara !== (config.mastinPara || "")) save({}); }} />
      </label>
      <div className="row-actions">
        <button type="button" className="secondary" disabled={busy} onClick={run}>Correr ahora</button>
        {last && <span className="muted">Última vez {when(last.at)}: {last.creadas} nuevas, {last.cerradas} cerradas, {last.abiertas} abiertas{last.sinCierre ? " · falta actualizar la base para cerrarlas solas" : ""}.</span>}
      </div>
      {message && <p className="muted" role="status">{message}</p>}
    </section>
  );
}
