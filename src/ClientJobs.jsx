import { useEffect, useState } from "react";
import { ClipboardCopy, History, RotateCcw } from "lucide-react";
import { loadClientHistory } from "./quote-client.mjs";
import { imperpurJobs, jobText } from "./mostrador-turnos.mjs";
import { dmy } from "./produccion.mjs";
import { usd } from "./quote-model.mjs";

// Trabajos anteriores de Imperpur del cliente (11/12, Felipe: «poder traer los trabajos viejos de facturación»).
// Lee la copia de Contabilium (FOAMFACTORY 0010 o renglones de carrozado / poliurea / espuma proyectada), en USD sin
// IVA como el resto de la app. «Repetir» pasa los renglones al presupuesto con el precio de entonces, para revisar.
// Componente de módulo: nunca se define adentro de otro.
export default function ClientJobs({ supabase, client = "", cuit = "", onRepeat = null }) {
  const [state, setState] = useState({ loading: false, jobs: [], error: "", searched: "" });
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const name = String(client || "").trim();
    if (!supabase || (name.length < 3 && String(cuit || "").replace(/\D/g, "").length < 7)) { setState({ loading: false, jobs: [], error: "", searched: "" }); return undefined; }
    let alive = true;
    const timer = setTimeout(async () => {
      setState((current) => ({ ...current, loading: true, error: "" }));
      try {
        const history = await loadClientHistory(supabase, name, { cuit, maxInvoices: 80 });
        if (alive) setState({ loading: false, jobs: imperpurJobs(history?.lastInvoices || []).slice(0, 8), error: "", searched: name });
      } catch (failure) {
        if (alive) setState({ loading: false, jobs: [], error: String(failure?.message || failure), searched: name });
      }
    }, 500);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, client, cuit]);

  if (!state.searched && !state.loading) return null;
  const copy = async (job) => {
    try { await navigator.clipboard.writeText(jobText(job)); setCopied(job.id); setTimeout(() => setCopied(""), 1600); } catch { /* sin portapapeles */ }
  };
  return (
    <section className="panel client-jobs" aria-label="Trabajos anteriores del cliente">
      <h3><History size={16} aria-hidden="true" /> Trabajos anteriores de Imperpur</h3>
      {state.loading ? <p className="muted small">Buscando en la facturación…</p> : null}
      {state.error ? <p className="form-warning small">No pude leer la facturación: {state.error}</p> : null}
      {!state.loading && !state.error && !state.jobs.length ? <p className="muted small">No encontré carrozados ni obras facturados a «{state.searched}» en los últimos 2 años.</p> : null}
      <ul className="client-jobs-list">
        {state.jobs.map((job) => (
          <li key={job.id}>
            <div className="client-jobs-head">
              <strong>{dmy(job.fecha)} · {job.tipo} {job.numero}</strong>
              <span className="muted small">{usd(job.usd)} sin IVA</span>
            </div>
            <ul className="small">
              {(job.obra.length ? job.obra : job.lines).slice(0, 4).map((line, index) => <li key={`${line.code}-${index}`}>{String(line.qty).replace(".", ",")} × {line.name} <span className="muted">· {usd(line.unitUsd)} c/u</span></li>)}
            </ul>
            <div className="client-jobs-actions">
              <button type="button" className="secondary" onClick={() => copy(job)}><ClipboardCopy size={14} /> {copied === job.id ? "Copiado ✓" : "Copiar"}</button>
              {onRepeat ? <button type="button" className="secondary" onClick={() => onRepeat(job)}><RotateCcw size={14} /> Repetir en este presupuesto</button> : null}
            </div>
          </li>
        ))}
      </ul>
      {state.jobs.length ? <p className="muted small">Precios de entonces, en dólares sin IVA: sirven de referencia, revisalos antes de pasarlos.</p> : null}
    </section>
  );
}
