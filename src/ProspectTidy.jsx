import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { tidyPlan } from "./prospect-tidy.mjs";
import { ProspectCleanup } from "./ProspectCleanup.jsx";

// Prospección → Para trabajar → «Limpiar y actualizar todo» (11/12). Primero muestra qué haría (vista previa) y recién con el
// botón lo aplica; el Deshacer lo arma Prospeccion.jsx. Lo «para bajar» NO se descarta acá: se confirma en la parte de abajo
// (la Limpieza de siempre, uno por uno o todos juntos).
export function ProspectTidy({ prospects, checks, customers, blockList, onApply, onDiscard, onKeep, onClose }) {
  const plan = useMemo(() => tidyPlan(prospects, { checks, customers, blockList }), [prospects, checks, customers, blockList]);
  const [applied, setApplied] = useState("");
  const s = plan.summary;
  const changes = s.duplicatesRemoved + s.linked + s.billing + s.blocked + s.phonesTyped + s.filled + s.fitsMarked;
  const cards = [
    ["Duplicados", s.duplicatesRemoved, s.duplicateGroups ? `${s.duplicateGroups} grupo${s.duplicateGroups === 1 ? "" : "s"} se juntan` : "no hay repetidos"],
    ["Ya son clientes", s.linked + s.billing, `${s.linked} en Empresas · ${s.billing} le compraron (Contabilium)`],
    ["En No contactar", s.blocked, "pasan a «Sin interés»"],
    ["Celulares", s.celular, `${s.fijo} fijos · ${s.sinTelefono} sin teléfono${s.invalido ? ` · ${s.invalido} con error` : ""}`],
    ["Prioridad", s.alta, "encajan con el negocio"],
    ["Para revisar", s.revisar, "mirar a mano"],
    ["Para bajar", s.bajar, "propuestos: confirmás abajo"],
    ["Datos completados", s.filled, "familia o encaje que faltaban"],
  ];
  const apply = () => {
    if (!changes) return;
    if (!window.confirm(`Se actualizan los ${s.total} prospectos: ${s.duplicatesRemoved ? `se juntan ${s.duplicatesRemoved} duplicados, ` : ""}se marcan ${s.linked + s.billing} que ya son clientes y ${s.blocked} de No contactar, y se anota el tipo de teléfono y la sugerencia de cada uno. No se descarta ninguno. Se puede deshacer. ¿Seguimos?`)) return;
    onApply(plan);
    setApplied(`Listo: ${changes} cambio${changes === 1 ? "" : "s"} aplicados. Abajo podés confirmar los «para bajar».`);
  };
  const list = (rows, render) => (rows.length ? <ul className="tidy-list">{rows.slice(0, 30).map(render)}{rows.length > 30 && <li className="muted">… y {rows.length - 30} más</li>}</ul> : <p className="muted small">Ninguno.</p>);
  return (
    <section className="panel prospect-tidy" aria-label="Limpiar y actualizar todo">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Vista previa: todavía no cambió nada</span>
          <h2><Sparkles size={18} aria-hidden="true" /> Limpiar y actualizar todo</h2>
          <p className="muted small">Revisa los {s.total} prospectos con todo lo que ya sabemos: repetidos, clientes de Empresas y de Contabilium, la lista No contactar, el tipo de teléfono y el criterio de Limpieza. Nada se descarta solo.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="primary" disabled={!changes} onClick={apply}>{changes ? `Aplicar (${changes} cambio${changes === 1 ? "" : "s"})` : "Todo al día"}</button>
          <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
      {applied && <p className="form-notice" role="status">{applied}</p>}
      <div className="cleanup-cards tidy-cards">
        {cards.map(([label, value, hint]) => (
          <div key={label} className="cleanup-card"><strong>{value}</strong><span>{label}</span><small className="muted">{hint}</small></div>
        ))}
      </div>
      <details className="tidy-detail">
        <summary>Ver el detalle de cada cambio</summary>
        <h3>Duplicados que se juntan</h3>
        {list(plan.groups, (group) => <li key={group.keepId}><strong>{group.keep}</strong> ← {group.drop.join(", ")} <span className="muted small">({group.reasons.join(", ")})</span></li>)}
        <h3>Ya son clientes</h3>
        {list([...plan.linked.map((row) => ({ ...row, how: `es «${row.clientName}» en Empresas` })), ...plan.billing.map((row) => ({ ...row, how: "ya nos compró (Contabilium)" }))], (row) => <li key={`${row.id}-${row.how}`}>{row.company} <span className="muted small">· {row.how}</span></li>)}
        <h3>En la lista No contactar</h3>
        {list(plan.blocked, (row) => <li key={row.id}>{row.company}</li>)}
        <h3>Familia o encaje completados</h3>
        {list(plan.fills, (row) => <li key={row.id}>{row.company} <span className="muted small">· {Object.entries(row.fields).map(([field, value]) => `${field === "family" ? "familia" : "encaje"}: ${value}`).join(", ")}</span></li>)}
      </details>
      <details className="tidy-detail" open={s.bajar > 0}>
        <summary>Confirmar los «para bajar» y revisar uno por uno ({s.bajar} para bajar · {s.revisar} para revisar)</summary>
        <ProspectCleanup prospects={prospects} onDiscard={onDiscard} onKeep={onKeep} />
      </details>
    </section>
  );
}
