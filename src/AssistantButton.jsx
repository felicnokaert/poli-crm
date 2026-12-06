import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { AssistantLogo } from "./AssistantLogo.jsx";

// Botón del asistente (21/10): abajo a la derecha en todas las pantallas. Abre la ventana flotante del
// asistente (src/AssistantWindow.jsx), que se baja recién la primera vez que alguien la abre.
const AssistantWindow = lazy(() => import("./AssistantWindow.jsx").then((m) => ({ default: m.AssistantWindow })));

export function AssistantButton({ supabase, clients = [], workspace, firstName = "", isAdmin = false, onAction = null, rapypClients = null, liveAccess = null }) {
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState(null); // 4/12: pregunta que deja escrita otra pantalla (detail.question)
  const close = useCallback(() => setOpen(false), []);
  // Otras pantallas lo abren con window.dispatchEvent(new CustomEvent("poliplast:open-assistant")) (22/10: Academia).
  useEffect(() => {
    const show = (event) => { setOpen(true); const question = event?.detail?.question; if (question) setSeed({ question: String(question), at: Date.now() }); };
    window.addEventListener("poliplast:open-assistant", show);
    return () => window.removeEventListener("poliplast:open-assistant", show);
  }, []);
  return (
    <>
      {!open && (
        <button type="button" className="assistant-fab" data-tour="assistant" aria-label="Abrir Poli" title="Poli: preguntá lo que necesites" onClick={() => setOpen(true)}>
          <AssistantLogo size={40} />
        </button>
      )}
      {open && (
        <Suspense fallback={<div className="assistant-window assistant-loading" role="status"><AssistantLogo size={40} /></div>}>
          <AssistantWindow supabase={supabase} clients={clients} workspace={workspace} firstName={firstName} isAdmin={isAdmin} onClose={close} onAction={onAction} rapypClients={rapypClients} seed={seed} liveAccess={liveAccess} />
        </Suspense>
      )}
    </>
  );
}
