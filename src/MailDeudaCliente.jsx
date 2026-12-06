// «Armar mail al cliente» (06/12, Felipe): estado de cuenta del cliente por mail, desde info@ con copia a su comercial.
// Vista previa, mails del cliente (ficha de Contabilium + memoria; todos tildados por defecto) y «Mandar». Nada sale
// solo. Sin mail: «Copiar para WhatsApp». Servidor: action 'mail-deuda-cliente' (lib/mail-deuda-cliente.mjs).
import { useState } from "react";
import { Copy, Mail, Send } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { companyLabel } from "./billing-view.mjs";
import { fechaAr, importe } from "./mail-deuda-cliente.mjs";

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Tildados por defecto: todos los mails que se pueden usar (Felipe 6/12: si tiene 3, va a los 3). */
export const defaultSelection = (client) => new Set((client?.eligible || []).filter((entry) => !entry.blocked).map((entry) => entry.mail));

export function MailDeudaCliente({ keys = [], label = "Armar mail al cliente", onLogged = null }) {
  const [state, setState] = useState({ open: false, loading: false, error: "", data: null });
  const [pick, setPick] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [send, setSend] = useState({ busy: false, error: "", done: null, copied: false });
  const validKeys = keys.filter(Boolean);
  if (!validKeys.length) return null;

  async function load() {
    setState({ open: true, loading: true, error: "", data: null });
    setSend({ busy: false, error: "", done: null, copied: false });
    try {
      const response = await adminFetch({ action: "mail-deuda-cliente", op: "preview", keys: validKeys });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "No se pudo armar el mail.");
      const first = (body.clients || []).find((client) => !client.forbidden) || null;
      setPick(first?.key || "");
      setSelected(defaultSelection(first));
      setState({ open: true, loading: false, error: "", data: body });
    } catch (failure) {
      setState({ open: true, loading: false, error: failure.message || String(failure), data: null });
    }
  }

  if (!state.open) return <button type="button" className="secondary" onClick={load}><Mail size={15} aria-hidden="true" /> {label}</button>;

  const clients = state.data?.clients || [];
  const client = clients.find((row) => row.key === pick) || null;
  const usable = (client?.eligible || []).filter((entry) => !entry.blocked);
  const freno = !client ? "" : client.blockedName ? `El cliente está en No contactar (${client.blockedName}).`
    : state.data?.paused ? "Lo automático está en pausa: no se manda nada hasta que un administrador lo reanude."
      : client.toca && !client.toca.ok ? client.toca.motivo
        : !usable.length ? (client.eligible?.length ? "Los mails del cliente están en No contactar." : "El cliente no tiene mail cargado (ni en Contabilium ni en su memoria). Copiá el mensaje para WhatsApp.") : "";

  function choose(key) {
    setPick(key);
    setSelected(defaultSelection(clients.find((row) => row.key === key)));
    setSend({ busy: false, error: "", done: null, copied: false });
  }
  function toggle(mail) {
    setSelected((current) => { const next = new Set(current); if (next.has(mail)) next.delete(mail); else next.add(mail); return next; });
  }
  async function doSend() {
    if (!client || !selected.size) return;
    if (!window.confirm(`¿Mandar el estado de cuenta de ${client.cliente} a ${[...selected].join(", ")}?`)) return;
    setSend({ busy: true, error: "", done: null, copied: false });
    try {
      const response = await adminFetch({ action: "mail-deuda-cliente", op: "send", key: client.key, to: [...selected] });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "No se pudo mandar.");
      setSend({ busy: false, error: "", done: body.sent, copied: false });
      if (body.nota) onLogged?.(body.nota, client);
    } catch (failure) {
      setSend({ busy: false, error: failure.message || String(failure), done: null, copied: false });
    }
  }
  async function copyWhatsapp() {
    const ok = await copyText(client.whatsapp);
    setSend((current) => ({ ...current, copied: ok, error: ok ? "" : "No se pudo copiar." }));
  }

  return (
    <section className="mail-deuda" aria-label="Mail de estado de cuenta al cliente">
      <div className="mail-deuda-head">
        <strong>Mail al cliente con lo que debe</strong>
        <button type="button" className="secondary" onClick={() => setState({ open: false, loading: false, error: "", data: null })}>Cerrar</button>
      </div>
      {state.loading ? <p className="muted small">Armando el mail…</p> : null}
      {state.error ? <p className="form-notice">{state.error}</p> : null}
      {state.data && !clients.length ? <p className="muted small">No tiene comprobantes pendientes (desde el 01/01/2026, sin Mercado Libre).</p> : null}
      {clients.length > 1 ? (
        <label className="small">Razón social{" "}
          <select value={pick} onChange={(event) => choose(event.target.value)}>
            {clients.map((row) => <option key={row.key} value={row.key} disabled={row.forbidden}>{companyLabel(row.company)}{row.forbidden ? " (no es tuyo)" : ""}</option>)}
          </select>
        </label>
      ) : null}
      {clients.length && !client ? <p className="form-notice">Solo lo manda el comercial del cliente o un administrador.</p> : null}
      {client ? (
        <>
          <p className="small">
            {client.items.length} {client.items.length === 1 ? "comprobante" : "comprobantes"} · {client.totales.map((row) => `${row.label}: ${importe(row.total, row.currency)}`).join(" · ")}
            {client.owners?.length ? ` · copia a ${client.owners.map((owner) => owner.name || owner.email).join(", ")}` : ""}
          </p>
          {client.last ? <p className="muted small">Último mail: {fechaAr(String(client.last.at).slice(0, 10))} por {client.last.byName || client.last.by} a {(client.last.to || []).join(", ")}.</p> : null}
          {client.eligible?.length ? (
            <fieldset className="mail-deuda-to">
              <legend className="small">Va a (desde info@grupopoliplast.com.ar)</legend>
              {client.eligible.map((entry) => (
                <label key={entry.mail} className="small">
                  <input type="checkbox" checked={selected.has(entry.mail)} disabled={entry.blocked || Boolean(send.done)} onChange={() => toggle(entry.mail)} />{" "}
                  {entry.mail} <span className="muted">· {entry.sources.join(" y ")}{entry.blocked ? " · en No contactar" : ""}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {!client.cuentas ? <p className="muted small">No hay cuentas para transferir cargadas en Cobros → Cuentas para esta empresa: el mail pide que respondan y se les pasan los datos.</p> : null}
          <details className="mail-deuda-preview">
            <summary>Ver el mail · {client.mail.subject}</summary>
            <iframe title="Vista previa del mail" sandbox="" srcDoc={client.mail.html} className="mail-deuda-frame" />
          </details>
          {freno ? <p className="form-notice">{freno}</p> : null}
          {send.error ? <p className="form-notice">{send.error}</p> : null}
          {send.done ? <p className="small">Mandado a {send.done.to.join(", ")}{send.done.cc?.length ? ` (copia a ${send.done.cc.join(", ")})` : ""}. Quedó anotado en la ficha del cliente.</p> : null}
          <div className="debtor-actions">
            {!freno && !send.done ? <button type="button" className="primary" disabled={send.busy || !selected.size} onClick={doSend}><Send size={15} aria-hidden="true" /> {send.busy ? "Mandando…" : `Mandar a ${selected.size} ${selected.size === 1 ? "mail" : "mails"}`}</button> : null}
            {!client.blockedName ? <button type="button" className="secondary" onClick={copyWhatsapp}><Copy size={15} aria-hidden="true" /> {send.copied ? "Copiado" : "Copiar para WhatsApp"}</button> : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
