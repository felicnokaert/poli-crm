import { RefreshCw } from "lucide-react";

// 02/12 (Felipe: «Actualizar resumen», «Actualizar ahora»… todos distintos): un solo botón ↻ «Actualizar» con la hora
// del dato al lado. `at` = ISO de cuándo se leyó el dato (o texto ya armado); sin `onClick` muestra solo la hora.
export function dataTime(at) {
  if (!at) return "";
  if (typeof at === "string" && !/^\d{4}-\d{2}-\d{2}/.test(at)) return at;
  // Solo fecha (ej. taken_on de tendencias): sin hora, para no correrla por el huso horario.
  if (typeof at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(at)) return `${at.slice(8, 10)}/${at.slice(5, 7)}`;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) === now.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
  const time = date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" });
  return sameDay ? `hoy ${time}` : `${date.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" })} ${time}`;
}

export function RefreshButton({ onClick = null, busy = false, at = null, label = "Actualizar", busyLabel = "Actualizando…", title = "" }) {
  const when = dataTime(at);
  return (
    <span className="refresh-control">
      {onClick && (
        <button type="button" className="secondary refresh-btn" disabled={busy} onClick={onClick} title={title || undefined}>
          <RefreshCw size={14} aria-hidden="true" className={busy ? "spin" : ""} /> {busy ? busyLabel : label}
        </button>
      )}
      {when && <small className="muted refresh-at">dato de {when}</small>}
    </span>
  );
}
