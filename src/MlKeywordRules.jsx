import { useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MAX_RULES } from "./ml-keyword-replies.mjs";

// 11/12: Mercado Libre → Preguntas → «Respuestas por palabra clave» (solo administradores). Si la pregunta tiene TODAS las
// palabras, «Sugerir» propone esa respuesta primero. Nunca se manda sola: la persona la revisa, toca «Usar» y responde.
const nueva = () => ({ id: `r${Date.now().toString(36)}`, palabras: "", respuesta: "", activa: true });
const enTexto = (rules) => rules.map((r) => ({ ...r, palabras: Array.isArray(r.palabras) ? r.palabras.join(", ") : r.palabras }));

export function KeywordRulesEditor({ session, rules, onSaved }) {
  const [list, setList] = useState(() => enTexto(rules));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const change = (id, patch) => setList((current) => current.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "ml-preguntas", op: "keyword-rules-save", rules: list.map((r) => ({ ...r, palabras: String(r.palabras).split(",") })) }, session?.access_token);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) { setMessage(data?.error || "No se pudo guardar."); return; }
      setList(enTexto(data.keywordRules)); onSaved?.(data.keywordRules); setMessage("Guardado.");
    } catch { setMessage("Sin conexión con el servidor."); } finally { setBusy(false); }
  }

  return (
    <details className="ml-q-rules">
      <summary>Respuestas por palabra clave ({rules.length})</summary>
      <p className="muted small">Si la pregunta tiene todas las palabras de una regla, «Sugerir» propone esa respuesta primero. Nunca se manda sola: la persona la revisa y toca «Responder». Separá las palabras con comas (ej.: factura, A).</p>
      <ul className="ml-q-rules-list">
        {list.map((r) => (
          <li key={r.id}>
            <label><span>Palabras</span><input value={r.palabras} onChange={(e) => change(r.id, { palabras: e.target.value })} placeholder="factura, A" /></label>
            <label><span>Respuesta</span><textarea rows={2} value={r.respuesta} onChange={(e) => change(r.id, { respuesta: e.target.value })} /></label>
            <div className="ml-q-rules-actions">
              <label className="check-row"><input type="checkbox" checked={r.activa !== false} onChange={(e) => change(r.id, { activa: e.target.checked })} /> Activa</label>
              <button type="button" className="danger-link" onClick={() => setList((current) => current.filter((x) => x.id !== r.id))}>Quitar</button>
            </div>
          </li>
        ))}
      </ul>
      <div className="ml-q-rules-actions">
        <button type="button" className="secondary" disabled={list.length >= MAX_RULES} onClick={() => setList((current) => [...current, nueva()])}>+ Sumar regla</button>
        <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar reglas"}</button>
        {message && <span className="muted small" role="status">{message}</span>}
      </div>
    </details>
  );
}
