import { X } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus.js";
import { isPreviewSite } from "./demo-mode.mjs";
import { guiaAnchorFor, helpModuleFor, screenHelp, tabKeyFor } from "./screen-help.mjs";
import { guideHref } from "./quick-tour.mjs";
import { selectedTabTexts } from "./screen-help-alias.mjs";

// «Qué es esto» (05/12, Felipe: «que los que lo usen sepan explicar qué hace cada cosa»). Se abre con el «?» al lado del
// título de cada pantalla (AppTopbar). Muestra la pestaña que está abierta (si se reconoce) y la pantalla: qué es, para
// qué sirve, cómo se usa, quién lo ve y de dónde salen los datos. Textos en src/screen-help.mjs.

/** La pestaña abierta: el último botón de pestaña seleccionado dentro de la pantalla que coincide con una explicación. */
export function currentTabKey(module, root = typeof document !== "undefined" ? document.getElementById("contenido") : null) {
  return tabKeyFromTexts(module, selectedTabTexts(root));
}

/** Igual que currentTabKey, con los textos ya leídos (la barra los lee al tocar el «?» y la ayuda se baja después). */
export function tabKeyFromTexts(module, texts = []) {
  let found = null;
  for (const text of texts) {
    const key = tabKeyFor(module, text || "");
    if (key) found = key;
  }
  return found;
}

function HelpBlock({ entry, headingId, title }) {
  return (
    <section className={`screen-help-block${title ? "" : " is-solo"}`} aria-labelledby={title ? headingId : "screen-help-title"}>
      {title && <h3 id={headingId}>{title}</h3>}
      <p className="screen-help-que">{entry.que}</p>
      <dl className="screen-help-list">
        <div><dt>Para qué sirve</dt><dd>{entry.para}</dd></div>
        <div><dt>Cómo se usa</dt><dd><ol>{entry.como.map((step) => <li key={step}>{step}</li>)}</ol></dd></div>
        <div><dt>Quién lo ve</dt><dd>{entry.quien}</dd></div>
        <div><dt>De dónde salen los datos</dt><dd>{entry.datos}</dd></div>
      </dl>
    </section>
  );
}

export function ScreenHelp({ view, tabKey = null, tabTexts = null, onClose }) {
  const ref = useDialogFocus(true, onClose);
  const help = screenHelp(view, tabKey ?? (tabTexts ? tabKeyFromTexts(helpModuleFor(view), tabTexts) : null));
  const guia = guideHref(help ? guiaAnchorFor(help.module) : "", { preview: isPreviewSite() });
  const askPoli = () => {
    const what = help ? `${help.name}${help.tab ? ` → ${help.tab.name}` : ""}` : "esta pantalla";
    onClose();
    window.dispatchEvent(new window.CustomEvent("poliplast:open-assistant", { detail: { question: `¿Qué hace y cómo uso ${what}?` } }));
  };
  const otherTabs = help ? Object.entries(help.tabs || {}).filter(([key]) => key !== help.tab?.name) : [];
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section ref={ref} className="modal screen-help" role="dialog" aria-modal="true" aria-labelledby="screen-help-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">Qué es esto</span>
            <h2 id="screen-help-title">{help ? help.name : "Esta pantalla"}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button>
        </div>
        {!help && <p className="muted">Todavía no hay explicación para esta pantalla. Preguntale a Poli o avisale a Felipe.</p>}
        {help?.tab && <HelpBlock entry={help.tab} headingId="screen-help-tab" title={`Esta pestaña: ${help.tab.name}`} />}
        {help && <HelpBlock entry={help} headingId="screen-help-module" title={help.tab ? `La pantalla: ${help.name}` : ""} />}
        {otherTabs.length > 0 && (
          <details className="screen-help-tabs">
            <summary>{help.tab ? "Las otras pestañas" : "Qué hay en cada pestaña"} ({otherTabs.length})</summary>
            <ul>{otherTabs.map(([key, tab]) => <li key={key}><b>{key}:</b> {tab.que}</li>)}</ul>
          </details>
        )}
        <div className="screen-help-actions">
          <button type="button" className="primary" onClick={askPoli}>Preguntale a Poli</button>
          <a className="secondary" href={guia} target="_blank" rel="noreferrer">Abrir la guía completa</a>
        </div>
      </section>
    </div>
  );
}
