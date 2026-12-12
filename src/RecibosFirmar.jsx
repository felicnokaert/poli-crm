import { useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { FirmaPad } from "./FirmaPad.jsx";

// Llamada a la action 'rrhh-recibos' (el servidor decide qué puede ver y firmar cada uno).
export async function recibosCall(body) {
  try {
    const response = await adminFetch({ action: "rrhh-recibos", ...body });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error) return { error: data?.error || "No se pudo." };
    return data;
  } catch { return { error: "Sin conexión con el servidor." }; }
}

export async function abrirRecibo(id, setMessage) {
  // La pestaña se abre antes de pedir el link (si no, el celular la bloquea).
  const ventana = window.open("", "_blank");
  const data = await recibosCall({ op: "ver", id });
  if (data.error) { ventana?.close(); setMessage(data.error); return; }
  if (ventana) ventana.location.href = data.url; else window.location.href = data.url;
}

// Firma de un recibo: con el dedo + aclaración. «prestado» = RRHH le presta su celular a la persona.
export function FirmarRecibo({ recibo, nombre = "", prestado = false, onDone, onCancel }) {
  const [firma, setFirma] = useState("");
  const [aclaracion, setAclaracion] = useState(nombre);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function guardar() {
    if (!firma) { setMessage("Firmá en el recuadro."); return; }
    if (!aclaracion.trim()) { setMessage("Escribí nombre y apellido."); return; }
    setBusy(true); setMessage("");
    const data = await recibosCall({ op: "firmar", id: recibo.id, firma, aclaracion: aclaracion.trim() });
    setBusy(false);
    if (data.error) { setMessage(data.error); return; }
    onDone?.(data);
  }
  return (
    <div className="recibo-firmar">
      <p><b>{recibo.tipoLabel} · {recibo.periodoLabel}</b>{prestado ? " · firma la persona en este celular" : ""}</p>
      <p className="muted">Antes de firmar, tocá «Ver» y leé el recibo. Al firmar queda «Recibí conforme» con la fecha en la última hoja.</p>
      <FirmaPad value={firma} onChange={setFirma} />
      <label>Aclaración (nombre y apellido)<input value={aclaracion} onChange={(e) => setAclaracion(e.target.value)} maxLength={80} autoComplete="name" /></label>
      {message ? <p className="form-error" role="alert">{message}</p> : null}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancelar</button>
        <button type="button" className="primary" onClick={guardar} disabled={busy}>{busy ? "Guardando…" : "Firmar recibo"}</button>
      </div>
    </div>
  );
}
