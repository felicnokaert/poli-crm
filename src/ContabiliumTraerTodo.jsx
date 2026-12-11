// Compras → «Traer todo de Contabilium» (11/12, Felipe: «UN botón, sin ir empresa por empresa»). Proveedores, órdenes
// de compra y compras de las 4 empresas, por tandas cortas en el servidor (op 'compras-traer' de 'purchase-read'). Cada
// tanda dura menos de 45 s y deja el avance guardado: «Cortar» frena entre tandas y volver a tocar sigue donde quedó.
// Después lo mantiene al día el reloj nocturno de Contabilium (sin reloj nuevo). Solo lee: nunca escribe en Contabilium.
import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { companyLabel } from "./purchase-orders.mjs";

const MAX_ROUNDS = 12; // tope de tandas por toque (12 × ≤45 s); si falta, el botón dice «Seguir donde quedó»

/** «POLIPLAST: proveedores ✓ (477), órdenes de compra página 3…» */
export function stepsByCompany(steps = []) {
  const out = new Map();
  for (const step of steps) {
    if (!out.has(step.company)) out.set(step.company, []);
    out.get(step.company).push(step);
  }
  return [...out.entries()];
}

const stepText = (step) => (step.done ? `${step.label} ✓${step.rows ? ` (${step.rows.toLocaleString("es-AR")})` : ""}` : step.error ? `${step.label}: ${step.error}` : step.page ? `${step.label} página ${step.page}…` : `${step.label} pendiente`);

async function call(body) {
  const response = await adminFetch({ action: "purchase-read", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Error ${response.status}`);
  return data;
}

export default function ContabiliumTraerTodo({ onDone = null, compact = false }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const stop = useRef(false);
  useEffect(() => {
    let alive = true;
    call({ op: "compras-traer-estado" }).then((data) => { if (alive) setState(data); }, () => {});
    return () => { alive = false; };
  }, []);
  const pending = state && state.startedAt && !state.done;
  const run = async () => {
    setBusy(true); setNote(""); stop.current = false;
    try {
      let data = null;
      for (let round = 0; round < MAX_ROUNDS && !stop.current; round += 1) {
        data = await call({ op: "compras-traer" });
        setState(data);
        const failed = data.steps?.find((step) => step.error && !step.done && !/tiempo/.test(step.error));
        if (data.done || failed) break;
      }
      if (data?.done) { setNote("Listo: todo lo que Contabilium da por API quedó en la app."); onDone?.(); }
      else if (stop.current) setNote("Cortado. Tocá «Seguir donde quedó» cuando quieras.");
      else if (data) setNote("Quedó a mitad de camino: tocá «Seguir donde quedó».");
      if (data && !data.done) onDone?.();
    } catch (failure) { setNote(failure.message || String(failure)); }
    setBusy(false);
  };
  const groups = stepsByCompany(state?.steps || []);
  return (
    <div className={`ctb-traer${compact ? " is-compact" : ""}`}>
      <span className="purchase-actions">
        <button type="button" className="secondary" disabled={busy} onClick={run}><Download size={16} /> {busy ? "Trayendo…" : pending ? "Seguir donde quedó" : "Traer todo de Contabilium"}</button>
        {busy && <button type="button" className="ghost" onClick={() => { stop.current = true; }}>Cortar</button>}
      </span>
      {(busy || pending || (state?.done && !compact)) && groups.length > 0 && (
        <ul className="ctb-traer-steps small" aria-live="polite">
          {groups.map(([company, steps]) => (
            <li key={company}><b>{companyLabel(company).split(" ")[0]}:</b> {steps.map((step) => <span key={step.id} className={step.done ? "is-done" : ""}>{stepText(step)}</span>).reduce((all, node, index) => (index ? [...all, ", ", node] : [node]), [])}</li>
          ))}
        </ul>
      )}
      {state?.missing && <p className="muted small">{state.missing}</p>}
      {state?.finishedAt && !busy && <p className="muted small">Última vez completo: {new Date(state.finishedAt).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. Después se mantiene al día solo de noche (últimos 10 días).</p>}
      {note && <p className="form-notice small">{note}</p>}
    </div>
  );
}
