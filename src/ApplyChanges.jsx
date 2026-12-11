import { useMemo, useState } from "react";
import { useModalEscape } from "./app-shared";

// 11/12 (Felipe: «Aplicar cambios» con selección, después lo quiero para otros avisos de Mejoras): patrón reutilizable.
// - items: [{ id, selectable, reason }] (lo que no se puede tildar muestra su motivo).
// - renderItem(item): el contenido de cada renglón (también se usa en la confirmación).
// - onApply(items, onProgress): escribe y devuelve { applied: [ids], failed: [{ id, error, label }] }.
// - log / renderLog: «Últimos cambios aplicados» plegado.
// Nada se escribe sin pasar por la confirmación con la lista completa.
export function ApplyChanges({ title, intro = null, items = [], renderItem, onApply, applyLabel = "Aplicar cambios", confirmTitle = "Confirmá los cambios", confirmNote = null, log = [], renderLog = null, logTitle = "Últimos cambios aplicados", emptyText = "No hay nada para aplicar." }) {
  const [picked, setPicked] = useState(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState(null);
  const selectable = useMemo(() => items.filter((item) => item.selectable), [items]);
  const chosen = useMemo(() => selectable.filter((item) => picked.has(item.id)), [selectable, picked]);
  const allPicked = selectable.length > 0 && chosen.length === selectable.length;

  const toggle = (id) => setPicked((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(selectable.map((item) => item.id)));

  const run = async () => {
    setBusy(true); setResult(null); setProgress("");
    try {
      const outcome = await onApply(chosen, setProgress);
      setResult(outcome);
      const done = new Set(outcome?.applied || []);
      setPicked((current) => new Set([...current].filter((id) => !done.has(id))));
    } catch (error) {
      setResult({ applied: [], failed: [], error: String(error?.message || error || "No se pudo aplicar.") });
    } finally {
      setBusy(false); setProgress(""); setConfirming(false);
    }
  };

  return (
    <section className="apply-changes" aria-label={title}>
      <div className="apply-head">
        <div><h3>{title}</h3>{intro}</div>
        {selectable.length > 0 && <div className="apply-actions">
          <label className="apply-all"><input type="checkbox" checked={allPicked} onChange={toggleAll} /> Seleccionar todas ({selectable.length})</label>
          <button type="button" className="primary" disabled={!chosen.length || busy} onClick={() => setConfirming(true)}>{applyLabel} ({chosen.length})</button>
        </div>}
      </div>
      {result && <div className={`form-notice small apply-result${result.failed?.length || result.error ? " has-errors" : ""}`} role="status">
        <div>
          {result.error ? <strong>{result.error}</strong> : <strong>Aplicados: {result.applied?.length || 0}{result.failed?.length ? ` · con problema: ${result.failed.length}` : ""}.</strong>}
          {result.failed?.length > 0 && <ul className="apply-failed">{result.failed.map((fail) => <li key={`${fail.id}-${fail.error}`}>{fail.label || fail.id}: {fail.error}</li>)}</ul>}
        </div>
      </div>}
      {items.length === 0 ? <p className="muted small">{emptyText}</p> : (
        <ul className="apply-list">
          {items.map((item) => (
            <li key={item.id} className={`apply-row${item.selectable ? "" : " is-locked"}`}>
              <label className="apply-check">
                <input type="checkbox" disabled={!item.selectable || busy} checked={item.selectable && picked.has(item.id)} onChange={() => toggle(item.id)} aria-label={item.selectable ? "Elegir" : `No se puede elegir: ${item.reason}`} />
              </label>
              <div className="apply-body">
                {renderItem(item)}
                {!item.selectable && item.reason ? <p className="apply-reason small">{item.reason}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {renderLog && <details className="apply-log">
        <summary>{logTitle} ({log.length})</summary>
        {log.length === 0 ? <p className="muted small">Todavía no se aplicó nada.</p> : <ul className="apply-log-list">{log.map((entry, index) => <li key={`${entry.at}-${index}`}>{renderLog(entry)}</li>)}</ul>}
      </details>}
      {confirming && <ConfirmApply title={confirmTitle} note={confirmNote} items={chosen} renderItem={renderItem} busy={busy} progress={progress} onCancel={() => { if (!busy) setConfirming(false); }} onConfirm={run} applyLabel={applyLabel} />}
    </section>
  );
}

function ConfirmApply({ title, note, items, renderItem, busy, progress, onCancel, onConfirm, applyLabel }) {
  useModalEscape(onCancel);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <section className="modal apply-confirm">
        <div className="modal-head"><div><h2>{title}</h2><p>Se van a cambiar {items.length} {items.length === 1 ? "elemento" : "elementos"}. Revisá la lista antes de aplicar.</p></div></div>
        {note}
        <ul className="apply-list apply-confirm-list">{items.map((item) => <li key={item.id} className="apply-row"><div className="apply-body">{renderItem(item)}</div></li>)}</ul>
        {progress && <p className="muted small" role="status">{progress}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancelar</button>
          <button type="button" className="primary" disabled={busy || !items.length} onClick={onConfirm}>{busy ? "Aplicando…" : `${applyLabel} (${items.length})`}</button>
        </div>
      </section>
    </div>
  );
}
