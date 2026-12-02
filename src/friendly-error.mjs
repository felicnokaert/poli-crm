// Errores para personas (1/12): «Failed to fetch» y compañía pasan a castellano y dicen qué hacer.
const NETWORK = /failed to fetch|networkerror|network request failed|load failed|err_internet|err_network|fetch failed|net::/i;
const TIMEOUT = /timeout|timed out|aborted|the user aborted|tiempo de espera/i;

export const NO_CONNECTION = "No hay conexión. Revisá la señal o el wifi y probá de nuevo.";
export const SLOW_CONNECTION = "La señal está débil y no llegó la respuesta a tiempo. Probá de nuevo.";

export function friendlyError(message = "") {
  const text = String(message || "").trim();
  if (!text) return "Algo no salió bien. Probá de nuevo.";
  if (TIMEOUT.test(text)) return SLOW_CONNECTION;
  if (NETWORK.test(text)) {
    // Un mensaje propio que trae el error técnico entre paréntesis conserva su parte en castellano.
    const own = text.replace(/\s*\([^()]*\)\s*\.?$/, "").trim();
    return own && !NETWORK.test(own) ? `${own.replace(/\.$/, "")}: no hay conexión. Probá de nuevo.` : NO_CONNECTION;
  }
  return text;
}

// Espera con tope (Logística, 1/12): si la base o el servidor tardan más de `ms`, corta con un error claro
// para que la pantalla muestre «Reintentar» en vez de quedar «Cargando…» de 10 a 20 segundos.
export function withTimeout(promise, ms = 7000, message = "timeout") {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([Promise.resolve(promise), limit]).finally(() => clearTimeout(timer));
}
