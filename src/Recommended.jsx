import { useState } from 'react';
import { Plus } from 'lucide-react';
import QtyInput from './QtyInput.jsx';

// «Recomendado» (9/12): lo que lleva lo que ya está en el presupuesto, con la cantidad calculada y editable.
// Lo usan Presupuestos (QuoteBuilder) y Mostrador. items sale de recommendFor (src/quote-recommend.mjs).
// onAdd(item, quantity) → Promise<boolean>. Si no se suma, no pasa nada.
export default function Recommended({ items = [], onAdd, title = 'Recomendado' }) {
  if (!items.length) return null;
  return (
    <section className="reco" aria-label={title}>
      <div className="reco-head">
        <strong>{title}</strong>
        <span className="muted small">Con la cantidad ya calculada: cambiala si querés y tocá «Sumar». No se agrega nada solo.</span>
      </div>
      <ul className="reco-list">
        {items.map((item) => <RecommendedRow key={`${item.source}-${item.sku}`} item={item} onAdd={onAdd}/>)}
      </ul>
    </section>
  );
}

function RecommendedRow({ item, onAdd }) {
  const [qty, setQty] = useState(item.quantity);
  const [busy, setBusy] = useState(false);
  // Si cambia la cantidad calculada (cambiaron el presupuesto), se muestra la nueva.
  const [base, setBase] = useState(item.quantity);
  if (base !== item.quantity) { setBase(item.quantity); setQty(item.quantity); }
  const add = async () => {
    setBusy(true);
    try { await onAdd(item, Number(qty) > 0 ? Number(qty) : item.quantity); } finally { setBusy(false); }
  };
  return (
    <li className={`reco-row is-${item.source}`}>
      <div className="reco-text">
        <strong>{item.name}</strong>
        <span className="muted small">{item.source === 'tecnico' ? `${item.why} · ${item.basis}` : 'Según lo que se suele llevar con estos productos'}</span>
      </div>
      <div className="reco-actions">
        <QtyInput value={qty} aria-label={`Cantidad de ${item.name}`} onChange={setQty}/>
        {item.unit ? <span className="muted small">{item.unit}</span> : null}
        <button type="button" className="secondary" disabled={busy} onClick={add}><Plus size={14}/> {busy ? 'Sumando…' : 'Sumar'}</button>
      </div>
    </li>
  );
}
