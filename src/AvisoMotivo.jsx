// «¿Por qué no pagó?» (04/12, aviso quincenal a comerciales): el comercial elige el motivo de cada cliente que le debe,
// dentro de Ventas → Deudores. Lo ve administración en Facturación → Respuestas de comerciales. Servidor: action
// 'aviso-deudas' (lib/aviso-deudas.mjs). No avisa al cliente ni escribe en Contabilium.
import { useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MOTIVOS, fechaCorta, motivoLabel } from "./aviso-deudas.mjs";

const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

/** Respuestas guardadas de estos clientes (Map clave → respuesta). Si no se puede leer, queda vacío. */
export function useAvisoAnswers(keys = [], enabled = true) {
  const [answers, setAnswers] = useState({});
  const signature = keys.length ? `${keys.length}:${keys[0]}:${keys[keys.length - 1]}` : "";
  useEffect(() => {
    let alive = true;
    if (!enabled || !keys.length) return undefined;
    (async () => {
      try {
        const response = await adminFetch({ action: "aviso-deudas", op: "mine", keys });
        const body = await response.json().catch(() => ({}));
        if (alive && response.ok) setAnswers(body.answers || {});
      } catch { /* sin servidor: no se muestran */ }
    })();
    return () => { alive = false; };
  }, [signature, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (key, answer) => setAnswers((current) => ({ ...current, [key]: answer }));
  return [answers, save];
}

/** Chip corto para la fila del deudor. */
export function AvisoChip({ answer }) {
  if (!answer?.reason) return null;
  return <small className="badge" title={answer.note || ""}>Motivo: {motivoLabel(answer.reason)}{answer.date ? ` (${fechaCorta(answer.date)})` : ""}</small>;
}

export function AvisoMotivo({ row, answer = null, onSaved }) {
  const [reason, setReason] = useState(answer?.reason || "");
  const [date, setDate] = useState(answer?.date || "");
  const [note, setNote] = useState(answer?.note || "");
  const [state, setState] = useState({ busy: false, error: "", ok: false });
  async function save(event) {
    event.preventDefault();
    setState({ busy: true, error: "", ok: false });
    try {
      const response = await adminFetch({ action: "aviso-deudas", op: "answer", key: row.key, cliente: row.cliente, company: row.company, reason, date, note });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "No se pudo guardar.");
      onSaved?.(row.key, body.answer);
      setState({ busy: false, error: "", ok: true });
    } catch (failure) {
      setState({ busy: false, error: failure.message || String(failure), ok: false });
    }
  }
  return (
    <form className="aviso-motivo" onSubmit={save}>
      <strong className="small">¿Por qué no pagó?</strong>
      {answer?.reason ? <p className="muted small">Último motivo: <b>{motivoLabel(answer.reason)}</b>{answer.date ? ` · paga el ${fechaCorta(answer.date)}` : ""}{answer.note ? ` · ${answer.note}` : ""} ({when(answer.at)})</p> : <p className="muted small">Lo ve administración. No se le avisa al cliente.</p>}
      <div className="billing-filters">
        <select value={reason} onChange={(event) => { setReason(event.target.value); setState({ busy: false, error: "", ok: false }); }} aria-label="Motivo">
          <option value="">Elegí el motivo…</option>
          {MOTIVOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {reason === "promesa" ? <label className="small">Paga el <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label> : null}
        <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={400} placeholder={reason === "otro" ? "¿Cuál es el motivo?" : "Nota (opcional)"} aria-label="Nota" />
        <button type="submit" className="primary" disabled={state.busy || !reason}>{state.busy ? "Guardando…" : "Guardar motivo"}</button>
      </div>
      {state.error ? <p className="form-notice">{state.error}</p> : state.ok ? <p className="small">Guardado. Administración ya lo ve.</p> : null}
    </form>
  );
}
