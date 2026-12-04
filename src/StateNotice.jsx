import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import { friendlyError } from "./friendly-error.mjs";
import { needsVerb } from "./utils.mjs";

// Un solo aviso de «sin conexión» y de error para toda la app (1/12, revisión de UX: había cuatro frases distintas
// y errores en recuadro verde y en inglés). Dice qué pasó y qué hacer; con «Reintentar» si se puede.
export function OfflineNotice({ what = "Esta pantalla", onRetry = null, plural = null }) {
  return (
    <section className="panel state-notice is-offline" role="status">
      <WifiOff size={22} aria-hidden="true" />
      <div>
        <strong>{what} {needsVerb(what, plural)} conexión</strong>
        <p>Abrí la app con tu cuenta y con internet para ver estos datos.</p>
      </div>
      {onRetry && <button type="button" className="secondary" onClick={onRetry}><RefreshCw size={16} aria-hidden="true" /> Reintentar</button>}
    </section>
  );
}

export function ErrorNotice({ error, onRetry = null }) {
  if (!error) return null;
  const text = friendlyError(typeof error === "string" ? error : error?.message || String(error));
  return (
    <div className="state-notice is-error" role="alert">
      <AlertTriangle size={20} aria-hidden="true" />
      <p>{text}</p>
      {onRetry && <button type="button" className="secondary" onClick={onRetry}><RefreshCw size={16} aria-hidden="true" /> Reintentar</button>}
    </div>
  );
}
