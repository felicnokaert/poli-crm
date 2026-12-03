import { isPreviewSite } from "./demo-mode.mjs";
import { X } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus.js";

// Los atajos ("/" y "n") solo se anunciaban con un title (tooltip al pasar
// el mouse), poco visible. Este panel los lista de forma explícita desde el
// ícono de ayuda de la topbar.
//
// Extraído de App.jsx a su propio módulo para poder testearlo en aislamiento
// (montar App() completo en un test es costoso: depende de sesión/Supabase y
// de muchas otras props) y porque, al no depender de nada de App() más allá
// de onClose, no había motivo para que viviera anidado ahí.
export function ShortcutsHelp({ onClose, onTour = null }) {
  // 1/12: ventana accesible (rol de diálogo, foco adentro, Tab no se escapa, Escape cierra).
  const ref = useDialogFocus(true, onClose);
  const shortcuts = [
    ["Ctrl + K", "Buscar empresas, tareas y prospectos en toda la app"],
    ["/", "Buscar en la pantalla actual"],
    ["n", "Nueva tarea"],
    ["Esc", "Cerrar el formulario o ficha abierta"],
  ];
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={ref}
        className="modal shortcuts-help"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-help-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
                        <h2 id="shortcuts-help-title">Guía y atajos</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        {/* 21/11: la guía del CRM a un toque (en el celular los atajos de teclado no sirven). */}
        {/* 02/12: la guía rápida de tu perfil (los globos paso a paso) se vuelve a abrir desde acá. */}
        {onTour && (
          <p className="shortcuts-guide">
            <button type="button" className="primary" onClick={onTour}>Ver guía rápida</button>
            <span>Te muestra en pocos pasos dónde está cada cosa de tu perfil.</span>
          </p>
        )}
        <p className="shortcuts-guide">
          <a className={onTour ? "secondary" : "primary"} href={isPreviewSite() ? "/guia-app/" : "/guia/"} target="_blank" rel="noreferrer">Abrir la guía de la app</a>
          <span>Qué hace cada sección y cómo usarla. Si una sección no te sirve, avisale a Felipe y te la saca.</span>
        </p>
        <h3 className="shortcuts-title">Atajos de teclado (compu)</h3>
        <dl className="shortcuts-list">
          {shortcuts.map(([key, description]) => (
            <div key={key}>
              <kbd>{key}</kbd>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
